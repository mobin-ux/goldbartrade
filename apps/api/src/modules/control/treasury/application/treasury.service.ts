import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ErrorCode,
  type SegregationView,
  type TreasuryTransferPayload,
  type TreasuryTransferRequest,
  type TreasuryTransferView,
} from '@sharghi/contracts';
import { sql, type Selectable } from 'kysely';
import { ApiException, errorBody, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { JsonValue, TreasuryTransferDirection, TreasuryTransferState, TreasuryTransfersTable } from '../../../../db/types.js';
import { concurrentModification, iso, okResult, refusal } from '../../../customer-access/common/results.js';
import { LedgerService } from '../../../money-core/ledger/application/ledger.service.js';
import {
  freeLiquidity,
  segregationExcess,
  segregationGap,
  segregationShortfall,
  sweepableExcess,
} from '../../../money-core/ledger/domain/cash-position.js';
import { ApprovalsService } from '../../../platform/approvals/application/approvals.service.js';
import type { ApprovalExecutionContext } from '../../../platform/approvals/domain/approval.types.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { sourceLedgerKind, transferJournalLines, treasuryTransferMachine } from '../domain/treasury-transfer.js';

export interface TreasuryActor {
  id: string;
  permissions: ReadonlySet<string>;
}

type TransferRow = Selectable<TreasuryTransfersTable>;

const SWEEP: TreasuryTransferDirection = 'SWEEP_TO_OPERATING';
/** Serialises every sweep decision so two sweeps can never both claim the same excess. */
const SWEEP_LOCK = sql`SELECT pg_advisory_xact_lock(hashtext('treasury.sweep'))`;

/**
 * Segregation of customer funds (brief §10, P5-1). Records REAL bank transfers between the
 * customer-funds and operating accounts so the ledger keeps matching both bank statements:
 *   request (maker) → TREASURY_TRANSFER approval (checker) → APPROVED row → executed with the bank
 *   tracking number (journal posts) | cancelled.
 * A sweep out of the customer-funds account is limited to the excess over customer liabilities, at
 * request and again at approval. Recording an executed transfer is never refused on the gap: it
 * reflects what the bank already did; a resulting shortfall is logged and audited (reconciliation
 * cases arrive in slice 4).
 */
@Injectable()
export class TreasuryService {
  private readonly logger = new Logger('Treasury');

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  // -------------------------------------------------------------------------
  // Reads
  // -------------------------------------------------------------------------

  async segregation(): Promise<SegregationView> {
    const db = this.db;
    const [position, promised, customerFunds, operating, transfers] = await Promise.all([
      this.ledger.cashPosition(db),
      this.promisedSweeps(db, true),
      db.selectFrom('company_receiving_accounts').select(['id', 'bank_name_fa', 'iban']).where('active', '=', true).orderBy('created_at').execute(),
      db.selectFrom('company_operating_accounts').select(['id', 'bank_name_fa', 'iban']).where('active', '=', true).orderBy('created_at').execute(),
      this.list({}, 20),
    ]);
    const acc = (r: { id: string; bank_name_fa: string; iban: string }) => ({ id: r.id, bankNameFa: r.bank_name_fa, iban: r.iban });
    return {
      customerFundsBankIrr: position.customerFundsBank.toString(),
      operatingBankIrr: position.operatingBank.toString(),
      customerLiabilitiesIrr: position.customerLiabilities.toString(),
      gapIrr: segregationGap(position).toString(),
      shortfallIrr: segregationShortfall(position).toString(),
      excessIrr: segregationExcess(position).toString(),
      sweepableIrr: sweepableExcess(position, promised).toString(),
      counterpartyCashPayableIrr: position.counterpartyCashPayable.toString(),
      freeLiquidityIrr: freeLiquidity(position).toString(),
      accounts: { customerFunds: customerFunds.map(acc), operating: operating.map(acc) },
      transfers,
    };
  }

  async list(filter: { state?: TreasuryTransferState | undefined }, limit = 100): Promise<TreasuryTransferView[]> {
    let q = this.db
      .selectFrom('treasury_transfers as t')
      .innerJoin('company_receiving_accounts as c', 'c.id', 't.customer_funds_account_id')
      .innerJoin('company_operating_accounts as o', 'o.id', 't.operating_account_id')
      .selectAll('t')
      .select(['c.iban as customer_funds_iban', 'o.iban as operating_iban'])
      .orderBy('t.created_at', 'desc')
      .limit(limit);
    if (filter.state) q = q.where('t.state', '=', filter.state);
    const rows = await q.execute();
    return rows.map((r) => transferView(r, r.customer_funds_iban, r.operating_iban));
  }

  // -------------------------------------------------------------------------
  // Request (maker) and approval (checker)
  // -------------------------------------------------------------------------

  /** Submits a TREASURY_TRANSFER approval; a sweep must fit the excess not yet promised. */
  async requestTransfer(trx: Db, staff: TreasuryActor, body: TreasuryTransferRequest, meta: RequestMeta): Promise<HandlerResult> {
    const accounts = await this.resolveAccounts(trx, body.customerFundsAccountId, body.operatingAccountId);
    if (!accounts.ok) return refusal(accounts.status, accounts.code, accounts.message);
    const amount = BigInt(body.amountIrr);
    if (body.direction === SWEEP) {
      await SWEEP_LOCK.execute(trx);
      const sweepable = sweepableExcess(await this.ledger.cashPosition(trx), await this.promisedSweeps(trx, true));
      if (amount > sweepable) return sweepRefusal(sweepable);
    }
    const payload: TreasuryTransferPayload = {
      direction: body.direction,
      amountIrr: body.amountIrr,
      customerFundsAccountId: accounts.customerFundsAccountId,
      operatingAccountId: accounts.operatingAccountId,
      note: body.note ?? null,
    };
    const r = await this.approvals.submit(trx, staff, { type: 'TREASURY_TRANSFER', payload: payload as unknown as JsonValue }, meta);
    if (!r.ok) return { status: r.status, body: errorBody(r.code, r.message) };
    return okResult(202, { approval: { id: r.value.id, type: 'TREASURY_TRANSFER', state: 'PENDING' } });
  }

  /** Approved TREASURY_TRANSFER: runs inside the approving transaction; throws to keep it PENDING. */
  async applyApproved(trx: Db, ctx: ApprovalExecutionContext, p: TreasuryTransferPayload): Promise<string> {
    const accounts = await this.resolveAccounts(trx, p.customerFundsAccountId, p.operatingAccountId);
    if (!accounts.ok) throw new ApiException(accounts.status, accounts.code, accounts.message);
    const amount = BigInt(p.amountIrr);
    if (p.direction === SWEEP) {
      await SWEEP_LOCK.execute(trx);
      // Other PENDING requests are not promises yet; only APPROVED, unexecuted sweeps are.
      const sweepable = sweepableExcess(await this.ledger.cashPosition(trx), await this.promisedSweeps(trx, false));
      if (amount > sweepable) {
        throw new ApiException(409, ErrorCode.SWEEP_EXCEEDS_EXCESS, sweepMessage(sweepable));
      }
    }
    const row = await trx
      .insertInto('treasury_transfers')
      .values({
        direction: p.direction,
        amount_irr: amount,
        customer_funds_account_id: accounts.customerFundsAccountId,
        operating_account_id: accounts.operatingAccountId,
        approval_request_id: ctx.requestId,
        requested_by: ctx.makerId,
        approved_by: ctx.checkerId,
        note: p.note,
      })
      .returning(['id'])
      .executeTakeFirstOrThrow();
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: ctx.checkerId,
        action: 'treasury.transfer.approved',
        entityType: 'treasury_transfer',
        entityId: row.id,
        after: { state: 'APPROVED', direction: p.direction, amountIrr: p.amountIrr, makerId: ctx.makerId, approvalId: ctx.requestId },
      },
      trx,
    );
    await this.outbox.enqueue(
      { type: 'treasury.transfer.approved', aggregateType: 'treasury_transfer', aggregateId: row.id, payload: { transferId: row.id, direction: p.direction, amountIrr: p.amountIrr } },
      trx,
    );
    return `treasury transfer ${row.id} approved`;
  }

  // -------------------------------------------------------------------------
  // Execute / cancel
  // -------------------------------------------------------------------------

  /**
   * Records the real bank transfer: posts the TREASURY_TRANSFER journal (the transfer id is the
   * ledger idempotency key, so a transfer posts at most once). The bank code is the source
   * account's bank; the tracking number is unique per bank.
   */
  async execute(trx: Db, staff: TreasuryActor, id: string, trackingNumber: string, meta: RequestMeta): Promise<HandlerResult> {
    const t = await this.lock(trx, id);
    if (!t) return refusal(404, ErrorCode.NOT_FOUND, 'Treasury transfer not found');
    if (!treasuryTransferMachine.can(t.state, 'execute')) return refusal(409, ErrorCode.ILLEGAL_STATE, `Treasury transfer is ${t.state}`);

    const source =
      t.direction === SWEEP
        ? await trx.selectFrom('company_receiving_accounts').select('bank_code').where('id', '=', t.customer_funds_account_id).executeTakeFirstOrThrow()
        : await trx.selectFrom('company_operating_accounts').select('bank_code').where('id', '=', t.operating_account_id).executeTakeFirstOrThrow();
    const taken = await trx
      .selectFrom('treasury_transfers')
      .select('id')
      .where('bank_code', '=', source.bank_code)
      .where('tracking_number', '=', trackingNumber)
      .executeTakeFirst();
    if (taken) return refusal(409, ErrorCode.DUPLICATE_TRACKING_NUMBER, 'This tracking number is already recorded for a transfer');

    const [customerFundsBank, operatingBank] = await Promise.all([
      this.ledger.getCompanyAccountId('customer_funds_bank', 'IRR', trx),
      this.ledger.getCompanyAccountId('operating_bank', 'IRR', trx),
    ]);
    const sourceAccount = sourceLedgerKind(t.direction) === 'customer_funds_bank' ? customerFundsBank : operatingBank;
    const sourceBalance = await this.ledger.lockBalance(sourceAccount, trx);
    if (sourceBalance < t.amount_irr) {
      // The bank allowed it but the ledger cannot: something is unrecorded. Reconcile first.
      return refusal(
        409,
        ErrorCode.TREASURY_SOURCE_INSUFFICIENT,
        `The ledger balance of the source account is ${sourceBalance.toString()} IRR, below the transfer; reconcile the account first`,
      );
    }
    const journal = await this.ledger.postJournal(
      {
        idempotencyKey: t.id,
        type: 'TREASURY_TRANSFER',
        causation: { type: 'treasury_transfer', id: t.id },
        actor: { type: 'staff', id: staff.id },
        lines: transferJournalLines(t.direction, t.amount_irr, { customerFundsBank, operatingBank }),
      },
      trx,
    );
    const to = treasuryTransferMachine.next(t.state, 'execute');
    const updated = await trx
      .updateTable('treasury_transfers')
      .set({
        state: to,
        bank_code: source.bank_code,
        tracking_number: trackingNumber,
        executed_by: staff.id,
        executed_at: sql<Date>`now()`,
        journal_id: journal.journalId,
        version: t.version + 1,
        updated_at: sql<Date>`now()`,
      })
      .where('id', '=', t.id)
      .where('version', '=', t.version)
      .returningAll()
      .executeTakeFirst();
    if (!updated) throw concurrentModification();
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: 'treasury.transfer.executed',
        entityType: 'treasury_transfer',
        entityId: t.id,
        before: { state: t.state },
        after: { state: to, journalId: journal.journalId, direction: t.direction, amountIrr: t.amount_irr.toString() },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    await this.outbox.enqueue(
      { type: 'treasury.transfer.executed', aggregateType: 'treasury_transfer', aggregateId: t.id, payload: { transferId: t.id, direction: t.direction, amountIrr: t.amount_irr.toString() } },
      trx,
    );
    await this.flagShortfall(trx, t.id, staff.id);
    return okResult(200, { transfer: await this.viewOf(trx, updated) });
  }

  async cancel(trx: Db, staff: TreasuryActor, id: string, reason: string, meta: RequestMeta): Promise<HandlerResult> {
    const t = await this.lock(trx, id);
    if (!t) return refusal(404, ErrorCode.NOT_FOUND, 'Treasury transfer not found');
    if (!treasuryTransferMachine.can(t.state, 'cancel')) return refusal(409, ErrorCode.ILLEGAL_STATE, `Treasury transfer is ${t.state}`);
    const to = treasuryTransferMachine.next(t.state, 'cancel');
    const updated = await trx
      .updateTable('treasury_transfers')
      .set({ state: to, cancelled_by: staff.id, cancelled_at: sql<Date>`now()`, cancel_reason: reason, version: t.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', t.id)
      .where('version', '=', t.version)
      .returningAll()
      .executeTakeFirst();
    if (!updated) throw concurrentModification();
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: 'treasury.transfer.cancelled',
        entityType: 'treasury_transfer',
        entityId: t.id,
        before: { state: t.state },
        after: { state: to, reason },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    await this.outbox.enqueue(
      { type: 'treasury.transfer.cancelled', aggregateType: 'treasury_transfer', aggregateId: t.id, payload: { transferId: t.id } },
      trx,
    );
    return okResult(200, { transfer: await this.viewOf(trx, updated) });
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  /** Excess already promised to sweeps: APPROVED, unexecuted rows (+ PENDING requests if asked). */
  private async promisedSweeps(db: Db, includePending: boolean): Promise<bigint> {
    const approved = await db
      .selectFrom('treasury_transfers')
      .select(sql<string>`COALESCE(SUM(amount_irr), 0)::text`.as('total'))
      .where('state', '=', 'APPROVED')
      .where('direction', '=', SWEEP)
      .executeTakeFirstOrThrow();
    let total = BigInt(approved.total);
    if (includePending) {
      const pending = await db
        .selectFrom('approval_requests')
        .select(sql<string>`COALESCE(SUM((payload_json->>'amountIrr')::numeric), 0)::text`.as('total'))
        .where('type', '=', 'TREASURY_TRANSFER')
        .where('state', '=', 'PENDING')
        .where(sql<boolean>`payload_json->>'direction' = ${SWEEP}`)
        .executeTakeFirstOrThrow();
      total += BigInt(pending.total);
    }
    return total;
  }

  private async resolveAccounts(
    trx: Db,
    customerFundsAccountId: string | undefined,
    operatingAccountId: string | undefined,
  ): Promise<{ ok: true; customerFundsAccountId: string; operatingAccountId: string } | { ok: false; status: number; code: ErrorCode; message: string }> {
    let cf = trx.selectFrom('company_receiving_accounts').select('id').where('active', '=', true);
    cf = customerFundsAccountId ? cf.where('id', '=', customerFundsAccountId) : cf.orderBy('created_at').limit(1);
    let op = trx.selectFrom('company_operating_accounts').select('id').where('active', '=', true);
    op = operatingAccountId ? op.where('id', '=', operatingAccountId) : op.orderBy('created_at').limit(1);
    const [c, o] = await Promise.all([cf.executeTakeFirst(), op.executeTakeFirst()]);
    if (!c) return { ok: false, status: 422, code: ErrorCode.VALIDATION, message: 'No active customer-funds bank account with that id' };
    if (!o) return { ok: false, status: 422, code: ErrorCode.VALIDATION, message: 'No active operating bank account with that id' };
    return { ok: true, customerFundsAccountId: c.id, operatingAccountId: o.id };
  }

  /** After a sweep, customers may have sold meanwhile: a shortfall is alerted, never hidden. */
  private async flagShortfall(trx: Db, transferId: string, staffId: string): Promise<void> {
    const shortfall = segregationShortfall(await this.ledger.cashPosition(trx));
    if (shortfall === 0n) return;
    this.logger.error(`segregation shortfall of ${shortfall.toString()} IRR after treasury transfer ${transferId}; record a top-up`);
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staffId,
        action: 'treasury.segregation.shortfall',
        entityType: 'treasury_transfer',
        entityId: transferId,
        after: { shortfallIrr: shortfall.toString() },
      },
      trx,
    );
  }

  private lock(trx: Db, id: string): Promise<TransferRow | undefined> {
    return trx.selectFrom('treasury_transfers').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
  }

  private async viewOf(db: Db, row: TransferRow): Promise<JsonValue> {
    const [c, o] = await Promise.all([
      db.selectFrom('company_receiving_accounts').select('iban').where('id', '=', row.customer_funds_account_id).executeTakeFirstOrThrow(),
      db.selectFrom('company_operating_accounts').select('iban').where('id', '=', row.operating_account_id).executeTakeFirstOrThrow(),
    ]);
    return transferView(row, c.iban, o.iban) as unknown as JsonValue;
  }
}

function transferView(r: TransferRow, customerFundsIban: string, operatingIban: string): TreasuryTransferView {
  return {
    id: r.id,
    direction: r.direction,
    amountIrr: r.amount_irr.toString(),
    state: r.state,
    customerFundsIban,
    operatingIban,
    approvalRequestId: r.approval_request_id,
    requestedBy: r.requested_by,
    approvedBy: r.approved_by,
    note: r.note,
    trackingNumber: r.tracking_number,
    executedAt: iso(r.executed_at),
    cancelReason: r.cancel_reason,
    createdAt: r.created_at.toISOString(),
  };
}

function sweepMessage(sweepable: bigint): string {
  return `A sweep may take at most the excess over customer liabilities not yet promised: ${sweepable.toString()} IRR`;
}

function sweepRefusal(sweepable: bigint): HandlerResult {
  return refusal(409, ErrorCode.SWEEP_EXCEEDS_EXCESS, sweepMessage(sweepable));
}
