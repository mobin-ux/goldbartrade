import { Inject, Injectable, Logger } from '@nestjs/common';
import { ErrorCode } from '@sharghi/contracts';
import { sql, type Selectable } from 'kysely';
import { ApiException, errorBody, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { LedgerCheckFindingsTable, LedgerCheckRunsTable, LedgerFindingKind } from '../../../../db/types.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { sellCapacity } from '../../pricing/application/sell-capacity.js';

type Unit = 'IRR' | 'XAU750_MG' | 'EMAMI_PC';

export interface LedgerFindingInput {
  kind: LedgerFindingKind;
  accountId: string | null;
  unit: Unit;
  amount: bigint;
}

export interface LedgerCheckResult {
  runId: string;
  outcome: 'OK' | 'DIFFERENCES';
  balanceDiffs: number;
  unitImbalances: number;
  coverageShortfalls: number;
  /** Findings opened by this run (an already OPEN finding for the same problem is not repeated). */
  opened: number;
}

type RunRow = Selectable<LedgerCheckRunsTable>;
type FindingRow = Selectable<LedgerCheckFindingsTable>;

/**
 * Nightly ledger verification (brief §7, step 2 slice 3). Checks, from one consistent snapshot:
 *   1. per unit, all entries sum to zero (`ledger_unit_sums`);
 *   3. every cached balance equals the sum of its entries (`ledger_verify_balances`);
 *   6. customer gold / coin liabilities never exceed the vault (physical T, P4-1).
 * Each problem becomes an OPEN finding (one per problem while open), with an audit event and an
 * error log (W-2). While any finding is OPEN, OMS auto-approval is off (W-1, risk flag `LEDGER_DIFF`).
 * The ledger itself is never adjusted here: corrections are reversing journals with second approval.
 */
@Injectable()
export class LedgerVerificationService {
  private readonly logger = new Logger('LedgerVerification');

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async run(trigger: 'SCHEDULE' | 'MANUAL', requestedBy: string | null = null): Promise<LedgerCheckResult> {
    const run = await this.db
      .insertInto('ledger_check_runs')
      .values({ trigger, requested_by: requestedBy })
      .returning('id')
      .executeTakeFirstOrThrow();

    // One snapshot for every check, so concurrent postings can never produce a false difference.
    const findings = await this.db
      .transaction()
      .setIsolationLevel('repeatable read')
      .setAccessMode('read only')
      .execute((trx) => this.collect(trx));

    const counts = {
      balanceDiffs: findings.filter((f) => f.kind === 'LEDGER_BALANCE_DIFF').length,
      unitImbalances: findings.filter((f) => f.kind === 'LEDGER_UNIT_IMBALANCE').length,
      coverageShortfalls: findings.filter((f) => f.kind === 'COVERAGE_SHORTFALL').length,
    };
    const outcome = findings.length === 0 ? 'OK' : 'DIFFERENCES';

    const opened = await this.db.transaction().execute(async (trx) => {
      let n = 0;
      for (const f of findings) {
        const inserted = await trx
          .insertInto('ledger_check_findings')
          .values({ run_id: run.id, kind: f.kind, account_id: f.accountId, unit: f.unit, amount: f.amount })
          .onConflict((oc) => oc.doNothing()) // already OPEN from an earlier run
          .returning('id')
          .executeTakeFirst();
        if (inserted) n += 1;
      }
      await trx
        .updateTable('ledger_check_runs')
        .set({
          finished_at: sql<Date>`now()`,
          outcome,
          balance_diffs: counts.balanceDiffs,
          unit_imbalances: counts.unitImbalances,
          coverage_shortfalls: counts.coverageShortfalls,
        })
        .where('id', '=', run.id)
        .execute();
      await this.audit.append(
        {
          actorType: requestedBy ? 'staff' : 'system',
          actorId: requestedBy,
          action: 'ledger.check.completed',
          entityType: 'ledger_check_run',
          entityId: run.id,
          after: { trigger, outcome, ...counts, opened: n },
          ip: null,
          userAgent: null,
        },
        trx,
      );
      return n;
    });

    if (outcome === 'DIFFERENCES') {
      this.logger.error(
        `ledger check ${run.id}: ${counts.balanceDiffs} balance diff(s), ${counts.unitImbalances} unit imbalance(s), ` +
          `${counts.coverageShortfalls} coverage shortfall(s); ${opened} new finding(s). Auto-approval is off until resolved.`,
      );
    } else {
      this.logger.log(`ledger check ${run.id}: OK`);
    }
    return { runId: run.id, outcome, ...counts, opened };
  }

  private async collect(trx: Db): Promise<LedgerFindingInput[]> {
    const out: LedgerFindingInput[] = [];
    const balances = await sql<{ account_id: string; unit: Unit; cached_balance: bigint; computed_balance: bigint }>`
      SELECT v.account_id, a.unit, v.cached_balance, v.computed_balance
        FROM ledger_verify_balances() v
        JOIN ledger_accounts a ON a.id = v.account_id
       ORDER BY v.account_id`.execute(trx);
    for (const r of balances.rows) {
      out.push({ kind: 'LEDGER_BALANCE_DIFF', accountId: r.account_id, unit: r.unit, amount: r.computed_balance - r.cached_balance });
    }
    const sums = await sql<{ unit: Unit; net: bigint }>`SELECT unit, net FROM ledger_unit_sums() WHERE net <> 0 ORDER BY unit`.execute(trx);
    for (const r of sums.rows) {
      out.push({ kind: 'LEDGER_UNIT_IMBALANCE', accountId: null, unit: r.unit, amount: r.net });
    }
    for (const instrument of ['GOLD_750', 'EMAMI_COIN'] as const) {
      const c = await sellCapacity(trx, instrument);
      if (c.vault < c.customerLiabilities) {
        out.push({ kind: 'COVERAGE_SHORTFALL', accountId: null, unit: c.unit, amount: c.vault - c.customerLiabilities });
      }
    }
    return out;
  }

  /** W-1: any OPEN finding turns OMS auto-approval off. */
  async hasOpenFinding(db: Db = this.db): Promise<boolean> {
    const { rows } = await sql<{ open: boolean }>`
      SELECT EXISTS (SELECT 1 FROM ledger_check_findings WHERE state = 'OPEN') AS open`.execute(db);
    return rows[0]?.open === true;
  }

  async overview(db: Db = this.db): Promise<{ runs: RunRow[]; open: FindingRow[] }> {
    const [runs, open] = await Promise.all([
      db.selectFrom('ledger_check_runs').selectAll().orderBy('started_at', 'desc').limit(20).execute(),
      db.selectFrom('ledger_check_findings').selectAll().where('state', '=', 'OPEN').orderBy('created_at').execute(),
    ]);
    return { runs, open };
  }

  /** A general manager accepts a finding with a note (as for count differences, P4-4). */
  async waive(trx: Db, staff: { id: string; roleCode: string }, findingId: string, note: string, meta: RequestMeta): Promise<HandlerResult> {
    if (staff.roleCode !== 'GENERAL_MANAGER') {
      return { status: 403, body: errorBody(ErrorCode.FORBIDDEN, 'Only a general manager may waive a ledger finding') };
    }
    const f = await trx.selectFrom('ledger_check_findings').selectAll().where('id', '=', findingId).forUpdate().executeTakeFirst();
    if (!f) return { status: 404, body: errorBody(ErrorCode.NOT_FOUND, 'Ledger finding not found') };
    if (f.state !== 'OPEN') return { status: 409, body: errorBody(ErrorCode.ILLEGAL_STATE, `Finding is ${f.state}`) };
    const row = await trx
      .updateTable('ledger_check_findings')
      .set({ state: 'WAIVED', note, resolved_by: staff.id, resolved_at: sql<Date>`now()`, version: f.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', findingId)
      .where('version', '=', f.version)
      .returningAll()
      .executeTakeFirst();
    if (!row) throw new ApiException(409, ErrorCode.CONFLICT, 'The record changed concurrently; retry');
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: 'ledger.finding.waived',
        entityType: 'ledger_check_finding',
        entityId: findingId,
        before: { state: 'OPEN', kind: f.kind, unit: f.unit, amount: f.amount.toString() },
        after: { state: 'WAIVED', note },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return { status: 200, body: { finding: findingView(row) } };
  }
}

export function findingView(f: FindingRow): { [k: string]: string | number | null } {
  return {
    id: f.id,
    runId: f.run_id,
    kind: f.kind,
    accountId: f.account_id,
    unit: f.unit,
    amount: f.amount.toString(),
    state: f.state,
    note: f.note,
    createdAt: f.created_at.toISOString(),
    resolvedAt: f.resolved_at ? f.resolved_at.toISOString() : null,
  };
}

export function runView(r: RunRow): { [k: string]: string | number | null } {
  return {
    id: r.id,
    trigger: r.trigger,
    startedAt: r.started_at.toISOString(),
    finishedAt: r.finished_at ? r.finished_at.toISOString() : null,
    outcome: r.outcome,
    balanceDiffs: r.balance_diffs,
    unitImbalances: r.unit_imbalances,
    coverageShortfalls: r.coverage_shortfalls,
  };
}
