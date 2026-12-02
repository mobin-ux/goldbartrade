import { Inject, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type CapitalMovementPayload,
  type CapitalMovementRequest,
  type CapitalMovementView,
  type ExpensePayload,
  type ExpenseRequest,
  type ExpenseView,
} from '@sharghi/contracts';
import { sql, type Selectable } from 'kysely';
import { ApiException, errorBody, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { CapitalMovementsTable, ExpenseCategory, ExpensesTable, JsonValue } from '../../../../db/types.js';
import { okResult, refusal } from '../../../customer-access/common/results.js';
import { LedgerService } from '../../../money-core/ledger/application/ledger.service.js';
import { freeLiquidity } from '../../../money-core/ledger/domain/cash-position.js';
import { ApprovalsService } from '../../../platform/approvals/application/approvals.service.js';
import type { ApprovalExecutionContext } from '../../../platform/approvals/domain/approval.types.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { capitalJournalLines, capitalJournalType, capitalWithdrawalAllowed, expenseJournalLines } from '../domain/expense.js';
import { bankTrackingInUse } from './bank-tracking.js';
import type { TreasuryActor } from './treasury.service.js';

type Refusal = { ok: false; status: number; code: ErrorCode; message: string };
type OperatingAccount = { id: string; bank_code: string; iban: string };

/**
 * Operating expenses and capital movements (P5-10). Each is a real payment on the operating bank,
 * entered with its bank tracking number by finance and posted only when a different person with
 * second-approval rights approves the stored command (the approval id is the ledger idempotency
 * key, so a command posts at most once). Neither can touch the customer-funds account: the
 * journal lines never name it, and the 016 database guard refuses it anyway.
 */
@Injectable()
export class ExpenseService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  // -------------------------------------------------------------------------
  // Expenses
  // -------------------------------------------------------------------------

  async listExpenses(filter: { category?: ExpenseCategory | undefined; from?: string | undefined; to?: string | undefined }): Promise<ExpenseView[]> {
    let q = this.db
      .selectFrom('expenses as e')
      .innerJoin('company_operating_accounts as o', 'o.id', 'e.operating_account_id')
      .selectAll('e')
      .select('o.iban as operating_iban')
      .orderBy('e.paid_at', 'desc')
      .limit(500);
    if (filter.category) q = q.where('e.category', '=', filter.category);
    if (filter.from) q = q.where('e.paid_at', '>=', new Date(filter.from));
    if (filter.to) q = q.where('e.paid_at', '<', new Date(filter.to));
    return (await q.execute()).map((r) => expenseView(r, r.operating_iban));
  }

  async requestExpense(trx: Db, staff: TreasuryActor, body: ExpenseRequest, meta: RequestMeta): Promise<HandlerResult> {
    const account = await this.operatingAccount(trx, body.operatingAccountId);
    if (!account.ok) return refusal(account.status, account.code, account.message);
    if (await bankTrackingInUse(trx, account.value.bank_code, body.trackingNumber, true)) return duplicateTracking();
    // An expense records a payment already made: a future payment time is a data-entry error.
    // Judged on the database clock with five minutes of grace for clock skew.
    const { rows } = await sql<{ future: boolean }>`SELECT ${body.paidAt}::timestamptz > now() + interval '5 minutes' AS future`.execute(trx);
    if (rows[0]?.future === true) return refusal(422, ErrorCode.VALIDATION, 'paidAt is in the future');
    const payload: ExpensePayload = {
      category: body.category,
      amountIrr: body.amountIrr,
      trackingNumber: body.trackingNumber,
      paidAt: body.paidAt,
      description: body.description,
      operatingAccountId: account.value.id,
    };
    return this.submit(trx, staff, 'RECORD_EXPENSE', payload as unknown as JsonValue, meta);
  }

  /** Approved RECORD_EXPENSE: runs in the approving transaction; a throw keeps the request PENDING. */
  async applyExpense(trx: Db, ctx: ApprovalExecutionContext, p: ExpensePayload): Promise<string> {
    const account = await this.approvedAccount(trx, p.operatingAccountId, p.trackingNumber);
    const amount = BigInt(p.amountIrr);
    const [expenses, operatingBank] = await Promise.all([
      this.ledger.getCompanyAccountId('expenses', 'IRR', trx),
      this.ledger.getCompanyAccountId('operating_bank', 'IRR', trx),
    ]);
    await this.requireBalance(trx, operatingBank, amount);
    const journal = await this.ledger.postJournal(
      {
        idempotencyKey: ctx.requestId,
        type: 'EXPENSE',
        causation: { type: 'approval_request', id: ctx.requestId },
        actor: { type: 'staff', id: ctx.checkerId },
        lines: expenseJournalLines(amount, { expenses, operatingBank }),
      },
      trx,
    );
    const row = await trx
      .insertInto('expenses')
      .values({
        category: p.category,
        amount_irr: amount,
        operating_account_id: account.id,
        bank_code: account.bank_code,
        tracking_number: p.trackingNumber,
        paid_at: new Date(p.paidAt),
        description: p.description,
        approval_request_id: ctx.requestId,
        requested_by: ctx.makerId,
        approved_by: ctx.checkerId,
        journal_id: journal.journalId,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: ctx.checkerId,
        action: 'expense.recorded',
        entityType: 'expense',
        entityId: row.id,
        after: { category: p.category, amountIrr: p.amountIrr, journalId: journal.journalId, makerId: ctx.makerId, approvalId: ctx.requestId },
      },
      trx,
    );
    await this.outbox.enqueue(
      { type: 'expense.recorded', aggregateType: 'expense', aggregateId: row.id, payload: { expenseId: row.id, category: p.category, amountIrr: p.amountIrr } },
      trx,
    );
    return `expense ${row.id} recorded (journal ${journal.journalId})`;
  }

  // -------------------------------------------------------------------------
  // Capital movements
  // -------------------------------------------------------------------------

  async listCapital(): Promise<CapitalMovementView[]> {
    const rows = await this.db
      .selectFrom('capital_movements as c')
      .innerJoin('company_operating_accounts as o', 'o.id', 'c.operating_account_id')
      .selectAll('c')
      .select('o.iban as operating_iban')
      .orderBy('c.created_at', 'desc')
      .limit(500)
      .execute();
    return rows.map((r) => capitalView(r, r.operating_iban));
  }

  async requestCapital(trx: Db, staff: TreasuryActor, body: CapitalMovementRequest, meta: RequestMeta): Promise<HandlerResult> {
    const account = await this.operatingAccount(trx, body.operatingAccountId);
    if (!account.ok) return refusal(account.status, account.code, account.message);
    if (await bankTrackingInUse(trx, account.value.bank_code, body.trackingNumber, true)) return duplicateTracking();
    if (body.direction === 'WITHDRAWAL') {
      const free = freeLiquidity(await this.ledger.cashPosition(trx));
      if (!capitalWithdrawalAllowed(free, BigInt(body.amountIrr))) return refusal(409, ErrorCode.FREE_LIQUIDITY_INSUFFICIENT, freeCashMessage(free));
    }
    const payload: CapitalMovementPayload = {
      direction: body.direction,
      amountIrr: body.amountIrr,
      trackingNumber: body.trackingNumber,
      note: body.note,
      operatingAccountId: account.value.id,
    };
    return this.submit(trx, staff, 'CAPITAL_MOVEMENT', payload as unknown as JsonValue, meta);
  }

  /** Approved CAPITAL_MOVEMENT; a withdrawal is checked against free company cash again (P5-17). */
  async applyCapital(trx: Db, ctx: ApprovalExecutionContext, p: CapitalMovementPayload): Promise<string> {
    const account = await this.approvedAccount(trx, p.operatingAccountId, p.trackingNumber);
    const amount = BigInt(p.amountIrr);
    const [capital, operatingBank] = await Promise.all([
      this.ledger.getCompanyAccountId('capital', 'IRR', trx),
      this.ledger.getCompanyAccountId('operating_bank', 'IRR', trx),
    ]);
    if (p.direction === 'WITHDRAWAL') {
      await this.requireBalance(trx, operatingBank, amount);
      const free = freeLiquidity(await this.ledger.cashPosition(trx));
      if (!capitalWithdrawalAllowed(free, amount)) throw new ApiException(409, ErrorCode.FREE_LIQUIDITY_INSUFFICIENT, freeCashMessage(free));
    }
    const journal = await this.ledger.postJournal(
      {
        idempotencyKey: ctx.requestId,
        type: capitalJournalType(p.direction),
        causation: { type: 'approval_request', id: ctx.requestId },
        actor: { type: 'staff', id: ctx.checkerId },
        lines: capitalJournalLines(p.direction, amount, { capital, operatingBank }),
      },
      trx,
    );
    const row = await trx
      .insertInto('capital_movements')
      .values({
        direction: p.direction,
        amount_irr: amount,
        operating_account_id: account.id,
        bank_code: account.bank_code,
        tracking_number: p.trackingNumber,
        note: p.note,
        approval_request_id: ctx.requestId,
        requested_by: ctx.makerId,
        approved_by: ctx.checkerId,
        journal_id: journal.journalId,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: ctx.checkerId,
        action: 'capital.recorded',
        entityType: 'capital_movement',
        entityId: row.id,
        after: { direction: p.direction, amountIrr: p.amountIrr, journalId: journal.journalId, makerId: ctx.makerId, approvalId: ctx.requestId },
      },
      trx,
    );
    await this.outbox.enqueue(
      { type: 'capital.recorded', aggregateType: 'capital_movement', aggregateId: row.id, payload: { capitalMovementId: row.id, direction: p.direction, amountIrr: p.amountIrr } },
      trx,
    );
    return `capital ${p.direction.toLowerCase()} ${row.id} recorded (journal ${journal.journalId})`;
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private async submit(trx: Db, staff: TreasuryActor, type: 'RECORD_EXPENSE' | 'CAPITAL_MOVEMENT', payload: JsonValue, meta: RequestMeta): Promise<HandlerResult> {
    const r = await this.approvals.submit(trx, staff, { type, payload }, meta);
    if (!r.ok) return { status: r.status, body: errorBody(r.code, r.message) };
    return okResult(202, { approval: { id: r.value.id, type, state: 'PENDING' } });
  }

  private async operatingAccount(trx: Db, id: string | undefined): Promise<{ ok: true; value: OperatingAccount } | Refusal> {
    let q = trx.selectFrom('company_operating_accounts').select(['id', 'bank_code', 'iban']).where('active', '=', true);
    q = id ? q.where('id', '=', id) : q.orderBy('created_at').limit(1);
    const row = await q.executeTakeFirst();
    return row ? { ok: true, value: row } : { ok: false, status: 422, code: ErrorCode.VALIDATION, message: 'No active operating bank account with that id' };
  }

  /** At approval: the account must still be active and the tracking number still unused. */
  private async approvedAccount(trx: Db, id: string, trackingNumber: string): Promise<OperatingAccount> {
    const account = await this.operatingAccount(trx, id);
    if (!account.ok) throw new ApiException(account.status, account.code, account.message);
    // `pending: false`: the request being approved is itself still PENDING.
    if (await bankTrackingInUse(trx, account.value.bank_code, trackingNumber, false)) {
      throw new ApiException(409, ErrorCode.DUPLICATE_TRACKING_NUMBER, 'This tracking number is already recorded for this bank');
    }
    return account.value;
  }

  /** Lock the operating balance first so a short ledger is a clean refusal, not a failed check. */
  private async requireBalance(trx: Db, operatingBank: string, amount: bigint): Promise<void> {
    const balance = await this.ledger.lockBalance(operatingBank, trx);
    if (balance < amount) {
      throw new ApiException(
        409,
        ErrorCode.TREASURY_SOURCE_INSUFFICIENT,
        `The operating bank ledger balance is ${balance.toString()} IRR, below this payment; reconcile the account first`,
      );
    }
  }
}

function duplicateTracking(): HandlerResult {
  return refusal(409, ErrorCode.DUPLICATE_TRACKING_NUMBER, 'This tracking number is already recorded or requested for this bank');
}

function freeCashMessage(free: bigint): string {
  return `Free company cash is ${free.toString()} IRR after covering customer funds and hedge payables; a capital withdrawal must fit inside it`;
}

function expenseView(r: Selectable<ExpensesTable>, operatingIban: string): ExpenseView {
  return {
    id: r.id,
    category: r.category,
    amountIrr: r.amount_irr.toString(),
    operatingIban,
    trackingNumber: r.tracking_number,
    paidAt: r.paid_at.toISOString(),
    description: r.description,
    approvalRequestId: r.approval_request_id,
    requestedBy: r.requested_by,
    approvedBy: r.approved_by,
    journalId: r.journal_id,
    createdAt: r.created_at.toISOString(),
  };
}

function capitalView(r: Selectable<CapitalMovementsTable>, operatingIban: string): CapitalMovementView {
  return {
    id: r.id,
    direction: r.direction,
    amountIrr: r.amount_irr.toString(),
    operatingIban,
    trackingNumber: r.tracking_number,
    note: r.note,
    approvalRequestId: r.approval_request_id,
    requestedBy: r.requested_by,
    approvedBy: r.approved_by,
    journalId: r.journal_id,
    createdAt: r.created_at.toISOString(),
  };
}
