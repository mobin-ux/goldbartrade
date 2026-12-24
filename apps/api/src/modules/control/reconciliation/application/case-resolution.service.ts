import { Inject, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type CarryForwardPayload,
  type CaseCarryForward,
  type CaseCorrect,
  type CaseMatch,
  type CaseTransfer,
  type CloseBusinessDayPayload,
  type CorrectingJournalPayload,
} from '@sharghi/contracts';
import { tomanToRial } from '@sharghi/money';
import { sql } from 'kysely';
import { ApiException, errorBody, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import type { BankLedgerKind, CaseResolvedRefType, CorrectionTemplate, JsonValue } from '../../../../db/types.js';
import { okResult, refusal } from '../../../customer-access/common/results.js';
import { LedgerService } from '../../../money-core/ledger/application/ledger.service.js';
import { ApprovalsService } from '../../../platform/approvals/application/approvals.service.js';
import type { ApprovalExecutionContext, StaffActor } from '../../../platform/approvals/domain/approval.types.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import {
  blockingTotal,
  carryForwardCheck,
  correctionBankKind,
  correctionLines,
  correctionTemplate,
  transferCovers,
} from '../domain/case-resolution.js';
import { BankStatementService } from './bank-statement.service.js';
import { ReconciliationRunService, type CaseRow, type DayRow } from './reconciliation-run.service.js';

const notResolvable = (message: string): ApiException => new ApiException(409, ErrorCode.CASE_NOT_RESOLVABLE, message);

/**
 * Resolving reconciliation cases and closing a business day (ADR 0011). A person resolves a case only
 * with evidence the server checks: a manual match, an approved correcting journal (P5-8, P5-25), or a
 * covering treasury transfer (P5-24). Timing items are carried forward (P5-22) and the day is closed
 * (P5-7, P5-23) through second approval; every approval re-checks its facts inside the approving
 * transaction.
 */
