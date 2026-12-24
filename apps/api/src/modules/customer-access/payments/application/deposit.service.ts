import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type DepositSubmit } from '@sharghi/contracts';
import { tomanToRial } from '@sharghi/money';
import { sql, type ExpressionBuilder, type Selectable, type UpdateObject } from 'kysely';
import { uuidv7 } from 'uuidv7';
import type { RequestMeta } from '../../../../common/http.js';
import { withTransaction, type Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { Database, DepositRejectReason, DepositState, DepositsTable, JsonValue } from '../../../../db/types.js';
import { LedgerService } from '../../../money-core/ledger/application/ledger.service.js';
import {
  CARD_IBAN_INQUIRY_PORT,
  OBJECT_STORAGE_PORT,
  type CardIbanInquiryPort,
  type InquiryOutcome,
  type ObjectStoragePort,
} from '../../../platform/adapters/ports.js';
import { twoPersonRequired } from '../../../platform/approvals/application/two-person.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { PiiCipher } from '../../common/pii-cipher.js';
import { concurrentModification, iso, mapDomainErrors, okResult, refusal, tomanString } from '../../common/results.js';
import type { CheckedUpload } from '../../common/uploads.js';
import {
  combineCardOwnership,
  customerCanCorrect,
  depositChecksPassed,
  depositMachine,
  requiresSecondApproval,
  type DepositEvent,
} from '../domain/deposit.state-machine.js';

type DepositRow = Selectable<DepositsTable>;
type DepositPatch = UpdateObject<Database, 'deposits'>;

export interface StaffActor {
  id: string;
  permissions: ReadonlySet<string>;
}

const REVIEWABLE: readonly DepositState[] = ['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT'];

/**
 * A deposit can only be confirmed by money arriving on a customer-funds account. Since P5-20 a
 * tracking number is unique per real account, so the same number may also appear as a debit, or on
 * the operating account (a transfer between two company accounts at one bank).
 */
const depositLine = (eb: ExpressionBuilder<Database, 'bank_statement_rows'>) =>
  eb.and([
    eb('bank_statement_rows.direction', '=', 'CREDIT'),
    eb('bank_statement_rows.company_iban', 'in', eb.selectFrom('company_receiving_accounts').select('iban')),
  ]);

export function depositView(d: DepositRow, sourceCardMasked: string | null): JsonValue {
  return {
    id: d.id,
    amountIrr: d.amount_irr.toString(),
    amountToman: tomanString(d.amount_irr),
    state: d.state,
    trackingNumber: d.tracking_number,
    bankCode: d.bank_code,
    paidAt: d.paid_at.toISOString(),
    sourceCardMasked,
    cardCheck: d.card_check,
    // how staff checked it is not the customer's business; the staff view names it
    statementCheck: d.statement_check === 'WAIVED' ? 'MATCHED' : d.statement_check,
    rejectReason: d.reject_reason,
    refundToMasked: d.refund_to_masked,
    createdAt: d.created_at.toISOString(),
    decidedAt: iso(d.decided_at),
  };
}

/**
 * Deposits by receipt (brief §10). The customer's figures are a claim: the journal amount is the
 * matched bank-statement amount, and approval is impossible until every check is green. A second
 * approver may waive the bank record by name (P6-66); then the receipt's own amount is credited.
 */
@Injectable()
export class DepositService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(PiiCipher) private readonly pii: PiiCipher,
    @Inject(CARD_IBAN_INQUIRY_PORT) private readonly inquiry: CardIbanInquiryPort,
    @Inject(OBJECT_STORAGE_PORT) private readonly storage: ObjectStoragePort,
  ) {}

  async depositInfo(): Promise<JsonValue> {
    const [minToman, accounts] = await Promise.all([
      this.settings.getBigInt('payments.deposit_min_toman'),
      this.db
        .selectFrom('company_receiving_accounts')
        .select(['id', 'bank_code', 'bank_name_fa', 'card_number', 'iban', 'holder_name'])
        .where('active', '=', true)
        .orderBy('created_at')
        .execute(),
    ]);
    return {
      minToman: minToman.toString(),
      accounts: accounts.map((a) => ({
        id: a.id,
        bankCode: a.bank_code,
        bankNameFa: a.bank_name_fa,
        cardNumber: a.card_number,
        iban: a.iban,
        holderName: a.holder_name,
      })),
    };
  }

  /** Receipt image goes to object storage BEFORE the transaction (content-addressed key). */
  async storeReceipt(customerId: string, upload: CheckedUpload): Promise<string> {
    const key = `receipts/${customerId}/${upload.sha256}`;
    await this.storage.putObject(key, upload.bytes, upload.contentType);
    return key;
  }

  async submit(
    trx: Db,
    customer: { id: string; status: string },
    body: DepositSubmit,
    receiptKey: string | null,
    meta: RequestMeta,
  ): Promise<HandlerResult> {
    if (customer.status !== 'ACTIVE') {
      return refusal(403, ErrorCode.CUSTOMER_RESTRICTED, 'Account is restricted');
    }
    const amountToman = BigInt(body.amountToman);
    const minToman = await this.settings.getBigInt('payments.deposit_min_toman', trx);
    if (amountToman < minToman) {
      return refusal(422, ErrorCode.AMOUNT_BELOW_MINIMUM, `Minimum deposit is ${minToman} Toman`);
    }
    const card = await trx
      .selectFrom('bank_instruments')
      .select(['id', 'masked'])
      .where('id', '=', body.sourceCardId)
      .where('customer_id', '=', customer.id)
      .where('kind', '=', 'CARD')
      .where('status', '=', 'VERIFIED')
      .executeTakeFirst();
    if (!card) {
      return refusal(422, ErrorCode.BANK_INSTRUMENT_NOT_VERIFIED, 'Source card must be one of your verified cards');
    }
    const account = await trx
      .selectFrom('company_receiving_accounts')
      .select(['id', 'bank_code'])
      .where('id', '=', body.receivingAccountId)
      .where('active', '=', true)
      .executeTakeFirst();
    if (!account) {
      return refusal(422, ErrorCode.VALIDATION, 'Unknown receiving account');
    }
    const inserted = await trx
      .insertInto('deposits')
      .values({
        customer_id: customer.id,
        amount_irr: tomanToRial(amountToman),
        source_instrument_id: card.id,
        receiving_account_id: account.id,
        bank_code: account.bank_code,
        tracking_number: body.trackingNumber,
        paid_at: body.paidAt,
        receipt_object_key: receiptKey,
      })
      // unique among deposits that count: a correctable rejection frees the number (035, P6-56)
      .onConflict((oc) => oc.columns(['bank_code', 'tracking_number']).where(sql<boolean>`state <> 'REJECTED' OR reject_reason IN ('CARD_OWNER_MISMATCH', 'DUPLICATE_TRACKING')`).doNothing())
      .returningAll()
      .executeTakeFirst();
    if (!inserted) {
      await this.audit.append(
        { actorType: 'customer', actorId: customer.id, action: 'deposit.duplicate_tracking_refused', entityType: 'deposit_tracking', entityId: `${account.bank_code}:${body.trackingNumber}`, ip: meta.ip, userAgent: meta.userAgent },
        trx,
      );
      return refusal(409, ErrorCode.DUPLICATE_TRACKING_NUMBER, 'This tracking number was already submitted');
    }
    await this.audit.append(
      { actorType: 'customer', actorId: customer.id, action: 'deposit.submitted', entityType: 'deposit', entityId: inserted.id, after: { state: inserted.state, amountIrr: inserted.amount_irr.toString() }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    await this.outbox.enqueue(
      { type: 'deposit.submitted', aggregateType: 'deposit', aggregateId: inserted.id, payload: { customerId: customer.id, depositId: inserted.id, amountIrr: inserted.amount_irr.toString() } },
      trx,
    );
    // Checks call the inquiry adapter, so they run after the commit, never inside it.
    return okResult(201, { deposit: depositView(inserted, card.masked) }, async () => {
      await this.runChecks(inserted.id);
    });
  }

  /**
   * Automatic checks: card ownership (adapter, outside the transaction) and statement matching
   * (inside it). Idempotent; safe to re-run from staff "recheck" or after a statement import.
   */
  async runChecks(depositId: string): Promise<void> {
    const snapshot = await this.db
      .selectFrom('deposits as d')
      .innerJoin('bank_instruments as b', 'b.id', 'd.source_instrument_id')
      .leftJoin('customer_profiles as p', 'p.customer_id', 'd.customer_id')
      .select(['d.id', 'd.state', 'd.bank_code', 'd.tracking_number', 'd.statement_row_id', 'b.number_enc', 'b.number_index', 'p.national_id_enc'])
      .where('d.id', '=', depositId)
      .executeTakeFirst();
    if (!snapshot || !REVIEWABLE.includes(snapshot.state)) {
      return;
    }
    const statementRow = await this.db
      .selectFrom('bank_statement_rows')
      .select(['id', 'counterparty_enc', 'counterparty_index', 'counterparty_masked'])
      // a line linked by hand may carry another number than the receipt
      .where((eb) =>
        snapshot.statement_row_id !== null
          ? eb('id', '=', snapshot.statement_row_id)
          : eb.and([eb('bank_code', '=', snapshot.bank_code), eb('tracking_number', '=', snapshot.tracking_number)]),
      )
      .where(depositLine)
      .executeTakeFirst();

    let source: InquiryOutcome = 'unknown';
    let counterparty: InquiryOutcome | null = null;
    if (snapshot.national_id_enc !== null) {
      const nationalId = this.pii.decrypt(snapshot.national_id_enc);
      source = await this.safeInquire('CARD', this.pii.decrypt(snapshot.number_enc), nationalId);
      if (statementRow && statementRow.counterparty_enc !== null && statementRow.counterparty_index !== snapshot.number_index) {
        const ref = this.pii.decrypt(statementRow.counterparty_enc);
        counterparty = await this.safeInquire(ref.startsWith('IR') ? 'IBAN' : 'CARD', ref, nationalId);
      }
    }
    const ownership = combineCardOwnership(source, counterparty);
    const refundTo =
      counterparty === 'mismatch' && statementRow ? statementRow.counterparty_masked : null;

    await withTransaction(this.db, (trx) => this.applyChecks(trx, depositId, ownership, source, refundTo));
  }

  private async safeInquire(kind: 'CARD' | 'IBAN', number: string, nationalId: string): Promise<InquiryOutcome> {
    try {
      return (await this.inquiry.inquire({ kind, number, nationalId })).result;
    } catch {
      return 'unknown';
    }
  }

  private async applyChecks(
    trx: Db,
    depositId: string,
    ownership: InquiryOutcome,
    source: InquiryOutcome,
    refundToMasked: string | null,
  ): Promise<void> {
    let d = await this.lock(trx, depositId);
    if (!d || !REVIEWABLE.includes(d.state)) {
      return;
    }
    if (d.state === 'SUBMITTED') {
      d = await this.transition(trx, d, 'startReview', {}, { type: 'system' });
    }
    if (ownership === 'mismatch') {
      const card = await trx.selectFrom('bank_instruments').select('masked').where('id', '=', d.source_instrument_id).executeTakeFirstOrThrow();
      d = await this.transition(
        trx,
        d,
        'reject',
        {
          card_check: 'FAIL',
          reject_reason: 'CARD_OWNER_MISMATCH',
          refund_to_masked: refundToMasked ?? (source === 'mismatch' ? card.masked : null),
          decided_at: sql<Date>`now()`,
        },
        { type: 'system' },
      );
      await this.outbox.enqueue(
        { type: 'deposit.rejected', aggregateType: 'deposit', aggregateId: d.id, payload: { customerId: d.customer_id, depositId: d.id, reason: 'CARD_OWNER_MISMATCH' } },
        trx,
      );
      return;
    }
    if (ownership === 'unknown') {
      await this.patch(trx, d, { card_check: 'UNKNOWN' });
      return;
    }
    if (d.state === 'UNDER_REVIEW') {
      d = await this.transition(trx, d, 'cardVerified', { card_check: 'PASS' }, { type: 'system' });
    } else if (d.card_check !== 'PASS') {
      d = await this.patch(trx, d, { card_check: 'PASS' });
    }
    if (d.statement_check === 'MATCHED') {
      return;
    }
    const row = await trx
      .selectFrom('bank_statement_rows')
      .select(['id', 'amount_irr', 'matched_deposit_id', 'source', 'imported_by', 'confirmed_at'])
      .where('bank_code', '=', d.bank_code)
      .where('tracking_number', '=', d.tracking_number)
      .where(depositLine)
      .forUpdate()
      .executeTakeFirst();
    if (!row || row.matched_deposit_id !== null) {
      return;
    }
    if (row.amount_irr !== d.amount_irr) {
      await this.patch(trx, d, { statement_check: 'AMOUNT_MISMATCH' });
      return;
    }
    // a line someone typed by hand keeps its author, so every reviewer sees whose word it is
    await this.linkLine(trx, d, row.id, row.source === 'MANUAL' && row.confirmed_at === null ? row.imported_by : null);
    await this.audit.append(
      { actorType: 'system', action: 'deposit.statement_matched', entityType: 'deposit', entityId: d.id, after: { statementRowId: row.id } },
      trx,
    );
  }

  /** Ties a bank line to a deposit (the caller checked the amount); `byHand` is whoever vouched for it. */
  async linkLine(trx: Db, d: DepositRow, rowId: string, byHand: string | null): Promise<DepositRow> {
    await trx.updateTable('bank_statement_rows').set({ matched_deposit_id: d.id }).where('id', '=', rowId).execute();
    return this.patch(trx, d, { statement_check: 'MATCHED', statement_row_id: rowId, bank_line_by: byHand });
  }

  // -------------------------------------------------------------------------
  // Staff decisions
  // -------------------------------------------------------------------------
  async staffApprove(trx: Db, staff: StaffActor, depositId: string, withoutBankRecord: boolean, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      let d = await this.lock(trx, depositId);
      if (!d) {
        return refusal(404, ErrorCode.NOT_FOUND, 'Deposit not found');
      }
      if (d.state !== 'AWAITING_STATEMENT' && d.state !== 'FIRST_APPROVED') {
        return refusal(409, ErrorCode.ILLEGAL_STATE, `Deposit is ${d.state}`);
      }
      const seniorApprover = staff.permissions.has('second_approval_money_price');
      if (withoutBankRecord && d.statement_check !== 'MATCHED') {
        if (!seniorApprover) return refusal(403, ErrorCode.FORBIDDEN, 'Second approval permission required');
        if (d.card_check !== 'PASS') return refusal(422, ErrorCode.CHECKS_NOT_PASSED, 'The paying card is not verified');
        if (d.statement_check === 'AMOUNT_MISMATCH' || (await this.bankContradicts(trx, d))) {
          return refusal(422, ErrorCode.BANK_LINE_MISMATCH, 'The bank shows this tracking number with another amount, or for another movement');
        }
        if (d.statement_check === 'PENDING') {
          d = await this.patch(trx, d, { statement_check: 'WAIVED', bank_waived_by: staff.id });
          await this.audit.append(
            { actorType: 'staff', actorId: staff.id, action: 'deposit.bank_waived', entityType: 'deposit', entityId: d.id, after: { amountIrr: d.amount_irr.toString() }, ip: meta.ip, userAgent: meta.userAgent },
            trx,
          );
        }
      } else if (d.statement_check === 'WAIVED') {
        // the second approver must say it too, not just press the ordinary button
        return refusal(422, ErrorCode.CHECKS_NOT_PASSED, 'This receipt has no bank record: approve it as such or reject it');
      }
      if (!depositChecksPassed({ cardCheck: d.card_check, statementCheck: d.statement_check, statementRowId: d.statement_row_id })) {
        return refusal(422, ErrorCode.CHECKS_NOT_PASSED, 'Every check must pass, including a matched statement row');
      }
      const secondPerson = await twoPersonRequired(trx);
      const aboveCap = requiresSecondApproval(d.amount_irr, await this.settings.getBigInt('payments.single_approver_cap_toman', trx));
      // with the two-person rule off, one approver who holds the second-approval permission is enough (P1-15)
      const single = !aboveCap || (seniorApprover && !secondPerson);
      // Whoever checked the payment in mobile banking, or uploaded a bank file, may approve it up to the
      // single-approver cap; above it they are one of two different approvers (P6-55, P6-57: the owner's choice).
      if (d.bank_line_by !== null && !seniorApprover) {
        return refusal(403, ErrorCode.FORBIDDEN, 'Second approval permission required');
      }
      const actor = { type: 'staff' as const, id: staff.id };
      if (d.state === 'AWAITING_STATEMENT') {
        if (!single) {
          const first = await this.transition(trx, d, 'firstApprove', { first_approved_by: staff.id }, actor, meta);
          return okResult(200, { deposit: depositView(first, null), secondApprovalRequired: true });
        }
        return this.credit(trx, d, 'approve', staff, meta);
      }
      if (d.first_approved_by === staff.id && secondPerson) {
        await this.audit.append(
          { actorType: 'staff', actorId: staff.id, action: 'deposit.self_second_approval_denied', entityType: 'deposit', entityId: d.id, ip: meta.ip, userAgent: meta.userAgent },
          trx,
        );
        return refusal(403, ErrorCode.MAKER_CHECKER_VIOLATION, 'The second approver must be a different person');
      }
      if (!seniorApprover) {
        return refusal(403, ErrorCode.FORBIDDEN, 'Second approval permission required');
      }
      return this.credit(trx, d, 'secondApprove', staff, meta);
    });
  }

  /** The bank does show the receipt's number on this account, but not as this payment. */
  private async bankContradicts(trx: Db, d: DepositRow): Promise<boolean> {
    const line = await trx
      .selectFrom('bank_statement_rows as r')
      .innerJoin('company_receiving_accounts as a', 'a.iban', 'r.company_iban')
      .select(['r.amount_irr', 'r.direction', 'r.matched_deposit_id', 'r.matched_kind'])
      .where('a.id', '=', d.receiving_account_id)
      .where('r.tracking_number', '=', d.tracking_number)
      .executeTakeFirst();
    return line !== undefined && (line.direction !== 'CREDIT' || line.amount_irr !== d.amount_irr || line.matched_deposit_id !== null || line.matched_kind !== null);
  }

  /** Post the deposit journal and close the deposit in the same transaction. */
  private async credit(trx: Db, d: DepositRow, event: 'approve' | 'secondApprove', staff: StaffActor, meta: RequestMeta): Promise<HandlerResult> {
    if (d.statement_check !== 'WAIVED') {
      const statement = await trx
        .selectFrom('bank_statement_rows')
        .select(['amount_irr', 'matched_deposit_id'])
        .where('id', '=', d.statement_row_id!)
        .executeTakeFirstOrThrow();
      if (statement.matched_deposit_id !== d.id || statement.amount_irr !== d.amount_irr) {
        return refusal(422, ErrorCode.CHECKS_NOT_PASSED, 'Statement row no longer matches the deposit');
      }
    }
    // equal to the bank line's amount when there is one
    const amount = d.amount_irr;
    const [bankId, availableId] = await Promise.all([
      this.ledger.getCompanyAccountId('customer_funds_bank', 'IRR', trx),
      this.ledger.getCustomerAccountId(d.customer_id, 'available', 'IRR', trx),
    ]);
    const journal = await this.ledger.postJournal(
      {
        idempotencyKey: uuidv7(),
        type: 'DEPOSIT',
        causation: { type: 'deposit', id: d.id },
        actor: { type: 'staff', id: staff.id },
        lines: [
          { accountId: bankId, unit: 'IRR', side: 'debit', amount },
          { accountId: availableId, unit: 'IRR', side: 'credit', amount },
        ],
      },
      trx,
    );
    const approved = await this.transition(
      trx,
      d,
      event,
      { approved_by: staff.id, journal_id: journal.journalId, decided_at: sql<Date>`now()` },
      { type: 'staff', id: staff.id },
      meta,
    );
    await this.outbox.enqueue(
      { type: 'deposit.approved', aggregateType: 'deposit', aggregateId: d.id, payload: { customerId: d.customer_id, depositId: d.id, amountIrr: amount.toString(), journalId: journal.journalId } },
      trx,
    );
    return okResult(200, { deposit: depositView(approved, null), journalId: journal.journalId });
  }

  async staffReject(
    trx: Db,
    staff: StaffActor,
    depositId: string,
    reason: DepositRejectReason,
    note: string | undefined,
    meta: RequestMeta,
  ): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const d = await this.lock(trx, depositId);
      if (!d) {
        return refusal(404, ErrorCode.NOT_FOUND, 'Deposit not found');
      }
      if (!depositMachine.can(d.state, 'reject')) {
        return refusal(409, ErrorCode.ILLEGAL_STATE, `Deposit is ${d.state}`);
      }
      const release = d.statement_row_id !== null && customerCanCorrect(reason);
      const rejected = await this.transition(
        trx,
        d,
        'reject',
        { reject_reason: reason, reject_note: note ?? null, decided_at: sql<Date>`now()`, ...(release ? { statement_row_id: null } : {}) },
        { type: 'staff', id: staff.id },
        meta,
      );
      if (release) {
        // the money is still at the bank: the line waits for the corrected receipt
        await trx.updateTable('bank_statement_rows').set({ matched_deposit_id: null }).where('id', '=', d.statement_row_id).execute();
      }
      await this.outbox.enqueue(
        { type: 'deposit.rejected', aggregateType: 'deposit', aggregateId: d.id, payload: { customerId: d.customer_id, depositId: d.id, reason } },
        trx,
      );
      return okResult(200, { deposit: depositView(rejected, null) });
    });
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------
  async listForCustomer(customerId: string): Promise<JsonValue[]> {
    const rows = await this.db
      .selectFrom('deposits as d')
      .innerJoin('bank_instruments as b', 'b.id', 'd.source_instrument_id')
      .selectAll('d')
      .select('b.masked')
      .where('d.customer_id', '=', customerId)
      .orderBy('d.created_at', 'desc')
      .limit(100)
      .execute();
    return rows.map((r) => depositView(r, r.masked));
  }

  async getForCustomer(customerId: string, depositId: string): Promise<JsonValue | null> {
    const r = await this.db
      .selectFrom('deposits as d')
      .innerJoin('bank_instruments as b', 'b.id', 'd.source_instrument_id')
      .selectAll('d')
      .select('b.masked')
      .where('d.customer_id', '=', customerId)
      .where('d.id', '=', depositId)
      .executeTakeFirst();
    return r ? depositView(r, r.masked) : null;
  }

  async staffList(
    filter: { state?: DepositState | undefined; customerId?: string | undefined; id?: string | undefined },
    trx?: Db,
  ): Promise<JsonValue[]> {
    let q = (trx ?? this.db)
      .selectFrom('deposits as d')
      .innerJoin('bank_instruments as b', 'b.id', 'd.source_instrument_id')
      .selectAll('d')
      .select('b.masked')
      .orderBy('d.created_at', 'asc')
      .limit(200);
    if (filter.state) q = q.where('d.state', '=', filter.state);
    if (filter.customerId) q = q.where('d.customer_id', '=', filter.customerId);
    if (filter.id) q = q.where('d.id', '=', filter.id);
    const rows = await q.execute();
    return rows.map((r) => ({
      ...(depositView(r, r.masked) as Record<string, JsonValue>),
      customerId: r.customer_id,
      firstApprovedBy: r.first_approved_by,
      approvedBy: r.approved_by,
      rejectNote: r.reject_note,
    }));
  }

  // -------------------------------------------------------------------------
  // Guarded transitions (row lock + optimistic version) — every transition is audited
  // -------------------------------------------------------------------------
  async lock(trx: Db, id: string): Promise<DepositRow | undefined> {
    return trx.selectFrom('deposits').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
  }

  private async transition(
    trx: Db,
    d: DepositRow,
    event: DepositEvent,
    patch: DepositPatch,
    actor: { type: 'system' } | { type: 'staff'; id: string },
    meta?: RequestMeta,
  ): Promise<DepositRow> {
    const to = depositMachine.next(d.state, event);
    const updated = await trx
      .updateTable('deposits')
      .set({ ...patch, state: to, version: d.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', d.id)
      .where('state', '=', d.state)
      .where('version', '=', d.version)
      .returningAll()
      .executeTakeFirst();
    if (!updated) throw concurrentModification();
    await this.audit.append(
      {
        actorType: actor.type,
        actorId: actor.type === 'staff' ? actor.id : null,
        action: `deposit.${event}`,
        entityType: 'deposit',
        entityId: d.id,
        before: { state: d.state },
        after: { state: to, cardCheck: updated.card_check, statementCheck: updated.statement_check, rejectReason: updated.reject_reason },
        ip: meta?.ip ?? null,
        userAgent: meta?.userAgent ?? null,
      },
      trx,
    );
    return updated;
  }

  private async patch(trx: Db, d: DepositRow, patch: DepositPatch): Promise<DepositRow> {
    const updated = await trx
      .updateTable('deposits')
      .set({ ...patch, version: d.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', d.id)
      .where('version', '=', d.version)
      .returningAll()
      .executeTakeFirst();
    if (!updated) throw concurrentModification();
    return updated;
  }
}
