import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ErrorCode,
  reconciliationSourceOf,
  type BusinessDayDetail,
  type BusinessDayView,
  type MatchCandidateView,
  type ReconciliationCaseView,
  type ReconciliationRunView,
} from '@sharghi/contracts';
import { tomanToRial } from '@sharghi/money';
import { sql } from 'kysely';
import type { RequestMeta } from '../../../../common/http.js';
import { withTransaction, type Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { BankLedgerKind, BusinessDayState, CaseResolvedRefType, JsonValue, LedgerUnit, ReconciliationCaseKind, StatementDirection } from '../../../../db/types.js';
import { okResult, refusal } from '../../../customer-access/common/results.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { blockingTotal, type DayBlockers } from '../domain/case-resolution.js';
import { counterpartyFindings as counterpartyFindingsOf, unattributedFindings, type CounterpartyPosition } from '../domain/counterparty-reconciliation.js';

/** Company accounts that hold what counterparties owe us and what we owe them (011_hedging.sql). */
const COUNTERPARTY_KINDS = ['counterparty_cash_receivable', 'counterparty_cash_payable', 'counterparty_gold_receivable', 'counterparty_gold_payable'] as const;
import {
  bankUnexplained,
  dayStateAfterRun,
  planCaseChanges,
  segregationFindings,
  uncoveredMs,
  type Finding,
  type LiveCase,
  type SettledCase,
} from '../domain/day-reconciliation.js';
import { BankStatementService } from './bank-statement.service.js';

const BANK_KINDS: readonly BankLedgerKind[] = ['customer_funds_bank', 'operating_bank'];
/** The scheduled run catches up earlier days still OPEN, this far back (ADR 0010). */
const CATCH_UP_DAYS = 31;

export interface DayRow {
  business_date: string;
  cutoff_from: Date;
  cutoff_to: Date;
  state: BusinessDayState;
  version: number;
  reconciled_at: Date | null;
  close_approval_request_id: string | null;
  closed_by: string | null;
  closed_by_name: string | null;
  closed_at: Date | null;
}

const DAY_COLUMNS = sql`business_date::text AS business_date, cutoff_from, cutoff_to, state, version, reconciled_at,
  close_approval_request_id, closed_by, closed_at,
  (SELECT s.display_name FROM staff_users s WHERE s.id = business_days.closed_by) AS closed_by_name`;

interface SnapshotRow {
  account_id: string;
  owner_type: 'customer' | 'company';
  kind: string;
  unit: LedgerUnit;
  at_cutoff: bigint;
  check_value: bigint;
}

export interface RunOutcome {
  runId: string;
  businessDate: string;
  state: BusinessDayState;
  opened: number;
  resolved: number;
  blocking: number;
}

type RunRefusal = { refused: true; status: number; code: ErrorCode; message: string };

const signed = (direction: StatementDirection, amount: bigint): bigint => (direction === 'CREDIT' ? amount : -amount);

/**
 * Nightly reconciliation of a business day (P5-4…P5-6, ADR 0010). From the balances at the day's
 * cutoff it proves the bank accounts (statements present, every line and bank journal matched, the
 * level-based balance proof), segregation of customer funds and the vault count, and records each
 * problem as a case of the day. It never posts to the ledger: corrections are slice 4b.
 */
@Injectable()
export class ReconciliationRunService {
  private readonly logger = new Logger('Reconciliation');

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(BankStatementService) private readonly statements: BankStatementService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  // -------------------------------------------------------------------------
  // Reads
  // -------------------------------------------------------------------------

  async list(from: string | undefined, to: string | undefined): Promise<BusinessDayView[]> {
    const { rows } = await sql<
      DayRow & {
        live_kinds: ReconciliationCaseKind[] | null;
        resolved_kinds: ReconciliationCaseKind[] | null;
      }
    >`
      SELECT d.business_date::text AS business_date, d.cutoff_from, d.cutoff_to, d.state, d.version, d.reconciled_at,
             d.close_approval_request_id, d.closed_by, d.closed_at,
             (SELECT s.display_name FROM staff_users s WHERE s.id = d.closed_by) AS closed_by_name,
             (SELECT array_agg(c.kind) FROM reconciliation_cases c
               WHERE c.business_date = d.business_date AND c.state IN ('OPEN', 'CARRIED_FORWARD')) AS live_kinds,
             (SELECT array_agg(c.kind) FROM reconciliation_cases c
               WHERE c.business_date = d.business_date AND c.state = 'RESOLVED') AS resolved_kinds
        FROM business_days d
       WHERE d.business_date >= COALESCE(${from ?? null}::date, (now() AT TIME ZONE 'Asia/Tehran')::date - ${CATCH_UP_DAYS}::int)
         AND d.business_date <= COALESCE(${to ?? null}::date, (now() AT TIME ZONE 'Asia/Tehran')::date)
       ORDER BY d.business_date DESC
       LIMIT 400`.execute(this.db);
    return rows.map((r) => dayView(r, r.live_kinds ?? [], r.resolved_kinds ?? []));
  }

  async detail(date: string, trx?: Db): Promise<BusinessDayDetail | null> {
    const db = trx ?? this.db;
    const day = await this.day(db, date, false);
    if (!day) return null;
    const [cases, runs, snapshot, blockers, vault] = await Promise.all([
      sql<CaseRow>`
        SELECT ${CASE_COLUMNS} FROM reconciliation_cases WHERE business_date = ${date}::date
         ORDER BY created_at, id`.execute(db),
      db.selectFrom('reconciliation_runs').selectAll().where(sql<boolean>`business_date = ${date}::date`).orderBy('started_at', 'desc').limit(20).execute(),
      sql<{ cf: string | null; op: string | null; liabilities: string | null; n: string }>`
        SELECT SUM(b.balance) FILTER (WHERE a.owner_type = 'company' AND a.kind = 'customer_funds_bank')::text AS cf,
               SUM(b.balance) FILTER (WHERE a.owner_type = 'company' AND a.kind = 'operating_bank')::text AS op,
               SUM(b.balance) FILTER (WHERE a.owner_type = 'customer')::text AS liabilities,
               count(*)::text AS n
          FROM ledger_daily_balances b
          JOIN ledger_accounts a ON a.id = b.account_id
         WHERE b.business_date = ${date}::date AND a.unit = 'IRR'`.execute(db),
      this.dayBlockers(db, date, day.cutoff_to),
      this.vault(db, date),
    ]);
    const live = cases.rows.filter((c) => c.state !== 'RESOLVED').map((c) => c.kind);
    const s = snapshot.rows[0];
    const cf = BigInt(s?.cf ?? '0');
    const liabilities = BigInt(s?.liabilities ?? '0');
    return {
      day: dayView(
        day,
        live,
        cases.rows.filter((c) => c.state === 'RESOLVED').map((c) => c.kind),
      ),
      snapshot:
        !s || s.n === '0'
          ? null
          : {
              customerFundsBankIrr: cf.toString(),
              operatingBankIrr: BigInt(s.op ?? '0').toString(),
              customerLiabilitiesIrr: liabilities.toString(),
              segregationGapIrr: (cf - liabilities).toString(),
            },
      cases: cases.rows.map(caseView),
      runs: runs.map(
        (r): ReconciliationRunView => ({
          id: r.id,
          trigger: r.trigger,
          requestedBy: r.requested_by,
          startedAt: r.started_at.toISOString(),
          finishedAt: r.finished_at?.toISOString() ?? null,
          outcome: r.outcome,
          casesOpened: r.cases_opened,
          casesResolved: r.cases_resolved,
          blocking: r.blocking,
        }),
      ),
      openLedgerFindings: blockers.ledgerFindings,
      openInventoryItems: blockers.inventoryItems,
      blocking: { ...blockers, total: blockingTotal(blockers) },
      vault,
    };
  }

  /** Vault figures for the day: ledger at the cutoff (snapshot) and the day's latest completed count. */
  private async vault(db: Db, date: string): Promise<BusinessDayDetail['vault']> {
    const { rows } = await sql<{ gold: string | null; coins: string | null }>`
      SELECT SUM(b.balance) FILTER (WHERE a.kind = 'vault_gold')::text AS gold,
             SUM(b.balance) FILTER (WHERE a.kind = 'vault_coin')::text AS coins
        FROM ledger_daily_balances b
        JOIN ledger_accounts a ON a.id = b.account_id
       WHERE b.business_date = ${date}::date AND a.owner_type = 'company'`.execute(db);
    const count = await db
      .selectFrom('vault_counts')
      .select(['completed_at', 'gold_mg_counted', 'gold_mg_ledger', 'coins_counted', 'coins_ledger'])
      .where(sql<boolean>`scheduled_for = ${date}::date`)
      .where('state', '=', 'COMPLETED')
      .orderBy('completed_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    return {
      goldLedgerMg: rows[0]?.gold ?? null,
      coinsLedger: rows[0]?.coins ?? null,
      count:
        count && count.completed_at && count.gold_mg_counted !== null && count.gold_mg_ledger !== null && count.coins_counted !== null && count.coins_ledger !== null
          ? {
              completedAt: count.completed_at.toISOString(),
              goldMgCounted: count.gold_mg_counted.toString(),
              goldMgLedger: count.gold_mg_ledger.toString(),
              coinsCounted: count.coins_counted.toString(),
              coinsLedger: count.coins_ledger.toString(),
            }
          : null,
    };
  }

  /** Manual-match picker for a live unmatched-line case; null when the case is not one. */
  async matchCandidates(caseId: string): Promise<MatchCandidateView[] | null> {
    const c = await this.caseById(this.db, caseId, false);
    if (!c || c.kind !== 'BANK_UNMATCHED_LINE' || c.state === 'RESOLVED') return null;
    return this.statements.matchCandidates(this.db, c.ref_key);
  }

  /** One case of any day, for the resolution actions. */
  async caseById(db: Db, id: string, lock: boolean): Promise<CaseRow | null> {
    const { rows } = await sql<CaseRow>`
      SELECT ${CASE_COLUMNS} FROM reconciliation_cases WHERE id = ${id} ${lock ? sql`FOR UPDATE` : sql``}`.execute(db);
    return rows[0] ?? null;
  }

  /**
   * What blocks closing the day now (P5-6, P5-22): its OPEN cases, carried cases of any day up to it
   * whose expected date has come, and the ledger findings and inventory differences before its cutoff.
   */
  async dayBlockers(db: Db, date: string, cutoffTo: Date): Promise<DayBlockers> {
    const { rows } = await sql<{ open: string; overdue: string; ledger: string; inventory: string }>`
      SELECT (SELECT count(*) FROM reconciliation_cases WHERE business_date = ${date}::date AND state = 'OPEN')::text AS open,
             (SELECT count(*) FROM reconciliation_cases
               WHERE state = 'CARRIED_FORWARD' AND business_date <= ${date}::date AND carried_until <= ${date}::date)::text AS overdue,
             (SELECT count(*) FROM ledger_check_findings WHERE state = 'OPEN' AND created_at < ${cutoffTo})::text AS ledger,
             (SELECT count(*) FROM reconciliation_items WHERE state = 'OPEN' AND created_at < ${cutoffTo})::text AS inventory`.execute(db);
    const r = rows[0];
    return {
      openCases: Number(r?.open ?? '0'),
      overdueCarried: Number(r?.overdue ?? '0'),
      ledgerFindings: Number(r?.ledger ?? '0'),
      inventoryItems: Number(r?.inventory ?? '0'),
    };
  }

  // -------------------------------------------------------------------------
  // Runs
  // -------------------------------------------------------------------------

  /** On demand (staff). Idempotent through the caller's key; a re-run never duplicates a case. */
  async runOnDemand(trx: Db, staffId: string, date: string, meta: RequestMeta): Promise<HandlerResult> {
    const outcome = await this.run(trx, 'MANUAL', date, staffId, meta);
    if ('refused' in outcome) return refusal(outcome.status, outcome.code, outcome.message);
    return okResult(200, (await this.detail(date, trx)) as unknown as JsonValue);
  }

  /**
   * The nightly job (P5-5): first every earlier day still OPEN (oldest first, up to a month back),
   * then the day just ended. Each day runs in its own transaction; one failing day does not stop
   * the others.
   */
  async runScheduled(): Promise<RunOutcome[]> {
    const { rows } = await sql<{ d: string }>`
      SELECT business_date::text AS d FROM business_days
       WHERE state = 'OPEN'
         AND business_date >= (now() AT TIME ZONE 'Asia/Tehran')::date - ${CATCH_UP_DAYS}::int
         AND business_date < (now() AT TIME ZONE 'Asia/Tehran')::date - 1
      UNION
      SELECT ((now() AT TIME ZONE 'Asia/Tehran')::date - 1)::text
      ORDER BY 1`.execute(this.db);
    const outcomes: RunOutcome[] = [];
    for (const { d } of rows) {
      try {
        const outcome = await withTransaction(this.db, (trx) => this.run(trx, 'SCHEDULE', d, null, null));
        if ('refused' in outcome) this.logger.warn(`reconciliation of ${d} skipped: ${outcome.message}`);
        else outcomes.push(outcome);
      } catch (err) {
        this.logger.error(`reconciliation of ${d} failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      }
    }
    return outcomes;
  }

  async run(trx: Db, trigger: 'SCHEDULE' | 'MANUAL', date: string, requestedBy: string | null, meta: RequestMeta | null): Promise<RunOutcome | RunRefusal> {
    // One run per day at a time; the window of a day never moves once created (ADR 0010).
    await sql`SELECT pg_advisory_xact_lock(hashtext(${'reconcile:' + date}))`.execute(trx);
    await sql`
      INSERT INTO business_days (business_date, cutoff_from, cutoff_to)
      VALUES (${date}::date,
              (${date}::date)::timestamp AT TIME ZONE 'Asia/Tehran',
              (${date}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran')
      ON CONFLICT (business_date) DO NOTHING`.execute(trx);
    const day = await this.day(trx, date, true);
    if (!day) throw new Error(`business day ${date} missing after insert`);
    if (day.state === 'CLOSED') return { refused: true, status: 409, code: ErrorCode.ILLEGAL_STATE, message: `Business day ${date} is closed` };
    const settle = await this.settings.getInt('reconciliation.cutoff_settle_seconds', trx);
    const { rows: settledRows } = await sql<{ settled: boolean }>`
      SELECT ${day.cutoff_to}::timestamptz + make_interval(secs => ${settle}::int) <= now() AS settled`.execute(trx);
    if (settledRows[0]?.settled !== true) {
      return { refused: true, status: 409, code: ErrorCode.RECONCILIATION_TOO_EARLY, message: `Business day ${date} can be reconciled ${settle} seconds after its cutoff` };
    }

    const run = await trx.insertInto('reconciliation_runs').values({ business_date: date, trigger, requested_by: requestedBy }).returning('id').executeTakeFirstOrThrow();
    await this.statements.rematchOpen(trx);
    // Timing items carried from earlier days (even closed ones) resolve once their line or journal is matched.
    const arrived = await sql`
      UPDATE reconciliation_cases c
         SET state = 'RESOLVED', resolution = 'NO_LONGER_FOUND', resolved_run_id = ${run.id}, resolved_at = now(),
             carried_until = NULL, version = version + 1, updated_at = now()
       WHERE c.state = 'CARRIED_FORWARD' AND c.business_date < ${date}::date
         AND ((c.kind = 'BANK_UNMATCHED_LINE'
               AND EXISTS (SELECT 1 FROM bank_statement_rows r WHERE r.id::text = c.ref_key AND r.matched_journal_id IS NOT NULL))
           OR (c.kind = 'BANK_UNMATCHED_JOURNAL'
               AND EXISTS (SELECT 1 FROM bank_statement_rows r
                            WHERE r.statement_id IS NOT NULL AND r.matched_journal_id::text = split_part(c.ref_key, ':', 1)
                              AND r.direction = CASE WHEN c.amount > 0 THEN 'CREDIT' ELSE 'DEBIT' END)))`.execute(trx);
    const carriedResolved = Number(arrived.numAffectedRows ?? 0n);

    const snapshot = await this.snapshot(trx, day);
    const findings: Finding[] = [...snapshot.findings, ...(await this.bankFindings(trx, day, snapshot.rows))];
    findings.push(...segregationFindings(snapshot.customerFundsBank - snapshot.customerLiabilities, await this.maxExcessIrr(trx)));
    findings.push(...(await this.vaultFindings(trx, date)));
    findings.push(...(await this.counterpartyFindings(trx, date, day.cutoff_to, snapshot.rows)));

    // A counterparty difference carried from an earlier day clears once this day finds that
    // counterparty and unit in agreement (P5-26).
    const counterpartyRefs = findings.filter((f) => f.kind === 'COUNTERPARTY_DIFF' || f.kind === 'COUNTERPARTY_STATEMENT_MISSING').map((f) => f.refKey);
    const agreed = await sql`
      UPDATE reconciliation_cases
         SET state = 'RESOLVED', resolution = 'NO_LONGER_FOUND', resolved_run_id = ${run.id}, resolved_at = now(),
             carried_until = NULL, version = version + 1, updated_at = now()
       WHERE state = 'CARRIED_FORWARD' AND kind = 'COUNTERPARTY_DIFF' AND business_date < ${date}::date
         AND NOT (ref_key = ANY (${counterpartyRefs}::text[]))`.execute(trx);
    const carriedAgreed = Number(agreed.numAffectedRows ?? 0n);

    const live = (await sql<{ id: string; kind: ReconciliationCaseKind; ref_key: string; state: LiveCase['state']; amount: bigint }>`
      SELECT id, kind, ref_key, state, amount FROM reconciliation_cases
       WHERE business_date = ${date}::date AND state IN ('OPEN', 'CARRIED_FORWARD')
       FOR UPDATE`.execute(trx)).rows.map((c): LiveCase => ({ id: c.id, kind: c.kind, refKey: c.ref_key, state: c.state, amount: c.amount }));
    const settled = (await sql<{ kind: ReconciliationCaseKind; ref_key: string; amount: bigint }>`
      SELECT kind, ref_key, amount FROM reconciliation_cases
       WHERE business_date = ${date}::date AND state = 'RESOLVED' AND resolved_by IS NOT NULL`.execute(trx)).rows.map(
      (c): SettledCase => ({ kind: c.kind, refKey: c.ref_key, amount: c.amount }),
    );
    const plan = planCaseChanges(findings, live, settled);
    // Resolve first: a case whose figure changed is replaced under the same reference.
    for (const c of plan.resolve) {
      await sql`
        UPDATE reconciliation_cases
           SET state = 'RESOLVED', resolution = 'NO_LONGER_FOUND', resolved_run_id = ${run.id}, resolved_at = now(),
               carried_until = NULL, version = version + 1, updated_at = now()
         WHERE id = ${c.id} AND state IN ('OPEN', 'CARRIED_FORWARD')`.execute(trx);
    }
    let opened = 0;
    for (const f of plan.open) {
      const row = await trx
        .insertInto('reconciliation_cases')
        .values({ business_date: date, kind: f.kind, ref_key: f.refKey, unit: f.unit, amount: f.amount, opened_run_id: run.id })
        .onConflict((oc) => oc.doNothing())
        .returning('id')
        .executeTakeFirst();
      if (row) opened += 1;
    }
    const resolved = plan.resolve.length + carriedResolved + carriedAgreed;

    const blocking = blockingTotal(await this.dayBlockers(trx, date, day.cutoff_to));
    const state = dayStateAfterRun(day.state as Exclude<BusinessDayState, 'CLOSED'>, blocking);
    if (state !== day.state) {
      await sql`
        UPDATE business_days
           SET state = ${state}, reconciled_at = CASE WHEN ${state} = 'RECONCILED' THEN now() ELSE reconciled_at END,
               version = version + 1, updated_at = now()
         WHERE business_date = ${date}::date AND version = ${day.version}`.execute(trx);
    }
    await trx
      .updateTable('reconciliation_runs')
      .set({ finished_at: sql<Date>`now()`, outcome: blocking === 0 ? 'RECONCILED' : 'OPEN', cases_opened: opened, cases_resolved: resolved, blocking })
      .where('id', '=', run.id)
      .execute();
    await this.audit.append(
      {
        actorType: requestedBy ? 'staff' : 'system',
        actorId: requestedBy,
        action: 'reconciliation.run',
        entityType: 'business_day',
        entityId: date,
        before: { state: day.state },
        after: { state, runId: run.id, opened, resolved, blocking },
        ip: meta?.ip ?? null,
        userAgent: meta?.userAgent ?? null,
      },
      trx,
    );
    if (opened > 0) this.logger.error(`reconciliation of ${date}: ${opened} new case(s), ${blocking} blocking`);
    return { runId: run.id, businessDate: date, state, opened, resolved, blocking };
  }

  // -------------------------------------------------------------------------
  // Facts at the cutoff
  // -------------------------------------------------------------------------

  /**
   * Every account's balance at the cutoff (entries created before it, signed by the normal side),
   * checked in the same statement against `cached − entries at or after the cutoff`, and stored once.
   */
  private async snapshot(trx: Db, day: DayRow): Promise<{ rows: SnapshotRow[]; findings: Finding[]; customerFundsBank: bigint; customerLiabilities: bigint }> {
    const { rows } = await sql<SnapshotRow>`
      SELECT a.id AS account_id, a.owner_type, a.kind, a.unit,
             COALESCE(SUM(CASE WHEN e.side = a.normal_side THEN e.amount ELSE -e.amount END)
                      FILTER (WHERE e.created_at < ${day.cutoff_to}), 0)::bigint AS at_cutoff,
             (COALESCE(MAX(b.balance), 0)
              - COALESCE(SUM(CASE WHEN e.side = a.normal_side THEN e.amount ELSE -e.amount END)
                         FILTER (WHERE e.created_at >= ${day.cutoff_to}), 0))::bigint AS check_value
        FROM ledger_accounts a
        LEFT JOIN ledger_account_balances b ON b.account_id = a.id
        LEFT JOIN ledger_entries e ON e.account_id = a.id
       WHERE a.created_at < ${day.cutoff_to}
       GROUP BY a.id, a.owner_type, a.kind, a.unit`.execute(trx);
    const findings: Finding[] = [];
    for (const r of rows) {
      if (r.at_cutoff !== r.check_value) findings.push({ kind: 'LEDGER_SNAPSHOT_DIFF', refKey: r.account_id, unit: r.unit, amount: r.at_cutoff - r.check_value });
    }
    for (let i = 0; i < rows.length; i += 1000) {
      const chunk = rows.slice(i, i + 1000);
      await trx
        .insertInto('ledger_daily_balances')
        .values(chunk.map((r) => ({ business_date: day.business_date, account_id: r.account_id, balance: r.at_cutoff })))
        .onConflict((oc) => oc.doNothing())
        .execute();
    }
    // A re-run must read the very same figures: a stored snapshot that differs is a finding.
    const { rows: drift } = await sql<{ account_id: string; stored: bigint }>`
      SELECT account_id, balance AS stored FROM ledger_daily_balances WHERE business_date = ${day.business_date}::date`.execute(trx);
    const computed = new Map(rows.map((r) => [r.account_id, r]));
    for (const d of drift) {
      const now = computed.get(d.account_id);
      if (now && now.at_cutoff !== d.stored) findings.push({ kind: 'LEDGER_SNAPSHOT_DIFF', refKey: `${d.account_id}:stored`, unit: now.unit, amount: now.at_cutoff - d.stored });
    }
    const sum = (pred: (r: SnapshotRow) => boolean) => rows.filter((r) => r.unit === 'IRR' && pred(r)).reduce((s, r) => s + r.at_cutoff, 0n);
    return {
      rows,
      findings,
      customerFundsBank: sum((r) => r.owner_type === 'company' && r.kind === 'customer_funds_bank'),
      customerLiabilities: sum((r) => r.owner_type === 'customer'),
    };
  }

  private async bankFindings(trx: Db, day: DayRow, snapshot: readonly SnapshotRow[]): Promise<Finding[]> {
    const findings: Finding[] = [];
    const accounts = [
      ...(await trx.selectFrom('company_receiving_accounts').select('iban').where('active', '=', true).execute()).map((a) => ({ iban: a.iban, kind: 'customer_funds_bank' as const })),
      ...(await trx.selectFrom('company_operating_accounts').select('iban').where('active', '=', true).execute()).map((a) => ({ iban: a.iban, kind: 'operating_bank' as const })),
    ];
    const statements = await trx
      .selectFrom('bank_statements')
      .select(['id', 'company_iban', 'ledger_kind', 'period_from', 'period_to', 'opening_balance_irr'])
      .where('period_from', '<', day.cutoff_to)
      .where('period_to', '>', day.cutoff_from)
      .execute();

    // 1. Every active account has statements covering the whole day.
    for (const a of accounts) {
      const periods = statements.filter((s) => s.company_iban === a.iban).map((s) => ({ from: s.period_from, to: s.period_to }));
      if (uncoveredMs({ from: day.cutoff_from, to: day.cutoff_to }, periods) > 0) {
        findings.push({ kind: 'BANK_STATEMENT_MISSING', refKey: a.iban, unit: 'IRR', amount: 0n });
      }
    }

    // 2. Every statement line of the day is matched. A line recorded by hand can join a later
    // statement than its own time (the bank showed it only then, P6-63): it counts from there on.
    const shownAt = sql<Date>`GREATEST(r.occurred_at, s.period_from)`;
    const lines = await trx
      .selectFrom('bank_statement_rows as r')
      .innerJoin('bank_statements as s', 's.id', 'r.statement_id')
      .select(['r.id', 'r.direction', 'r.amount_irr'])
      .where('r.matched_journal_id', 'is', null)
      .where(shownAt, '>=', day.cutoff_from)
      .where(shownAt, '<', day.cutoff_to)
      .execute();
    for (const l of lines) findings.push({ kind: 'BANK_UNMATCHED_LINE', refKey: l.id, unit: 'IRR', amount: signed(l.direction, l.amount_irr) });

    // 3. Every bank journal of the day has its line, from the kind's first statement on (ADR 0010).
    const { rows: starts } = await sql<{ ledger_kind: BankLedgerKind; s0: Date }>`
      SELECT ledger_kind, min(period_from) AS s0 FROM bank_statements GROUP BY ledger_kind`.execute(trx);
    for (const kind of BANK_KINDS) {
      const s0 = starts.find((s) => s.ledger_kind === kind)?.s0;
      if (!s0) continue; // no statement yet: BANK_STATEMENT_MISSING already says so
      const from = s0 > day.cutoff_from ? s0 : day.cutoff_from;
      if (from < day.cutoff_to) {
        const { rows: journals } = await sql<{ id: string; net: bigint }>`
          WITH moved AS (
            SELECT j.id, SUM(CASE WHEN e.side = 'debit' THEN e.amount ELSE -e.amount END)::bigint AS net
              FROM ledger_journals j
              JOIN ledger_entries e ON e.journal_id = j.id
              JOIN ledger_accounts a ON a.id = e.account_id
             WHERE a.owner_type = 'company' AND a.kind = ${kind} AND a.unit = 'IRR'
               AND j.created_at >= ${from} AND j.created_at < ${day.cutoff_to}
               AND j.type <> 'CORRECTING_JOURNAL'
             GROUP BY j.id)
          SELECT m.id, m.net FROM moved m
           WHERE m.net <> 0
             AND NOT EXISTS (
                   SELECT 1 FROM bank_statement_rows r
                    WHERE r.matched_journal_id = m.id AND r.statement_id IS NOT NULL
                      AND r.direction = CASE WHEN m.net > 0 THEN 'CREDIT' ELSE 'DEBIT' END)`.execute(trx);
        for (const j of journals) findings.push({ kind: 'BANK_UNMATCHED_JOURNAL', refKey: `${j.id}:${kind}`, unit: 'IRR', amount: j.net });
      }

      // 4. Balance proof, when every active account of the kind has a statement reaching the cutoff.
      const kindAccounts = accounts.filter((a) => a.kind === kind);
      const closing = kindAccounts.map((a) => statements.find((s) => s.company_iban === a.iban && s.period_from < day.cutoff_to && s.period_to >= day.cutoff_to));
      if (kindAccounts.length === 0 || closing.some((s) => s === undefined)) continue;
      let bankIrr = 0n;
      for (const s of closing) {
        const { rows: moved } = await sql<{ net: bigint }>`
          SELECT COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount_irr ELSE -amount_irr END), 0)::bigint AS net
            FROM bank_statement_rows WHERE statement_id = ${s!.id} AND occurred_at < ${day.cutoff_to}`.execute(trx);
        bankIrr += s!.opening_balance_irr + (moved[0]?.net ?? 0n);
      }
      const ledgerIrr = snapshot.filter((r) => r.owner_type === 'company' && r.kind === kind && r.unit === 'IRR').reduce((t, r) => t + r.at_cutoff, 0n);
      const { rows: unexplainedParts } = await sql<{ ul: bigint; uj: bigint }>`
        SELECT
          (SELECT COALESCE(SUM(CASE WHEN r.direction = 'CREDIT' THEN r.amount_irr ELSE -r.amount_irr END), 0)
             FROM bank_statement_rows r
             JOIN bank_statements s ON s.id = r.statement_id
             LEFT JOIN ledger_journals j ON j.id = r.matched_journal_id
            WHERE s.ledger_kind = ${kind} AND ${shownAt} < ${day.cutoff_to}
              AND (j.id IS NULL OR j.created_at >= ${day.cutoff_to}))::bigint AS ul,
          (SELECT COALESCE(SUM(m.net), 0) FROM (
             SELECT j.id, SUM(CASE WHEN e.side = 'debit' THEN e.amount ELSE -e.amount END) AS net
               FROM ledger_journals j
               JOIN ledger_entries e ON e.journal_id = j.id
               JOIN ledger_accounts a ON a.id = e.account_id
              WHERE a.owner_type = 'company' AND a.kind = ${kind} AND a.unit = 'IRR'
                AND j.created_at >= ${s0} AND j.created_at < ${day.cutoff_to}
                AND j.type <> 'CORRECTING_JOURNAL'
              GROUP BY j.id) m
            WHERE m.net <> 0
              AND NOT EXISTS (
                    SELECT 1 FROM bank_statement_rows r JOIN bank_statements s ON s.id = r.statement_id
                     WHERE r.matched_journal_id = m.id AND ${shownAt} < ${day.cutoff_to}
                       AND r.direction = CASE WHEN m.net > 0 THEN 'CREDIT' ELSE 'DEBIT' END))::bigint AS uj`.execute(trx);
      const parts = unexplainedParts[0]!;
      const unexplained = bankUnexplained({ bankIrr, ledgerIrr, unmatchedLinesIrr: parts.ul, unmatchedJournalsIrr: parts.uj });
      if (unexplained !== 0n) findings.push({ kind: 'BANK_BALANCE_DIFF', refKey: kind, unit: 'IRR', amount: unexplained });
    }
    return findings;
  }

  /** A completed vault count is due every business day that is not a market holiday (P5-21). */
  /**
   * Each counterparty's balance per unit at the cutoff (P5-26), derived from the journals caused by
   * its hedge trades on the company counterparty accounts (positive: it owes us), next to the latest
   * revision of what it stated for the day.
   */
  async counterpartyPositions(db: Db, date: string, cutoffTo: Date): Promise<Array<CounterpartyPosition & { counterpartyName: string; revision: number | null }>> {
    const { rows } = await sql<{ counterparty_id: string; name: string; unit: LedgerUnit; derived: bigint; stated: bigint | null; revision: number | null }>`
      WITH derived AS (
        SELECT t.counterparty_id, a.unit,
               SUM(CASE WHEN e.side = 'debit' THEN e.amount ELSE -e.amount END)::bigint AS net
          FROM ledger_journals j
          JOIN hedge_trades t ON j.causation_type = 'hedge_trade' AND j.causation_id = t.id::text
          JOIN ledger_entries e ON e.journal_id = j.id
          JOIN ledger_accounts a ON a.id = e.account_id
         WHERE a.owner_type = 'company'
           AND a.kind IN (${sql.join(COUNTERPARTY_KINDS.map((k) => sql`${k}`))})
           AND e.created_at < ${cutoffTo}
         GROUP BY t.counterparty_id, a.unit),
      stated AS (
        SELECT DISTINCT ON (counterparty_id, unit) counterparty_id, unit, stated_net, revision
          FROM counterparty_statements
         WHERE business_date = ${date}::date
         ORDER BY counterparty_id, unit, revision DESC)
      SELECT c.id AS counterparty_id, c.name, COALESCE(d.unit, s.unit) AS unit,
             COALESCE(d.net, 0)::bigint AS derived, s.stated_net AS stated, s.revision
        FROM derived d
        FULL JOIN stated s ON s.counterparty_id = d.counterparty_id AND s.unit = d.unit
        JOIN counterparties c ON c.id = COALESCE(d.counterparty_id, s.counterparty_id)
       ORDER BY c.name, c.id, 3`.execute(db);
    return rows.map((r) => ({
      counterpartyId: r.counterparty_id,
      counterpartyName: r.name,
      unit: r.unit,
      derivedNet: r.derived,
      statedNet: r.stated,
      revision: r.revision,
    }));
  }

  private async counterpartyFindings(trx: Db, date: string, cutoffTo: Date, snapshot: readonly SnapshotRow[]): Promise<Finding[]> {
    const positions = await this.counterpartyPositions(trx, date, cutoffTo);
    const units: LedgerUnit[] = ['IRR', 'XAU750_MG', 'EMAMI_PC'];
    const perUnit = units.map((unit) => {
      const ledgerNet = snapshot
        .filter((r) => r.owner_type === 'company' && r.unit === unit && (COUNTERPARTY_KINDS as readonly string[]).includes(r.kind))
        // receivables are debit-normal (owed to us), payables credit-normal (we owe)
        .reduce((s, r) => (r.kind.endsWith('_receivable') ? s + r.at_cutoff : s - r.at_cutoff), 0n);
      const attributedNet = positions.filter((p) => p.unit === unit).reduce((s, p) => s + p.derivedNet, 0n);
      return { unit, ledgerNet, attributedNet };
    });
    return [...counterpartyFindingsOf(positions), ...unattributedFindings(perUnit)];
  }

  private async vaultFindings(trx: Db, date: string): Promise<Finding[]> {
    const { rows } = await sql<{ holiday: boolean; counted: boolean }>`
      SELECT EXISTS (SELECT 1 FROM market_special_days WHERE day = ${date}::date AND kind = 'HOLIDAY') AS holiday,
             EXISTS (SELECT 1 FROM vault_counts WHERE scheduled_for = ${date}::date AND state = 'COMPLETED') AS counted`.execute(trx);
    const r = rows[0];
    return r && !r.holiday && !r.counted ? [{ kind: 'VAULT_COUNT_MISSING', refKey: 'vault', unit: 'XAU750_MG', amount: 0n }] : [];
  }

  private async maxExcessIrr(trx: Db): Promise<bigint> {
    return tomanToRial(await this.settings.getBigInt('treasury.segregation_max_excess_toman', trx));
  }

  async day(db: Db, date: string, lock: boolean): Promise<DayRow | null> {
    const { rows } = await sql<DayRow>`
      SELECT ${DAY_COLUMNS} FROM business_days WHERE business_date = ${date}::date ${lock ? sql`FOR UPDATE` : sql``}`.execute(db);
    return rows[0] ?? null;
  }
}

const CASE_COLUMNS = sql`id, business_date::text AS business_date, kind, ref_key, unit, amount, state, resolution, opened_run_id,
  resolved_run_id, resolved_at, created_at, resolved_by, resolved_ref_type, resolved_ref_id, carried_until::text AS carried_until, note,
  (state = 'CARRIED_FORWARD' AND carried_until <= (now() AT TIME ZONE 'Asia/Tehran')::date) AS overdue, version,
  CASE WHEN kind = 'BANK_UNMATCHED_LINE' THEN (SELECT r.tracking_number FROM bank_statement_rows r WHERE r.id::text = ref_key) END AS subject_tracking,
  CASE WHEN kind = 'BANK_UNMATCHED_LINE' THEN (SELECT r.company_iban FROM bank_statement_rows r WHERE r.id::text = ref_key)
       WHEN kind = 'BANK_STATEMENT_MISSING' THEN ref_key END AS subject_iban,
  CASE WHEN kind = 'BANK_UNMATCHED_JOURNAL' THEN (SELECT j.type FROM ledger_journals j WHERE j.id::text = split_part(ref_key, ':', 1)) END AS subject_journal_type,
  CASE WHEN kind LIKE 'COUNTERPARTY_%' THEN (SELECT c.name FROM counterparties c WHERE c.id::text = split_part(ref_key, ':', 1)) END AS subject_counterparty`;

export interface CaseRow {
  id: string;
  business_date: string;
  kind: ReconciliationCaseKind;
  ref_key: string;
  unit: LedgerUnit;
  amount: bigint;
  state: 'OPEN' | 'CARRIED_FORWARD' | 'RESOLVED';
  resolution: 'NO_LONGER_FOUND' | 'MATCHED' | 'CORRECTED' | null;
  opened_run_id: string;
  resolved_run_id: string | null;
  resolved_at: Date | null;
  created_at: Date;
  resolved_by: string | null;
  resolved_ref_type: CaseResolvedRefType | null;
  resolved_ref_id: string | null;
  carried_until: string | null;
  note: string | null;
  overdue: boolean;
  version: number;
  subject_tracking: string | null;
  subject_iban: string | null;
  subject_journal_type: string | null;
  subject_counterparty: string | null;
}

export function caseView(c: CaseRow): ReconciliationCaseView {
  return {
    id: c.id,
    businessDate: c.business_date,
    kind: c.kind,
    refKey: c.ref_key,
    unit: c.unit,
    amount: c.amount.toString(),
    state: c.state,
    resolution: c.resolution,
    openedRunId: c.opened_run_id,
    resolvedRunId: c.resolved_run_id,
    resolvedAt: c.resolved_at?.toISOString() ?? null,
    createdAt: c.created_at.toISOString(),
    resolvedBy: c.resolved_by,
    resolvedRef: c.resolved_ref_type !== null && c.resolved_ref_id !== null ? { type: c.resolved_ref_type, id: c.resolved_ref_id } : null,
    carriedUntil: c.carried_until,
    note: c.note,
    overdue: c.overdue,
    subject: { trackingNumber: c.subject_tracking, iban: c.subject_iban, journalType: c.subject_journal_type, counterpartyName: c.subject_counterparty },
  };
}

function dayView(
  d: DayRow,
  liveKinds: readonly ReconciliationCaseKind[],
  resolvedKinds: readonly ReconciliationCaseKind[],
): BusinessDayView {
  const openBySource = { bank: 0, vault: 0, counterparties: 0, ledger: 0 };
  for (const k of liveKinds) openBySource[reconciliationSourceOf(k)] += 1;
  const resolvedBySource = { bank: 0, vault: 0, counterparties: 0, ledger: 0 };
  for (const k of resolvedKinds) resolvedBySource[reconciliationSourceOf(k)] += 1;
  return {
    businessDate: d.business_date,
    cutoffFrom: d.cutoff_from.toISOString(),
    cutoffTo: d.cutoff_to.toISOString(),
    state: d.state,
    reconciledAt: d.reconciled_at?.toISOString() ?? null,
    openCases: liveKinds.length,
    closeApprovalRequestId: d.close_approval_request_id,
    closedBy: d.closed_by,
    closedByName: d.closed_by_name,
    closedAt: d.closed_at?.toISOString() ?? null,
    openBySource,
    resolvedBySource,
  };
}
