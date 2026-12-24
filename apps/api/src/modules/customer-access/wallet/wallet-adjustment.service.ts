import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, walletAdjustmentPayloadSchema, type WalletAdjustmentPayload, type WalletAdjustmentRequest } from '@sharghi/contracts';
import { ApiException, errorBody, type RequestMeta } from '../../../common/http.js';
import type { Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import type { InstrumentCode, JsonValue, LedgerUnit } from '../../../db/types.js';
import { LedgerService } from '../../money-core/ledger/application/ledger.service.js';
import { CoverageBreachError } from '../../money-core/ledger/domain/ledger.domain.js';
import { canSettleBuy, lockCapacityGuard, sellCapacity } from '../../money-core/pricing/application/sell-capacity.js';
import { ApprovalsService } from '../../platform/approvals/application/approvals.service.js';
import type { ApprovalExecutionContext, ApprovalHandler, StaffActor } from '../../platform/approvals/domain/approval.types.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../platform/idempotency/idempotency.service.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { okResult, refusal, toApiError } from '../common/results.js';

const INSTRUMENT_OF: Partial<Record<LedgerUnit, InstrumentCode>> = { XAU750_MG: 'GOLD_750', EMAMI_PC: 'EMAMI_COIN' };
/**
 * What stands on the company's side. Rial has an account of its own, so gifts and corrections never
 * hide in income or expenses; metal comes out of (or returns to) the company's own metal, which is
 * what exposure and cost already follow (P6-65).
 */
const COMPANY_SIDE: Record<LedgerUnit, string> = {
  IRR: 'customer_adjustments',
  XAU750_MG: 'trading_position_xau',
  EMAMI_PC: 'trading_position_emami',
};

/**
 * Manual changes of a customer's free balance (P6-65). Always an approval request, so the two-person
 * rule applies; approving posts one journal and writes one append-only row in the same transaction.
 * Reserved balances are never touched, and a customer can never be given metal the vault does not hold.
 */
@Injectable()
export class WalletAdjustmentService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  async request(trx: Db, staff: StaffActor, customerId: string, body: WalletAdjustmentRequest, meta: RequestMeta): Promise<HandlerResult> {
    const name = await this.customerName(trx, customerId);
    if (name === undefined) return refusal(404, ErrorCode.NOT_FOUND, 'Customer not found');
    const payload: WalletAdjustmentPayload = { customerId, customerName: name, ...body };
    const r = await this.approvals.request(trx, staff, { type: 'ADJUST_CUSTOMER_BALANCE', payload }, meta);
    if (!r.ok) return { status: r.status, body: errorBody(r.code, r.message) };
    return okResult(202, { approval: { id: r.value.id, type: 'ADJUST_CUSTOMER_BALANCE', state: r.value.state } });
  }

  /** The approver reads the name in the request, so it must be this customer's. */
  async checkRequest(trx: Db, p: WalletAdjustmentPayload): Promise<void> {
    const name = await this.customerName(trx, p.customerId);
    if (name === undefined) throw new ApiException(404, ErrorCode.NOT_FOUND, 'Customer not found');
    if (name !== p.customerName) throw new ApiException(400, ErrorCode.VALIDATION, 'customerName is not the name of this customer');
    await this.checkRoom(trx, p);
  }

  async applyApproved(trx: Db, ctx: ApprovalExecutionContext, p: WalletAdjustmentPayload): Promise<string> {
    await this.checkRoom(trx, p);
    const amount = BigInt(p.amount);
    const [customerSide, companySide] = await Promise.all([
      this.ledger.getCustomerAccountId(p.customerId, 'available', p.unit, trx),
      this.ledger.getCompanyAccountId(COMPANY_SIDE[p.unit], p.unit, trx),
    ]);
    const credit = p.direction === 'CREDIT';
    const journal = await this.ledger
      .postJournal(
        {
          idempotencyKey: ctx.requestId,
          type: 'WALLET_ADJUSTMENT',
          causation: { type: 'approval_request', id: ctx.requestId },
          actor: { type: 'staff', id: ctx.checkerId },
          lines: [
            { accountId: companySide, unit: p.unit, side: credit ? 'debit' : 'credit', amount },
            { accountId: customerSide, unit: p.unit, side: credit ? 'credit' : 'debit', amount },
          ],
          ...(credit ? { enforceCoverage: true } : {}),
        },
        trx,
      )
      .catch((err: unknown) => {
        if (err instanceof CoverageBreachError) throw this.noMetal();
        throw toApiError(err);
      });
    const row = await trx
      .insertInto('wallet_adjustments')
      .values({
        customer_id: p.customerId,
        unit: p.unit,
        direction: p.direction,
        amount,
        reason: p.reason,
        journal_id: journal.journalId,
        approval_request_id: ctx.requestId,
        requested_by: ctx.makerId,
        approved_by: ctx.checkerId,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: ctx.checkerId,
        action: 'wallet.adjusted',
        entityType: 'customer',
        entityId: p.customerId,
        after: { adjustmentId: row.id, unit: p.unit, direction: p.direction, amount: p.amount, journalId: journal.journalId, makerId: ctx.makerId, approvalId: ctx.requestId },
      },
      trx,
    );
    await this.outbox.enqueue(
      {
        type: 'wallet.adjusted',
        aggregateType: 'wallet_adjustment',
        aggregateId: row.id,
        payload: { customerId: p.customerId, adjustmentId: row.id, unit: p.unit, direction: p.direction, amount: p.amount },
      },
      trx,
    );
    return `wallet adjustment ${row.id} posted (journal ${journal.journalId})`;
  }

  /** One customer's adjustments, newest first. The reason and the names are for staff only. */
  async listForCustomer(customerId: string): Promise<JsonValue[]> {
    const rows = await this.db
      .selectFrom('wallet_adjustments')
      .select(['id', 'unit', 'direction', 'amount', 'created_at'])
      .where('customer_id', '=', customerId)
      .orderBy('created_at', 'desc')
      .limit(100)
      .execute();
    return rows.map((r) => ({ id: r.id, unit: r.unit, direction: r.direction, amount: r.amount.toString(), createdAt: r.created_at.toISOString() }));
  }

  async listForStaff(customerId: string, limit = 50): Promise<JsonValue[]> {
    const rows = await this.db
      .selectFrom('wallet_adjustments as w')
      .innerJoin('staff_users as m', 'm.id', 'w.requested_by')
      .innerJoin('staff_users as c', 'c.id', 'w.approved_by')
      .select(['w.id', 'w.unit', 'w.direction', 'w.amount', 'w.reason', 'w.created_at', 'm.display_name as requested_name', 'c.display_name as approved_name'])
      .where('w.customer_id', '=', customerId)
      .orderBy('w.created_at', 'desc')
      .limit(limit)
      .execute();
    return rows.map((r) => ({
      id: r.id,
      unit: r.unit,
      direction: r.direction,
      amount: r.amount.toString(),
      reason: r.reason,
      requestedByName: r.requested_name,
      approvedByName: r.approved_name,
      createdAt: r.created_at.toISOString(),
    }));
  }

  /** A debit takes free balance only; a metal credit needs metal the vault holds beyond what customers own. */
  private async checkRoom(trx: Db, p: WalletAdjustmentPayload): Promise<void> {
    const amount = BigInt(p.amount);
    if (p.direction === 'DEBIT') {
      const available = await this.ledger.lockBalance(await this.ledger.getCustomerAccountId(p.customerId, 'available', p.unit, trx), trx);
      if (amount > available) throw new ApiException(422, ErrorCode.INSUFFICIENT_FUNDS, 'The customer has less than this available');
      return;
    }
    const instrument = INSTRUMENT_OF[p.unit];
    if (instrument === undefined) return;
    await lockCapacityGuard(trx, instrument);
    if (!canSettleBuy(await sellCapacity(trx, instrument), amount)) throw this.noMetal();
  }

  private noMetal(): ApiException {
    return new ApiException(409, ErrorCode.INSUFFICIENT_CAPACITY, 'The vault does not hold this much beyond what customers own');
  }

  /** The customer's full name, null before verification, undefined when there is no such customer. */
  private async customerName(db: Db, customerId: string): Promise<string | null | undefined> {
    const row = await db
      .selectFrom('customers as c')
      .leftJoin('customer_profiles as p', 'p.customer_id', 'c.id')
      .select(['p.first_name', 'p.last_name'])
      .where('c.id', '=', customerId)
      .executeTakeFirst();
    return row && ([row.first_name, row.last_name].filter(Boolean).join(' ') || null);
  }
}

/** ADJUST_CUSTOMER_BALANCE: posts the adjustment when approved; everything is checked again then. */
export class AdjustCustomerBalanceHandler implements ApprovalHandler {
  constructor(private readonly adjustments: WalletAdjustmentService) {}

  validatePayload(payload: unknown): string | undefined {
    return walletAdjustmentPayloadSchema.safeParse(payload).success ? undefined : 'payload must be { customerId, customerName, unit, direction, amount, reason }';
  }

  checkSubmit(trx: Db, payload: JsonValue): Promise<void> {
    return this.adjustments.checkRequest(trx, walletAdjustmentPayloadSchema.parse(payload));
  }

  execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    return this.adjustments.applyApproved(trx, ctx, walletAdjustmentPayloadSchema.parse(ctx.payload));
  }
}