@Injectable()
export class CaseResolutionService {
  constructor(
    @Inject(ReconciliationRunService) private readonly runs: ReconciliationRunService,
    @Inject(BankStatementService) private readonly statements: BankStatementService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  // -------------------------------------------------------------------------
  // Manual match (one person, audited; nothing is posted and the amounts must agree)
  // -------------------------------------------------------------------------

  async match(trx: Db, staff: StaffActor, caseId: string, body: CaseMatch, meta: RequestMeta): Promise<HandlerResult> {
    const c = await this.runs.caseById(trx, caseId, true);
    if (!c) return refusal(404, ErrorCode.NOT_FOUND, 'Reconciliation case not found');
    if (c.state === 'RESOLVED') return refusal(409, ErrorCode.CASE_NOT_RESOLVABLE, 'The case is already resolved');
    if (c.kind === 'BANK_UNMATCHED_LINE') {
      if (c.ref_key !== body.lineId) return refusal(422, ErrorCode.VALIDATION, 'lineId must be the line of this case');
    } else if (c.kind !== 'BANK_UNMATCHED_JOURNAL') {
      return refusal(409, ErrorCode.CASE_NOT_RESOLVABLE, `A ${c.kind} case is not resolved by a match`);
    }

    const outcome = await this.statements.matchManually(trx, body.lineId, body.movement, staff.id);
    if (!outcome.matched) return refusal(409, ErrorCode.CASE_NOT_RESOLVABLE, `The line and the movement do not match: ${outcome.reason}`);
    const journalRef = `${outcome.journalId}:${outcome.ledgerKind}`;
    if (c.kind === 'BANK_UNMATCHED_JOURNAL' && c.ref_key !== journalRef) {
      // Thrown, not refused: the match above must not be kept.
      throw notResolvable("The movement's journal is not the journal of this case");
    }

    // Every live case of the line, and of the journal's side, is resolved by this match (any day).
    const { rows } = await sql<{ id: string; business_date: string }>`
      UPDATE reconciliation_cases
         SET state = 'RESOLVED', resolution = 'MATCHED', resolved_by = ${staff.id}, resolved_at = now(),
             resolved_ref_type = 'bank_statement_row', resolved_ref_id = ${body.lineId}, carried_until = NULL,
             version = version + 1, updated_at = now()
       WHERE state IN ('OPEN', 'CARRIED_FORWARD')
         AND ((kind = 'BANK_UNMATCHED_LINE' AND ref_key = ${body.lineId})
           OR (kind = 'BANK_UNMATCHED_JOURNAL' AND ref_key = ${journalRef}))
      RETURNING id, business_date::text AS business_date`.execute(trx);
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: 'reconciliation.case.matched',
        entityType: 'reconciliation_case',
        entityId: c.id,
        after: { lineId: body.lineId, movementKind: body.movement.kind, movementId: body.movement.id, journalId: outcome.journalId, resolvedCases: rows.map((r) => r.id) },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return okResult(200, (await this.runs.detail(c.business_date, trx)) as unknown as JsonValue);
  }

  // -------------------------------------------------------------------------
  // Correcting journal (P5-8, P5-25): maker-checker; the amount comes from the case
  // -------------------------------------------------------------------------

  async requestCorrection(trx: Db, staff: StaffActor, caseId: string, body: CaseCorrect, meta: RequestMeta): Promise<HandlerResult> {
    const c = await this.runs.caseById(trx, caseId, false);
    if (!c) return refusal(404, ErrorCode.NOT_FOUND, 'Reconciliation case not found');
    const decided = await this.decideCorrection(trx, c, body.counterAccount);
    if ('refused' in decided) return refusal(409, ErrorCode.CASE_NOT_RESOLVABLE, decided.refused);
    const payload: CorrectingJournalPayload = { caseId: c.id, counterAccount: body.counterAccount, note: body.note };
    return this.submit(trx, staff, 'CORRECTING_JOURNAL', payload as unknown as JsonValue, meta);
  }

  /** Approved CORRECTING_JOURNAL: runs in the approving transaction; a throw keeps the request PENDING. */
  async applyCorrection(trx: Db, ctx: ApprovalExecutionContext, p: CorrectingJournalPayload): Promise<string> {
    const c = await this.runs.caseById(trx, p.caseId, true);
    if (!c) throw new ApiException(404, ErrorCode.NOT_FOUND, 'Reconciliation case not found');
    const decided = await this.decideCorrection(trx, c, p.counterAccount);
    if ('refused' in decided) throw notResolvable(decided.refused);

    const [bank, counter] = await Promise.all([
      this.ledger.getCompanyAccountId(decided.bankKind, 'IRR', trx),
      this.ledger.getCompanyAccountId(p.counterAccount, 'IRR', trx),
    ]);
    // Accounts that cannot go negative are checked first, so a short balance is a clean refusal:
    // money out lowers the bank, and clearing suspense lowers suspense.
    const amount = decided.bankNetIrr < 0n ? -decided.bankNetIrr : decided.bankNetIrr;
    if (decided.bankNetIrr < 0n) {
      const balance = await this.ledger.lockBalance(bank, trx);
      if (balance < amount) throw new ApiException(409, ErrorCode.INSUFFICIENT_FUNDS, `The ${decided.bankKind} ledger balance is ${balance.toString()} IRR, below this correction`);
    }
    if (decided.template === 'BANK_OUT_FROM_SUSPENSE') {
      const suspense = await this.ledger.lockBalance(counter, trx);
      if (suspense < amount) throw new ApiException(409, ErrorCode.INSUFFICIENT_FUNDS, `Suspense holds ${suspense.toString()} IRR, below this correction`);
    }

    const journal = await this.ledger.postJournal(
      {
        idempotencyKey: ctx.requestId,
        type: 'CORRECTING_JOURNAL',
        causation: { type: 'approval_request', id: ctx.requestId },
        actor: { type: 'staff', id: ctx.checkerId },
        lines: correctionLines(decided.bankNetIrr, { bank, counter }),
      },
      trx,
    );
    const row = await trx
      .insertInto('correcting_journals')
      .values({
        case_id: c.id,
        template: decided.template,
        bank_kind: decided.bankKind,
        bank_net_irr: decided.bankNetIrr,
        note: p.note,
        journal_id: journal.journalId,
        approval_request_id: ctx.requestId,
        requested_by: ctx.makerId,
        approved_by: ctx.checkerId,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    if (c.kind === 'BANK_UNMATCHED_LINE') {
      await this.statements.matchToCorrection(trx, c.ref_key, { id: row.id, journalId: journal.journalId }, ctx.checkerId);
    }
    await this.resolveByPerson(trx, c, 'CORRECTED', ctx.checkerId, 'correcting_journal', row.id);
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: ctx.checkerId,
        action: 'reconciliation.case.corrected',
        entityType: 'reconciliation_case',
        entityId: c.id,
        after: {
          template: decided.template,
          bankKind: decided.bankKind,
          bankNetIrr: decided.bankNetIrr.toString(),
          correctionId: row.id,
          journalId: journal.journalId,
          makerId: ctx.makerId,
          approvalId: ctx.requestId,
        },
      },
      trx,
    );
    await this.outbox.enqueue(
      {
        type: 'reconciliation.case.corrected',
        aggregateType: 'reconciliation_case',
        aggregateId: c.id,
        payload: { caseId: c.id, businessDate: c.business_date, correctionId: row.id, journalId: journal.journalId },
      },
      trx,
    );
    return `case ${c.id} corrected (journal ${journal.journalId})`;
  }

  private async decideCorrection(
    trx: Db,
    c: CaseRow,
    counter: CorrectingJournalPayload['counterAccount'],
  ): Promise<{ template: CorrectionTemplate; bankNetIrr: bigint; bankKind: BankLedgerKind } | { refused: string }> {
    const decided = correctionTemplate({ kind: c.kind, state: c.state, amount: c.amount }, counter);
    if ('refused' in decided) return decided;
    const lineKind = c.kind === 'BANK_UNMATCHED_LINE' ? await this.statements.unmatchedLineKind(trx, c.ref_key) : null;
    const bankKind = correctionBankKind(c.kind, c.ref_key, lineKind);
    if (bankKind === null) return { refused: 'The statement line is already matched; the next run resolves the case' };
    return { ...decided, bankKind };
  }

  // -------------------------------------------------------------------------
  // Segregation settled by a covering transfer (P5-24)
  // -------------------------------------------------------------------------

  async settleByTransfer(trx: Db, staff: StaffActor, caseId: string, body: CaseTransfer, meta: RequestMeta): Promise<HandlerResult> {
    const c = await this.runs.caseById(trx, caseId, true);
    if (!c) return refusal(404, ErrorCode.NOT_FOUND, 'Reconciliation case not found');
    const day = await this.runs.day(trx, c.business_date, false);
    const t = await trx
      .selectFrom('treasury_transfers')
      .select(['id', 'direction', 'amount_irr', 'state', 'executed_at'])
      .where('id', '=', body.transferId)
      .executeTakeFirst();
    if (!day || !t) return refusal(404, ErrorCode.NOT_FOUND, 'Treasury transfer not found');
    const maxExcess = tomanToRial(await this.settings.getBigInt('treasury.segregation_max_excess_toman', trx));
    const refused = transferCovers(
      { kind: c.kind, state: c.state, amount: c.amount },
      { direction: t.direction, amountIrr: t.amount_irr, executed: t.state === 'EXECUTED', afterCutoff: t.executed_at !== null && t.executed_at >= day.cutoff_to },
      maxExcess,
    );
    if (refused) return refusal(409, ErrorCode.CASE_NOT_RESOLVABLE, refused.refused);
    await this.resolveByPerson(trx, c, 'CORRECTED', staff.id, 'treasury_transfer', t.id);
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: 'reconciliation.case.settled_by_transfer',
        entityType: 'reconciliation_case',
        entityId: c.id,
        after: { transferId: t.id, direction: t.direction, amountIrr: t.amount_irr.toString(), gapIrr: c.amount.toString() },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return okResult(200, (await this.runs.detail(c.business_date, trx)) as unknown as JsonValue);
  }

  // -------------------------------------------------------------------------
  // Carry-forward of timing items (P5-22): maker-checker
  // -------------------------------------------------------------------------

  async requestCarryForward(trx: Db, staff: StaffActor, caseId: string, body: CaseCarryForward, meta: RequestMeta): Promise<HandlerResult> {
    const c = await this.runs.caseById(trx, caseId, false);
    if (!c) return refusal(404, ErrorCode.NOT_FOUND, 'Reconciliation case not found');
    const refused = carryForwardCheck({ kind: c.kind, state: c.state, businessDate: c.business_date, refKey: c.ref_key }, body.expectedBy, await this.maxCarryDays(trx));
    if (refused) return refusal(409, ErrorCode.CASE_NOT_RESOLVABLE, refused.refused);
    const payload: CarryForwardPayload = { caseId: c.id, expectedBy: body.expectedBy, note: body.note };
    return this.submit(trx, staff, 'CARRY_FORWARD_CASE', payload as unknown as JsonValue, meta);
  }

  async applyCarryForward(trx: Db, ctx: ApprovalExecutionContext, p: CarryForwardPayload): Promise<string> {
    const c = await this.runs.caseById(trx, p.caseId, true);
    if (!c) throw new ApiException(404, ErrorCode.NOT_FOUND, 'Reconciliation case not found');
    const refused = carryForwardCheck({ kind: c.kind, state: c.state, businessDate: c.business_date, refKey: c.ref_key }, p.expectedBy, await this.maxCarryDays(trx));
    if (refused) throw notResolvable(refused.refused);
    await sql`
      UPDATE reconciliation_cases
         SET state = 'CARRIED_FORWARD', carried_until = ${p.expectedBy}::date, note = ${p.note},
             carry_approval_request_id = ${ctx.requestId}, version = version + 1, updated_at = now()
       WHERE id = ${c.id} AND version = ${c.version}`.execute(trx);
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: ctx.checkerId,
        action: 'reconciliation.case.carried_forward',
        entityType: 'reconciliation_case',
        entityId: c.id,
        before: { state: c.state, carriedUntil: c.carried_until },
        after: { state: 'CARRIED_FORWARD', carriedUntil: p.expectedBy, makerId: ctx.makerId, approvalId: ctx.requestId },
      },
      trx,
    );
    return `case ${c.id} carried forward to ${p.expectedBy}`;
  }

  private async maxCarryDays(trx: Db): Promise<number> {
    return this.settings.getInt('reconciliation.carry_forward_max_days', trx);
  }

  // -------------------------------------------------------------------------
  // Closing a day (P5-7, P5-23): maker-checker, re-checked at approval
  // -------------------------------------------------------------------------

  async requestClose(trx: Db, staff: StaffActor, date: string, meta: RequestMeta): Promise<HandlerResult> {
    const day = await this.runs.day(trx, date, true);
    if (!day) return refusal(404, ErrorCode.NOT_FOUND, 'Business day not found');
    if (day.state === 'CLOSED') return refusal(409, ErrorCode.ILLEGAL_STATE, `Business day ${date} is closed`);
    if (day.state === 'OPEN') return refusal(409, ErrorCode.RECONCILIATION_BLOCKED, `Business day ${date} is not reconciled`);
    if (day.state === 'CLOSE_REQUESTED' && day.close_approval_request_id !== null) {
      const pending = await this.approvals.get(day.close_approval_request_id, trx);
      if (pending?.state === 'PENDING') return refusal(409, ErrorCode.ILLEGAL_STATE, 'Closing this day is already awaiting approval');
    }
    const refused = await this.closeRefusal(trx, day);
    if (refused) return refusal(409, refused.code, refused.message);

    const r = await this.approvals.submit(trx, staff, { type: 'CLOSE_BUSINESS_DAY', payload: { businessDate: date } satisfies CloseBusinessDayPayload }, meta);
    if (!r.ok) return { status: r.status, body: errorBody(r.code, r.message) };
    await sql`
      UPDATE business_days
         SET state = 'CLOSE_REQUESTED', close_approval_request_id = ${r.value.id}, version = version + 1, updated_at = now()
       WHERE business_date = ${date}::date AND version = ${day.version}`.execute(trx);
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: 'business_day.close_requested',
        entityType: 'business_day',
        entityId: date,
        before: { state: day.state },
        after: { state: 'CLOSE_REQUESTED', approvalId: r.value.id },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    // only now: closing checks that the day names this very request
    const settled = await this.approvals.settle(trx, staff, r.value, meta);
    if (!settled.ok) return { status: settled.status, body: errorBody(settled.code, settled.message) };
    return okResult(202, { approval: { id: r.value.id, type: 'CLOSE_BUSINESS_DAY', state: settled.value.state } });
  }

  async applyClose(trx: Db, ctx: ApprovalExecutionContext, p: CloseBusinessDayPayload): Promise<string> {
    const day = await this.runs.day(trx, p.businessDate, true);
    if (!day) throw new ApiException(404, ErrorCode.NOT_FOUND, 'Business day not found');
    if (day.state !== 'CLOSE_REQUESTED' || day.close_approval_request_id !== ctx.requestId) {
      throw new ApiException(409, ErrorCode.ILLEGAL_STATE, `Business day ${p.businessDate} is ${day.state} and no longer awaits this approval; reject it`);
    }
    const refused = await this.closeRefusal(trx, day);
    if (refused) throw new ApiException(409, refused.code, refused.message);
    await sql`
      UPDATE business_days
         SET state = 'CLOSED', closed_by = ${ctx.checkerId}, closed_at = now(), version = version + 1, updated_at = now()
       WHERE business_date = ${p.businessDate}::date AND version = ${day.version}`.execute(trx);
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: ctx.checkerId,
        action: 'business_day.closed',
        entityType: 'business_day',
        entityId: p.businessDate,
        before: { state: day.state },
        after: { state: 'CLOSED', makerId: ctx.makerId, approvalId: ctx.requestId },
      },
      trx,
    );
    await this.outbox.enqueue(
      { type: 'business_day.closed', aggregateType: 'business_day', aggregateId: p.businessDate, payload: { businessDate: p.businessDate, closedBy: ctx.checkerId } },
      trx,
    );
    return `business day ${p.businessDate} closed`;
  }

  /** Earlier days closed (P5-23) and nothing blocking (P5-6, P5-22); null when the day may close. */
  private async closeRefusal(trx: Db, day: DayRow): Promise<{ code: ErrorCode; message: string } | null> {
    const { rows } = await sql<{ d: string }>`
      SELECT business_date::text AS d FROM business_days
       WHERE business_date < ${day.business_date}::date AND state <> 'CLOSED'
       ORDER BY business_date LIMIT 1`.execute(trx);
    if (rows[0]) return { code: ErrorCode.EARLIER_DAY_OPEN, message: `Business day ${rows[0].d} must be closed first` };
    const blockers = await this.runs.dayBlockers(trx, day.business_date, day.cutoff_to);
    const total = blockingTotal(blockers);
    if (total > 0) {
      return {
        code: ErrorCode.RECONCILIATION_BLOCKED,
        message: `${total} item(s) still block business day ${day.business_date}: ${blockers.openCases} open case(s), ${blockers.overdueCarried} overdue carried case(s), ${blockers.ledgerFindings} ledger finding(s), ${blockers.inventoryItems} inventory item(s)`,
      };
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private async resolveByPerson(trx: Db, c: CaseRow, resolution: 'MATCHED' | 'CORRECTED', staffId: string, refType: CaseResolvedRefType, refId: string): Promise<void> {
    const updated = await sql`
      UPDATE reconciliation_cases
         SET state = 'RESOLVED', resolution = ${resolution}, resolved_by = ${staffId}, resolved_at = now(),
             resolved_ref_type = ${refType}, resolved_ref_id = ${refId}, carried_until = NULL,
             version = version + 1, updated_at = now()
       WHERE id = ${c.id} AND version = ${c.version} AND state IN ('OPEN', 'CARRIED_FORWARD')`.execute(trx);
    if (updated.numAffectedRows !== 1n) throw notResolvable('The case changed in the meantime');
  }

  private async submit(trx: Db, staff: StaffActor, type: 'CORRECTING_JOURNAL' | 'CARRY_FORWARD_CASE', payload: JsonValue, meta: RequestMeta): Promise<HandlerResult> {
    const r = await this.approvals.request(trx, staff, { type, payload }, meta);
    if (!r.ok) return { status: r.status, body: errorBody(r.code, r.message) };
    return okResult(202, { approval: { id: r.value.id, type, state: r.value.state } });
  }
}
