import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type BankStatementDetail,
  type BankStatementImport,
  type BankStatementView,
  type MatchCandidateView,
  type StatementLineView,
  type StatementUnmatchedReason,
  type UnmatchedBankJournalView,
} from '@sharghi/contracts';
import { sql, type Selectable } from 'kysely';
import { ApiException, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { BankLedgerKind, BankStatementRowsTable, BankStatementsTable, JsonValue, StatementMatchKind } from '../../../../db/types.js';
import { okResult, refusal } from '../../../customer-access/common/results.js';
import { StatementImportService } from '../../../customer-access/payments/application/statement-import.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { checkStatement } from '../domain/bank-statement.js';
import { matchStatementLine, statementDirectionOf, type MatchCandidate } from '../domain/statement-matching.js';

/** Movements a person may link to a line by hand (deposits are confirmed by their own line, Phase 2). */
/** A deposit only when it was approved without a bank record and no line carries it yet (P6-66). */
export type ManualMatchKind = Exclude<StatementMatchKind, 'correcting_journal'>;

export type ManualMatchOutcome =
  | { matched: true; journalId: string; ledgerKind: BankLedgerKind; direction: 'CREDIT' | 'DEBIT' }
  | { matched: false; reason: StatementUnmatchedReason | 'NOT_A_STATEMENT_LINE' };

type StatementRow = Selectable<BankStatementsTable>;
type LineRow = Selectable<BankStatementRowsTable>;

export interface ReconciliationActor {
  id: string;
}

/** Matching runs one at a time, so two lines can never race for the same side of a journal. */
const MATCH_LOCK = sql`SELECT pg_advisory_xact_lock(hashtext('bank_statement.match'))`;

/**
 * Bank statements v2 (P5-2, P5-20): a full statement of one company account per period, with debits,
 * matched line by line to the company movements that recorded the same real payment. Importing and
 * re-matching only read money tables and set the single-use link columns of statement lines; they
 * never post to the ledger.
 */
@Injectable()
export class BankStatementService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(StatementImportService) private readonly lines: StatementImportService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(companyIban: string | undefined): Promise<BankStatementView[]> {
    let q = this.db.selectFrom('bank_statements').selectAll().orderBy('period_to', 'desc').limit(100);
    if (companyIban) q = q.where('company_iban', '=', companyIban);
    const rows = await q.execute();
    const counts = await this.matchedCounts(this.db, rows.map((r) => r.id));
    return rows.map((r) => statementView(r, counts.get(r.id) ?? 0));
  }

  async detail(id: string, trx?: Db): Promise<BankStatementDetail | null> {
    const db = trx ?? this.db;
    const statement = await db.selectFrom('bank_statements').selectAll().where('id', '=', id).executeTakeFirst();
    if (!statement) return null;
    const rows = await db.selectFrom('bank_statement_rows').selectAll().where('statement_id', '=', id).orderBy('occurred_at').orderBy('id').execute();
    const lines: StatementLineView[] = [];
    for (const row of rows) {
      const reason = row.matched_journal_id === null ? await this.unmatchedReason(db, row, statement.ledger_kind) : null;
      lines.push(lineView(row, reason));
    }
    return {
      statement: statementView(statement, rows.filter((r) => r.matched_journal_id !== null).length),
      lines,
      unmatchedJournals: await this.unmatchedJournals(db, statement),
    };
  }

  /** Imports a full statement of one company account; the lines are matched in the same transaction. */
  async importStatement(trx: Db, staff: ReconciliationActor, body: BankStatementImport, meta: RequestMeta): Promise<HandlerResult> {
    const account = await this.companyAccount(trx, body.companyIban);
    if (!account) return refusal(400, ErrorCode.STATEMENT_INVALID, 'companyIban is not a company bank account');
    const parsed = this.lines.parse(body.csv);
    if (!parsed.ok) return parsed.result;
    const header = {
      companyIban: body.companyIban,
      periodFrom: new Date(body.periodFrom),
      periodTo: new Date(body.periodTo),
      openingBalanceIrr: BigInt(body.openingBalanceIrr),
      closingBalanceIrr: BigInt(body.closingBalanceIrr),
    };
    const check = checkStatement(header, parsed.lines);
    if (!check.ok) return refusal(400, ErrorCode.STATEMENT_INVALID, check.message);
    const { rows: future } = await sql<{ future: boolean }>`SELECT ${header.periodTo}::timestamptz > now() + interval '5 minutes' AS future`.execute(trx);
    if (future[0]?.future === true) return refusal(400, ErrorCode.STATEMENT_INVALID, 'The statement period ends in the future');

    // Same lock as the database's overlap trigger: the check below and the insert see one truth.
    await sql`SELECT pg_advisory_xact_lock(hashtext(${'bank_statements:' + body.companyIban}))`.execute(trx);
    // The statement's fingerprint covers its account, period and balances as well as its lines:
    // two empty statements of different days have the same CSV (the header alone) but are not the
    // same statement. A resent statement is caught both here and by the overlap check.
    const sha256 = createHash('sha256')
      .update([body.companyIban, header.periodFrom.toISOString(), header.periodTo.toISOString(), body.openingBalanceIrr, body.closingBalanceIrr, body.csv].join('\n'), 'utf8')
      .digest('hex');
    const clash = await trx
      .selectFrom('bank_statements')
      .select('id')
      .where('company_iban', '=', body.companyIban)
      .where((eb) =>
        eb.or([
          eb('file_sha256', '=', sha256),
          eb.and([eb('period_from', '<', header.periodTo), eb('period_to', '>', header.periodFrom)]),
        ]),
      )
      .executeTakeFirst();
    if (clash) return refusal(409, ErrorCode.STATEMENT_PERIOD_OVERLAP, 'This account already has a statement for part of this period');

    // A line already on file for this account must be the same movement, imported earlier by the
    // Phase 2 deposit import; anything else means the bank reused a number, and a human must look.
    const existing = parsed.lines.length === 0
      ? []
      : await trx
          .selectFrom('bank_statement_rows')
          .select(['tracking_number', 'statement_id', 'direction', 'amount_irr', 'occurred_at'])
          .where('company_iban', '=', body.companyIban)
          .where('tracking_number', 'in', parsed.lines.map((l) => l.trackingNumber))
          .execute();
    const byTracking = new Map(existing.map((e) => [e.tracking_number, e]));
    for (const [i, l] of parsed.lines.entries()) {
      const e = byTracking.get(l.trackingNumber);
      if (e && (e.statement_id !== null || e.direction !== l.direction || e.amount_irr !== l.amountIrr || e.occurred_at.getTime() !== l.occurredAt.getTime())) {
        return refusal(409, ErrorCode.STATEMENT_INVALID, `Statement line ${i + 2}: this account already has a different line with tracking number ${l.trackingNumber}`);
      }
    }

    const statement = await trx
      .insertInto('bank_statements')
      .values({
        company_iban: body.companyIban,
        bank_code: account.bankCode,
        ledger_kind: account.kind,
        period_from: header.periodFrom,
        period_to: header.periodTo,
        opening_balance_irr: header.openingBalanceIrr,
        closing_balance_irr: header.closingBalanceIrr,
        credit_total_irr: check.totals.creditTotalIrr,
        debit_total_irr: check.totals.debitTotalIrr,
        line_count: parsed.lines.length,
        file_sha256: sha256,
        imported_by: staff.id,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    const stored = await this.lines.storeStatementLines(trx, staff.id, statement.id, parsed.lines);
    if (!stored.ok) {
      // Only reachable by a concurrent Phase 2 import of the same line; roll everything back.
      throw new ApiException(409, ErrorCode.STATEMENT_INVALID, `Statement line ${stored.line}: ${stored.message}`);
    }
    const matched = await this.matchLines(trx, statement);
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: 'bank_statement.imported',
        entityType: 'bank_statement',
        entityId: statement.id,
        after: {
          companyIban: statement.company_iban,
          ledgerKind: statement.ledger_kind,
          periodFrom: statement.period_from.toISOString(),
          periodTo: statement.period_to.toISOString(),
          lines: parsed.lines.length,
          matched,
        },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    const detail = await this.detail(statement.id, trx);
    const ids = stored.candidateDepositIds;
    return okResult(201, { ...detail!, candidateDepositIds: ids } as unknown as JsonValue, () => this.lines.recheckDeposits(ids));
  }

  /** Re-runs matching for a statement's unmatched lines (movements recorded since, deposits approved since). */
  async rematch(trx: Db, staff: ReconciliationActor, id: string, meta: RequestMeta): Promise<HandlerResult> {
    const statement = await trx.selectFrom('bank_statements').selectAll().where('id', '=', id).executeTakeFirst();
    if (!statement) return refusal(404, ErrorCode.NOT_FOUND, 'Bank statement not found');
    const matched = await this.matchLines(trx, statement);
    await this.audit.append(
      { actorType: 'staff', actorId: staff.id, action: 'bank_statement.rematched', entityType: 'bank_statement', entityId: id, after: { matched }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return okResult(200, (await this.detail(id, trx)) as unknown as JsonValue);
  }

  /** Re-runs matching on every statement that still has unmatched lines (the nightly run starts here). */
  async rematchOpen(trx: Db): Promise<number> {
    const statements = await trx
      .selectFrom('bank_statements as s')
      .selectAll('s')
      .where((eb) =>
        eb.exists(eb.selectFrom('bank_statement_rows as r').select('r.id').whereRef('r.statement_id', '=', 's.id').where('r.matched_journal_id', 'is', null)),
      )
      .orderBy('s.period_from')
      .execute();
    let matched = 0;
    for (const s of statements) matched += await this.matchLines(trx, s);
    return matched;
  }

  /**
   * Manual match (ADR 0011, P5-20 b, c): links a statement line to the movement a person names, when
   * the bank did not report our tracking number. Every other matching rule still applies: the
   * movement is posted, on the line's account, in its direction, for exactly its amount, and the
   * journal's side is free. Records who matched it.
   */
  async matchManually(trx: Db, lineId: string, movement: { kind: ManualMatchKind; id: string }, staffId: string): Promise<ManualMatchOutcome> {
    await MATCH_LOCK.execute(trx);
    const row = await trx.selectFrom('bank_statement_rows').selectAll().where('id', '=', lineId).forUpdate().executeTakeFirst();
    if (!row || row.statement_id === null) return { matched: false, reason: 'NOT_A_STATEMENT_LINE' };
    if (row.matched_journal_id !== null) return { matched: false, reason: 'ALREADY_MATCHED' };
    const statement = await trx.selectFrom('bank_statements').select('ledger_kind').where('id', '=', row.statement_id).executeTakeFirstOrThrow();
    const found = await this.registered(trx, movement.kind, movement.id, statement.ledger_kind);
    if (!found) return { matched: false, reason: 'NO_MOVEMENT' };
    const candidate: MatchCandidate = {
      ...found,
      bankNetIrr: found.journalId === null ? null : await this.bankNet(trx, found.journalId, statement.ledger_kind),
      sideTaken: found.journalId === null ? false : await this.sideTaken(trx, found.journalId, row),
    };
    const outcome = matchStatementLine({ companyIban: row.company_iban, direction: row.direction, amountIrr: row.amount_irr }, [candidate]);
    if (!outcome.matched) return outcome;
    if (movement.kind === 'deposit' && !(await this.claimWaivedDeposit(trx, row, movement.id, staffId))) return { matched: false, reason: 'NOT_POSTED' };
    const updated = await trx
      .updateTable('bank_statement_rows')
      .set({ matched_kind: movement.kind, matched_id: movement.id, matched_journal_id: outcome.candidate.journalId, matched_at: sql<Date>`now()`, matched_by: staffId })
      .where('id', '=', row.id)
      .where('matched_journal_id', 'is', null)
      .executeTakeFirst();
    if (updated.numUpdatedRows !== 1n) return { matched: false, reason: 'ALREADY_MATCHED' };
    return { matched: true, journalId: outcome.candidate.journalId!, ledgerKind: statement.ledger_kind, direction: row.direction };
  }

  /**
   * Movements a person may match an unmatched line to (ADR 0011): posted, on the line's account (or
   * naming none), moving its ledger bank account by exactly the line's amount in its direction, with
   * that side of the journal still free, recorded within a month of the line. Nearest first.
   */
  async matchCandidates(db: Db, lineId: string): Promise<MatchCandidateView[] | null> {
    const line = await db
      .selectFrom('bank_statement_rows as r')
      .innerJoin('bank_statements as s', 's.id', 'r.statement_id')
      .select(['r.id', 'r.company_iban', 'r.direction', 'r.amount_irr', 'r.occurred_at', 'r.matched_journal_id', 's.ledger_kind'])
      .where('r.id', '=', lineId)
      .executeTakeFirst();
    if (!line) return null;
    if (line.matched_journal_id !== null) return [];
    const net = line.direction === 'CREDIT' ? line.amount_irr : -line.amount_irr;
    const { rows } = await sql<{ kind: ManualMatchKind; id: string; journal_id: string; type: string; created_at: Date }>`
      WITH m AS (
        SELECT 'withdrawal'::text AS kind, w.id, w.settle_journal_id AS journal_id, NULL::text AS iban
          FROM withdrawals w WHERE w.settle_journal_id IS NOT NULL
        UNION ALL
        SELECT 'deposit', d.id, d.journal_id, ra.iban
          FROM deposits d JOIN company_receiving_accounts ra ON ra.id = d.receiving_account_id
         WHERE d.state = 'APPROVED' AND d.statement_check = 'WAIVED' AND d.statement_row_id IS NULL
        UNION ALL
        SELECT 'treasury_transfer', t.id, t.journal_id,
               CASE WHEN ${line.ledger_kind} = 'customer_funds_bank' THEN cf.iban ELSE op.iban END
          FROM treasury_transfers t
          JOIN company_receiving_accounts cf ON cf.id = t.customer_funds_account_id
          JOIN company_operating_accounts op ON op.id = t.operating_account_id
         WHERE t.journal_id IS NOT NULL
        UNION ALL
        SELECT 'expense', e.id, e.journal_id, op.iban
          FROM expenses e JOIN company_operating_accounts op ON op.id = e.operating_account_id
        UNION ALL
        SELECT 'capital_movement', c.id, c.journal_id, op.iban
          FROM capital_movements c JOIN company_operating_accounts op ON op.id = c.operating_account_id
        UNION ALL
        SELECT 'hedge_cash_leg', l.id, l.journal_id, op.iban
          FROM hedge_cash_legs l LEFT JOIN company_operating_accounts op ON op.id = l.operating_account_id
         WHERE l.journal_id IS NOT NULL),
      moved AS (
        SELECT m.kind, m.id, m.journal_id, m.iban, j.type, j.created_at,
               SUM(CASE WHEN e.side = 'debit' THEN e.amount ELSE -e.amount END)::bigint AS net
          FROM m
          JOIN ledger_journals j ON j.id = m.journal_id
          JOIN ledger_entries e ON e.journal_id = j.id
          JOIN ledger_accounts a ON a.id = e.account_id
         WHERE a.owner_type = 'company' AND a.kind = ${line.ledger_kind} AND a.unit = 'IRR'
           AND j.created_at BETWEEN ${line.occurred_at}::timestamptz - interval '31 days' AND ${line.occurred_at}::timestamptz + interval '31 days'
         GROUP BY m.kind, m.id, m.journal_id, m.iban, j.type, j.created_at)
      SELECT kind, id, journal_id, type, created_at FROM moved
       WHERE net = ${net} AND (iban IS NULL OR iban = ${line.company_iban})
         AND NOT EXISTS (SELECT 1 FROM bank_statement_rows r WHERE r.matched_journal_id = moved.journal_id AND r.direction = ${line.direction})
       ORDER BY abs(extract(epoch FROM created_at - ${line.occurred_at}::timestamptz)), id
       LIMIT 20`.execute(db);
    const amount = line.amount_irr.toString();
    return rows.map((r) => ({ kind: r.kind, id: r.id, journalId: r.journal_id, journalType: r.type, amountIrr: amount, postedAt: r.created_at.toISOString() }));
  }

  /** The bank ledger kind of an unmatched statement line, or null when it is not one (anymore). */
  async unmatchedLineKind(trx: Db, lineId: string): Promise<BankLedgerKind | null> {
    const row = await trx
      .selectFrom('bank_statement_rows as r')
      .innerJoin('bank_statements as s', 's.id', 'r.statement_id')
      .select('s.ledger_kind')
      .where('r.id', '=', lineId)
      .where('r.matched_journal_id', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    return row?.ledger_kind ?? null;
  }

  /** A corrected line is matched to the correcting journal that explains it (ADR 0011). */
  async matchToCorrection(trx: Db, lineId: string, correction: { id: string; journalId: string }, staffId: string): Promise<void> {
    await MATCH_LOCK.execute(trx);
    const updated = await trx
      .updateTable('bank_statement_rows')
      .set({ matched_kind: 'correcting_journal', matched_id: correction.id, matched_journal_id: correction.journalId, matched_at: sql<Date>`now()`, matched_by: staffId })
      .where('id', '=', lineId)
      .where('matched_journal_id', 'is', null)
      .executeTakeFirst();
    if (updated.numUpdatedRows !== 1n) throw new ApiException(409, ErrorCode.CASE_NOT_RESOLVABLE, 'The statement line was matched in the meantime');
  }

  /** Matches every unmatched line of the statement that has exactly one fitting movement; returns how many. */
  async matchLines(trx: Db, statement: StatementRow): Promise<number> {
    await MATCH_LOCK.execute(trx);
    const rows = await trx
      .selectFrom('bank_statement_rows')
      .selectAll()
      .where('statement_id', '=', statement.id)
      .where('matched_journal_id', 'is', null)
      .orderBy('occurred_at')
      .orderBy('id')
      .forUpdate()
      .execute();
    let matched = 0;
    for (const row of rows) {
      const outcome = matchStatementLine(
        { companyIban: row.company_iban, direction: row.direction, amountIrr: row.amount_irr },
        await this.candidates(trx, row, statement.ledger_kind),
      );
      if (!outcome.matched) continue;
      const c = outcome.candidate;
      if (c.kind === 'deposit' && !(await this.claimWaivedDeposit(trx, row, c.id, null))) continue;
      await trx
        .updateTable('bank_statement_rows')
        .set({ matched_kind: c.kind, matched_id: c.id, matched_journal_id: c.journalId, matched_at: sql<Date>`now()` })
        .where('id', '=', row.id)
        .where('matched_journal_id', 'is', null)
        .execute();
      matched += 1;
    }
    return matched;
  }

  private async unmatchedReason(db: Db, row: LineRow, kind: BankLedgerKind): Promise<StatementUnmatchedReason> {
    const outcome = matchStatementLine({ companyIban: row.company_iban, direction: row.direction, amountIrr: row.amount_irr }, await this.candidates(db, row, kind));
    // A line that would match now has simply not been re-matched since the movement was recorded.
    return outcome.matched ? 'PENDING_REMATCH' : outcome.reason;
  }

  /**
   * Every company movement that carries this line's tracking number: the P5-19 register at the
   * line's bank, a transfer whose receiving account is this one (the receiving bank may report the
   * sender's number), and a deposit confirmed by this very line.
   */
  private async candidates(db: Db, row: LineRow, kind: BankLedgerKind): Promise<MatchCandidate[]> {
    const found: Array<Omit<MatchCandidate, 'bankNetIrr' | 'sideTaken'>> = [];
    const ref = await db
      .selectFrom('company_bank_references')
      .select(['source_type', 'source_id'])
      .where('bank_code', '=', row.bank_code)
      .where('tracking_number', '=', row.tracking_number)
      .executeTakeFirst();
    if (ref) {
      const c = await this.registered(db, ref.source_type, ref.source_id, kind);
      if (c) found.push(c);
    }
    const transfers = await db
      .selectFrom('treasury_transfers as t')
      .innerJoin('company_receiving_accounts as cf', 'cf.id', 't.customer_funds_account_id')
      .innerJoin('company_operating_accounts as op', 'op.id', 't.operating_account_id')
      .select(['t.id', 't.journal_id', 'cf.iban as cf_iban', 'op.iban as op_iban'])
      .where('t.tracking_number', '=', row.tracking_number)
      .where('t.state', '=', 'EXECUTED')
      .where((eb) => eb.or([eb('cf.iban', '=', row.company_iban), eb('op.iban', '=', row.company_iban)]))
      .execute();
    for (const t of transfers) {
      if (found.some((f) => f.kind === 'treasury_transfer' && f.id === t.id)) continue;
      found.push({ kind: 'treasury_transfer', id: t.id, journalId: t.journal_id, accountIban: kind === 'customer_funds_bank' ? t.cf_iban : t.op_iban });
    }
    const deposits = await db
      .selectFrom('deposits')
      .select(['id', 'journal_id', 'statement_row_id', 'state', 'statement_check'])
      // a line linked by hand may carry another number than the receipt (P6-54)
      .where((eb) => eb.or([eb('statement_row_id', '=', row.id), eb.and([eb('bank_code', '=', row.bank_code), eb('tracking_number', '=', row.tracking_number)])]))
      .execute();
    for (const d of deposits) {
      const waived = await this.waivedDeposit(db, d);
      if (waived) {
        found.push(waived);
        continue;
      }
      // Only the line that confirmed the deposit can carry it (the 019 row check enforces this too).
      found.push({ kind: 'deposit', id: d.id, journalId: d.statement_row_id === row.id ? d.journal_id : null, accountIban: null });
    }

    const out: MatchCandidate[] = [];
    for (const c of found) {
      out.push({
        ...c,
        bankNetIrr: c.journalId === null ? null : await this.bankNet(db, c.journalId, kind),
        sideTaken: c.journalId === null ? false : await this.sideTaken(db, c.journalId, row),
      });
    }
    return out;
  }

  private async registered(db: Db, type: string, id: string, kind: BankLedgerKind): Promise<Omit<MatchCandidate, 'bankNetIrr' | 'sideTaken'> | null> {
    switch (type) {
      case 'withdrawal': {
        const w = await db.selectFrom('withdrawals').select('settle_journal_id').where('id', '=', id).executeTakeFirst();
        return w ? { kind: 'withdrawal', id, journalId: w.settle_journal_id, accountIban: null } : null;
      }
      case 'treasury_transfer': {
        const t = await db
          .selectFrom('treasury_transfers as t')
          .innerJoin('company_receiving_accounts as cf', 'cf.id', 't.customer_funds_account_id')
          .innerJoin('company_operating_accounts as op', 'op.id', 't.operating_account_id')
          .select(['t.journal_id', 'cf.iban as cf_iban', 'op.iban as op_iban'])
          .where('t.id', '=', id)
          .executeTakeFirst();
        return t ? { kind: 'treasury_transfer', id, journalId: t.journal_id, accountIban: kind === 'customer_funds_bank' ? t.cf_iban : t.op_iban } : null;
      }
      case 'expense': {
        const m = await db
          .selectFrom('expenses as m')
          .innerJoin('company_operating_accounts as op', 'op.id', 'm.operating_account_id')
          .select(['m.journal_id', 'op.iban'])
          .where('m.id', '=', id)
          .executeTakeFirst();
        return m ? { kind: 'expense', id, journalId: m.journal_id, accountIban: m.iban } : null;
      }
      case 'capital_movement': {
        const m = await db
          .selectFrom('capital_movements as m')
          .innerJoin('company_operating_accounts as op', 'op.id', 'm.operating_account_id')
          .select(['m.journal_id', 'op.iban'])
          .where('m.id', '=', id)
          .executeTakeFirst();
        return m ? { kind: 'capital_movement', id, journalId: m.journal_id, accountIban: m.iban } : null;
      }
      case 'hedge_cash_leg': {
        const l = await db
          .selectFrom('hedge_cash_legs as l')
          // a leg settled without a tracking number has no account: any operating account fits (P5-20 c)
          .leftJoin('company_operating_accounts as op', 'op.id', 'l.operating_account_id')
          .select(['l.journal_id', 'op.iban'])
          .where('l.id', '=', id)
          .executeTakeFirst();
        return l ? { kind: 'hedge_cash_leg', id, journalId: l.journal_id, accountIban: l.iban } : null;
      }
      case 'deposit': {
        const d = await db.selectFrom('deposits').select(['id', 'journal_id', 'statement_row_id', 'state', 'statement_check']).where('id', '=', id).executeTakeFirst();
        return d ? this.waivedDeposit(db, d) : null;
      }
      default:
        return null;
    }
  }

  /** A receipt approved without a bank record that still waits for its line, on the account it was paid into. */
  private async waivedDeposit(
    db: Db,
    d: { id: string; journal_id: string | null; statement_row_id: string | null; state: string; statement_check: string },
  ): Promise<Omit<MatchCandidate, 'bankNetIrr' | 'sideTaken'> | null> {
    if (d.state !== 'APPROVED' || d.statement_check !== 'WAIVED' || d.statement_row_id !== null) return null;
    const account = await db
      .selectFrom('deposits as d')
      .innerJoin('company_receiving_accounts as a', 'a.id', 'd.receiving_account_id')
      .select('a.iban')
      .where('d.id', '=', d.id)
      .executeTakeFirstOrThrow();
    return { kind: 'deposit', id: d.id, journalId: d.journal_id, accountIban: account.iban };
  }

  /**
   * The bank now shows a receipt that was approved without a bank record: ties the line and the deposit
   * together before the match. False when the line already belongs to another receipt. A deposit that
   * had its line from the start needs nothing.
   */
  private async claimWaivedDeposit(trx: Db, row: LineRow, depositId: string, staffId: string | null): Promise<boolean> {
    if (row.matched_deposit_id === depositId) return true;
    if (row.matched_deposit_id !== null) return false;
    await trx.updateTable('bank_statement_rows').set({ matched_deposit_id: depositId }).where('id', '=', row.id).execute();
    const linked = await trx
      .updateTable('deposits')
      .set((eb) => ({ statement_row_id: row.id, version: eb('version', '+', 1), updated_at: sql<Date>`now()` }))
      .where('id', '=', depositId)
      .where('statement_check', '=', 'WAIVED')
      .where('statement_row_id', 'is', null)
      .executeTakeFirst();
    if (linked.numUpdatedRows !== 1n) throw new ApiException(409, ErrorCode.CONFLICT, 'The deposit changed in the meantime');
    await this.audit.append(
      { actorType: staffId === null ? 'system' : 'staff', actorId: staffId, action: 'deposit.bank_line_found', entityType: 'deposit', entityId: depositId, after: { statementRowId: row.id } },
      trx,
    );
    return true;
  }

  /** Net debit-positive movement of the journal on the company IRR account of this ledger kind. */
  private async bankNet(db: Db, journalId: string, kind: BankLedgerKind): Promise<bigint | null> {
    const { rows } = await sql<{ n: string; net: string }>`
      SELECT count(*)::text AS n,
             COALESCE(SUM(CASE WHEN e.side = 'debit' THEN e.amount ELSE -e.amount END), 0)::text AS net
        FROM ledger_entries e
        JOIN ledger_accounts a ON a.id = e.account_id
       WHERE e.journal_id = ${journalId}
         AND a.owner_type = 'company' AND a.kind = ${kind} AND a.unit = 'IRR'`.execute(db);
    const r = rows[0];
    return !r || r.n === '0' ? null : BigInt(r.net);
  }

  private async sideTaken(db: Db, journalId: string, row: LineRow): Promise<boolean> {
    const other = await db
      .selectFrom('bank_statement_rows')
      .select('id')
      .where('matched_journal_id', '=', journalId)
      .where('direction', '=', row.direction)
      .where('id', '<>', row.id)
      .executeTakeFirst();
    return other !== undefined;
  }

  /**
   * Journals that moved this statement's ledger bank account during its period and have no matching
   * line on that side yet. With several real accounts of one kind this lists the kind's journals.
   */
  private async unmatchedJournals(db: Db, s: StatementRow): Promise<UnmatchedBankJournalView[]> {
    const { rows } = await sql<{ id: string; type: string; created_at: Date; net: string }>`
      WITH moved AS (
        SELECT j.id, j.type, j.created_at,
               SUM(CASE WHEN e.side = 'debit' THEN e.amount ELSE -e.amount END) AS net
          FROM ledger_journals j
          JOIN ledger_entries e ON e.journal_id = j.id
          JOIN ledger_accounts a ON a.id = e.account_id
         WHERE a.owner_type = 'company' AND a.kind = ${s.ledger_kind} AND a.unit = 'IRR'
           AND j.created_at >= ${s.period_from} AND j.created_at < ${s.period_to}
           AND j.type <> 'CORRECTING_JOURNAL'
         GROUP BY j.id, j.type, j.created_at
      )
      SELECT m.id, m.type, m.created_at, m.net::text AS net
        FROM moved m
       WHERE m.net <> 0
         AND NOT EXISTS (
               SELECT 1 FROM bank_statement_rows r
                WHERE r.matched_journal_id = m.id
                  AND r.direction = CASE WHEN m.net > 0 THEN 'CREDIT' ELSE 'DEBIT' END)
       ORDER BY m.created_at, m.id
       LIMIT 1000`.execute(db);
    return rows.map((r) => {
      const net = BigInt(r.net);
      return { journalId: r.id, type: r.type, direction: statementDirectionOf(net), amountIrr: (net < 0n ? -net : net).toString(), postedAt: r.created_at.toISOString() };
    });
  }

  async companyAccount(db: Db, iban: string): Promise<{ kind: BankLedgerKind; bankCode: string } | null> {
    const cf = await db.selectFrom('company_receiving_accounts').select('bank_code').where('iban', '=', iban).executeTakeFirst();
    if (cf) return { kind: 'customer_funds_bank', bankCode: cf.bank_code };
    const op = await db.selectFrom('company_operating_accounts').select('bank_code').where('iban', '=', iban).executeTakeFirst();
    return op ? { kind: 'operating_bank', bankCode: op.bank_code } : null;
  }

  private async matchedCounts(db: Db, ids: readonly string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows = await db
      .selectFrom('bank_statement_rows')
      .select(['statement_id', sql<string>`count(*)::text`.as('n')])
      .where('statement_id', 'in', ids)
      .where('matched_journal_id', 'is not', null)
      .groupBy('statement_id')
      .execute();
    return new Map(rows.map((r) => [r.statement_id!, Number(r.n)]));
  }
}

function statementView(s: StatementRow, matchedCount: number): BankStatementView {
  return {
    id: s.id,
    companyIban: s.company_iban,
    bankCode: s.bank_code,
    ledgerKind: s.ledger_kind,
    periodFrom: s.period_from.toISOString(),
    periodTo: s.period_to.toISOString(),
    openingBalanceIrr: s.opening_balance_irr.toString(),
    closingBalanceIrr: s.closing_balance_irr.toString(),
    creditTotalIrr: s.credit_total_irr.toString(),
    debitTotalIrr: s.debit_total_irr.toString(),
    lineCount: s.line_count,
    matchedCount,
    source: s.source,
    importedBy: s.imported_by,
    createdAt: s.created_at.toISOString(),
  };
}

function lineView(r: LineRow, reason: StatementUnmatchedReason | null): StatementLineView {
  return {
    id: r.id,
    trackingNumber: r.tracking_number,
    direction: r.direction,
    amountIrr: r.amount_irr.toString(),
    occurredAt: r.occurred_at.toISOString(),
    counterpartyMasked: r.counterparty_masked,
    match:
      r.matched_kind === null || r.matched_id === null || r.matched_journal_id === null || r.matched_at === null
        ? null
        : { kind: r.matched_kind as StatementMatchKind, id: r.matched_id, journalId: r.matched_journal_id, matchedAt: r.matched_at.toISOString() },
    unmatchedReason: reason,
  };
}
