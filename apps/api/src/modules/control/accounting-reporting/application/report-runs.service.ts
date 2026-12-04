import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ErrorCode, REPORT_KINDS, type ReadyReportsView, type ReportKind, type ReportRunView } from '@sharghi/contracts';
import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { ApiException, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import { sellCapacity, type SellCapacity } from '../../../money-core/pricing/application/sell-capacity.js';
import { OBJECT_STORAGE_PORT, type ObjectStoragePort } from '../../../platform/adapters/ports.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { okResult } from '../../../customer-access/common/results.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { toCsv } from '../domain/csv.js';
import { scheduledReports } from '../domain/report-schedule.js';
import { daysBetween } from './reports.service.js';

const CONTENT_TYPE = 'text/csv; charset=utf-8';
const PPM = 1_000_000n;

/** A file built and stored, not yet recorded. */
export interface ProducedReport {
  id: string;
  kind: ReportKind;
  from: string;
  to: string;
  objectKey: string;
  sizeBytes: number;
  sha256: string;
  rowCount: number;
}

interface Table {
  header: string[];
  rows: string[][];
}

type RunRow = {
  id: string;
  kind: ReportKind;
  period_from: string;
  period_to: string;
  trigger: 'SCHEDULE' | 'STAFF';
  requested_by_name: string | null;
  row_count: number;
  size_bytes: number;
  sha256: string;
  created_at: Date;
};

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/**
 * Report files (P5-15, P5-32): each kind is built as CSV from the database, stored through the
 * object-storage port before any transaction (like KYC uploads), then recorded in `report_runs`.
 * Downloads read the file back through the API, check its sha256 and are audited.
 */
@Injectable()
export class ReportRunsService {
  private readonly logger = new Logger('ReportRuns');

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(OBJECT_STORAGE_PORT) private readonly storage: ObjectStoragePort,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** Tehran's calendar date by the database clock. */
  async today(): Promise<string> {
    const { rows } = await sql<{ d: string }>`SELECT ((now() AT TIME ZONE 'Asia/Tehran')::date)::text AS d`.execute(this.db);
    return rows[0]!.d;
  }

  /** A file asked for by staff. The inventory report is a snapshot of now, so only today is accepted. */
  async produceForStaff(kind: ReportKind, from: string, to: string): Promise<ProducedReport> {
    if (kind === 'INVENTORY_COVERAGE') {
      const today = await this.today();
      if (from !== today || to !== today) throw new ApiException(422, ErrorCode.VALIDATION, 'The inventory and coverage report is a snapshot of now; ask for today only');
    }
    return this.produce(kind, from, to);
  }

  /** Build and store one file. */
  async produce(kind: ReportKind, from: string, to: string): Promise<ProducedReport> {
    const table = await this.build(kind, from, to);
    const bytes = new TextEncoder().encode(toCsv(table.header, table.rows));
    const id = uuidv7();
    const objectKey = `reports/${kind}/${id}.csv`;
    await this.storage.putObject(objectKey, bytes, CONTENT_TYPE);
    return { id, kind, from, to, objectKey, sizeBytes: bytes.byteLength, sha256: sha256(bytes), rowCount: table.rows.length };
  }

  /** Record a stored file and audit it (by the staff member, or the system for the nightly job). */
  async record(trx: Db, file: ProducedReport, staffId: string | null, meta: RequestMeta | null): Promise<ReportRunView> {
    await trx
      .insertInto('report_runs')
      .values({
        id: file.id,
        kind: file.kind,
        period_from: file.from,
        period_to: file.to,
        trigger: staffId ? 'STAFF' : 'SCHEDULE',
        requested_by: staffId,
        object_key: file.objectKey,
        content_type: CONTENT_TYPE,
        size_bytes: file.sizeBytes,
        sha256: file.sha256,
        row_count: file.rowCount,
      })
      .execute();
    await this.audit.append(
      {
        actorType: staffId ? 'staff' : 'system',
        actorId: staffId,
        action: 'report.generated',
        entityType: 'report_run',
        entityId: file.id,
        after: { kind: file.kind, from: file.from, to: file.to, rows: file.rowCount },
        ip: meta?.ip ?? null,
        userAgent: meta?.userAgent ?? null,
      },
      trx,
    );
    return (await this.view(trx, file.id))!;
  }

  /** Staff export inside the idempotency transaction; the file was stored by `produce`. */
  async export(trx: Db, file: ProducedReport, staffId: string, meta: RequestMeta): Promise<HandlerResult> {
    return okResult(201, { run: await this.record(trx, file, staffId, meta) });
  }

  /** The newest file of each kind. */
  async ready(): Promise<ReadyReportsView> {
    const rows = await this.runs(this.db).distinctOn('r.kind').orderBy('r.kind').orderBy('r.created_at', 'desc').orderBy('r.id', 'desc').execute();
    const latest = new Map<ReportKind, RunRow>(rows.map((r) => [r.kind, r]));
    return REPORT_KINDS.map((kind) => {
      const r = latest.get(kind);
      return { kind, latest: r ? toView(r) : null };
    });
  }

  /** The stored bytes of a run, checked against its recorded size and sha256; audited. */
  async download(id: string, staffId: string, meta: RequestMeta): Promise<{ fileName: string; bytes: Uint8Array }> {
    const run = await this.db
      .selectFrom('report_runs')
      .select(['id', 'kind', 'object_key', 'size_bytes', 'sha256', sql<string>`period_from::text`.as('period_from'), sql<string>`period_to::text`.as('period_to')])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!run) throw new ApiException(404, ErrorCode.NOT_FOUND, 'Report not found');
    const bytes = await this.storage.getObject(run.object_key);
    if (!bytes || bytes.byteLength !== run.size_bytes || sha256(bytes) !== run.sha256) {
      this.logger.error(`report file ${run.id} is missing or does not match its record`);
      throw new ApiException(500, ErrorCode.INTERNAL, 'The report file is missing or damaged');
    }
    await this.audit.append({
      actorType: 'staff',
      actorId: staffId,
      action: 'report.downloaded',
      entityType: 'report_run',
      entityId: run.id,
      after: { kind: run.kind },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return { fileName: `${run.kind.toLowerCase()}-${run.period_from}-${run.period_to}.csv`, bytes };
  }

  /**
   * The nightly job (P5-32): makes today's scheduled reports that do not exist yet. One run at a
   * time (advisory lock); a report already made is skipped, so a retry or a second worker is harmless.
   */
  async runScheduled(today?: string): Promise<{ made: ReportKind[]; skipped: ReportKind[] }> {
    const day = today ?? (await this.today());
    const made: ReportKind[] = [];
    const skipped: ReportKind[] = [];
    for (const s of scheduledReports(day)) {
      const done = await this.db.transaction().execute(async (trx) => {
        await sql`SELECT pg_advisory_xact_lock(hashtext('report_runs.schedule'))`.execute(trx);
        const exists = await trx
          .selectFrom('report_runs')
          .select('id')
          .where('trigger', '=', 'SCHEDULE')
          .where('kind', '=', s.kind)
          .where('period_from', '=', s.from)
          .where('period_to', '=', s.to)
          .executeTakeFirst();
        if (exists) return false;
        // the file is written while the lock is held, so no second worker writes the same report
        await this.record(trx, await this.produce(s.kind, s.from, s.to), null, null);
        return true;
      });
      (done ? made : skipped).push(s.kind);
    }
    return { made, skipped };
  }

  // -------------------------------------------------------------------------
  // Report contents
  // -------------------------------------------------------------------------

  private async build(kind: ReportKind, from: string, to: string): Promise<Table> {
    switch (kind) {
      case 'DAILY_TRADES':
        return this.dailyTrades(from, to);
      case 'FEES':
        return this.fees(from, to);
      case 'INVENTORY_COVERAGE':
        return this.inventoryCoverage();
      case 'DEPOSITS_WITHDRAWALS':
        return this.depositsWithdrawals(from, to);
      case 'STAFF_ACTIVITY':
        return this.staffActivity(from, to);
    }
  }

  /** Completed orders by the time their journal posted; reversed ones left out; no customer named. */
  private async dailyTrades(from: string, to: string): Promise<Table> {
    const { rows } = await sql<Record<string, string>>`
      WITH b AS (SELECT (${from}::date)::timestamp AT TIME ZONE 'Asia/Tehran' AS starts, (${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran' AS ends)
      SELECT o.human_code, to_char(j.created_at AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD HH24:MI:SS') AS completed_at,
             o.instrument_code, o.side, o.quantity::text AS quantity, i.unit, o.locked_price_toman::text AS locked_price_toman,
             o.reference_mid_toman::text AS reference_mid_toman, o.notional_irr::text AS notional_irr, o.fee_irr::text AS fee_irr,
             o.total_irr::text AS total_irr, CASE WHEN o.auto_approved THEN 'yes' ELSE 'no' END AS auto_approved,
             COALESCE(s.username, '') AS decided_by
        FROM orders o
        JOIN ledger_journals j ON j.id = o.journal_id
        JOIN instruments i ON i.code = o.instrument_code
        LEFT JOIN staff_users s ON s.id = o.decided_by
        CROSS JOIN b
       WHERE o.state = 'COMPLETED' AND j.created_at >= b.starts AND j.created_at < b.ends
         AND NOT EXISTS (SELECT 1 FROM ledger_journals r WHERE r.reverses_journal_id = j.id)
       ORDER BY j.created_at, o.human_code`.execute(this.db);
    const header = ['order_code', 'completed_at_tehran', 'instrument', 'side', 'quantity', 'unit', 'locked_price_toman', 'reference_mid_toman', 'notional_irr', 'fee_irr', 'total_irr', 'auto_approved', 'decided_by'];
    const keys = ['human_code', 'completed_at', 'instrument_code', 'side', 'quantity', 'unit', 'locked_price_toman', 'reference_mid_toman', 'notional_irr', 'fee_irr', 'total_irr', 'auto_approved', 'decided_by'];
    return { header, rows: rows.map((r) => keys.map((k) => r[k] ?? '')) };
  }

  /** Customer fees per Tehran day (P5-13: VAT is not computed while no rate is set). */
  private async fees(from: string, to: string): Promise<Table> {
    const { rows } = await sql<{ d: string; orders: number; notional: string; fee: string }>`
      WITH b AS (SELECT (${from}::date)::timestamp AT TIME ZONE 'Asia/Tehran' AS starts, (${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran' AS ends)
      SELECT to_char((j.created_at AT TIME ZONE 'Asia/Tehran')::date, 'YYYY-MM-DD') AS d, count(*)::int AS orders,
             SUM(o.notional_irr)::text AS notional, SUM(o.fee_irr)::text AS fee
        FROM orders o
        JOIN ledger_journals j ON j.id = o.journal_id
        CROSS JOIN b
       WHERE o.state = 'COMPLETED' AND j.created_at >= b.starts AND j.created_at < b.ends
         AND NOT EXISTS (SELECT 1 FROM ledger_journals r WHERE r.reverses_journal_id = j.id)
       GROUP BY 1`.execute(this.db);
    const byDay = new Map(rows.map((r) => [r.d, r]));
    return {
      header: ['date', 'orders_completed', 'notional_irr', 'fee_irr'],
      rows: daysBetween(from, to).map((d) => {
        const r = byDay.get(d);
        return [d, String(r?.orders ?? 0), r?.notional ?? '0', r?.fee ?? '0'];
      }),
    };
  }

  /** Gold and coins now: the vault, customer holdings, open buys, sell capacity and coverage. */
  private async inventoryCoverage(): Promise<Table> {
    const [gold, coins, now] = await Promise.all([
      sellCapacity(this.db, 'GOLD_750'),
      sellCapacity(this.db, 'EMAMI_COIN'),
      sql<{ t: string }>`SELECT to_char(now() AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD HH24:MI:SS') AS t`.execute(this.db),
    ]);
    const at = now.rows[0]!.t;
    const row = (c: SellCapacity): string[] => [
      at,
      c.unit,
      c.vault.toString(),
      c.ledgerVault.toString(),
      c.pieceBacked.toString(),
      c.source,
      c.customerLiabilities.toString(),
      c.openBuyOrders.toString(),
      c.capacity.toString(),
      c.customerLiabilities > 0n ? ((c.vault * PPM) / c.customerLiabilities).toString() : '',
    ];
    return {
      header: ['generated_at_tehran', 'unit', 'vault', 'ledger_vault', 'piece_backed', 'vault_source', 'customer_holdings', 'open_buy_orders', 'sell_capacity', 'coverage_ppm'],
      rows: [row(gold), row(coins)],
    };
  }

  /** Approved deposits and paid withdrawals by the time their journal posted, with bank tracking numbers. */
  private async depositsWithdrawals(from: string, to: string): Promise<Table> {
    const { rows } = await sql<{ type: string; journal: string; at: string; amount: string; bank: string; tracking: string }>`
      WITH b AS (SELECT (${from}::date)::timestamp AT TIME ZONE 'Asia/Tehran' AS starts, (${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran' AS ends)
      SELECT * FROM (
        SELECT 'DEPOSIT' AS type, j.human_number::text AS journal, j.created_at AS posted,
               to_char(j.created_at AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD HH24:MI:SS') AS at,
               d.amount_irr::text AS amount, d.bank_code AS bank, d.tracking_number AS tracking
          FROM deposits d JOIN ledger_journals j ON j.id = d.journal_id CROSS JOIN b
         WHERE d.state = 'APPROVED' AND j.created_at >= b.starts AND j.created_at < b.ends
        UNION ALL
        SELECT 'WITHDRAWAL', j.human_number::text, j.created_at,
               to_char(j.created_at AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD HH24:MI:SS'),
               w.amount_irr::text, w.paid_bank_code, w.paid_tracking_number
          FROM withdrawals w JOIN ledger_journals j ON j.id = w.settle_journal_id CROSS JOIN b
         WHERE w.state = 'PAID' AND j.created_at >= b.starts AND j.created_at < b.ends
      ) x
      ORDER BY x.posted, x.journal`.execute(this.db);
    return {
      header: ['type', 'journal_number', 'posted_at_tehran', 'amount_irr', 'bank_code', 'bank_tracking_number'],
      rows: rows.map((r) => [r.type, r.journal, r.at, r.amount, r.bank ?? '', r.tracking ?? '']),
    };
  }

  /** Audited staff actions per person and action. */
  private async staffActivity(from: string, to: string): Promise<Table> {
    const { rows } = await sql<{ username: string; role: string; action: string; n: number; first_at: string; last_at: string }>`
      WITH b AS (SELECT (${from}::date)::timestamp AT TIME ZONE 'Asia/Tehran' AS starts, (${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran' AS ends)
      SELECT s.username, r.code AS role, e.action, count(*)::int AS n,
             to_char(min(e.created_at) AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD HH24:MI:SS') AS first_at,
             to_char(max(e.created_at) AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD HH24:MI:SS') AS last_at
        FROM audit_events e
        JOIN staff_users s ON s.id = e.actor_id
        JOIN roles r ON r.id = s.role_id
        CROSS JOIN b
       WHERE e.actor_type = 'staff' AND e.created_at >= b.starts AND e.created_at < b.ends
       GROUP BY s.username, r.code, e.action
       ORDER BY s.username, e.action`.execute(this.db);
    return {
      header: ['staff_username', 'role', 'action', 'count', 'first_at_tehran', 'last_at_tehran'],
      rows: rows.map((r) => [r.username, r.role, r.action, String(r.n), r.first_at, r.last_at]),
    };
  }

  private runs(db: Db) {
    return db
      .selectFrom('report_runs as r')
      .leftJoin('staff_users as s', 's.id', 'r.requested_by')
      .select([
        'r.id',
        'r.kind',
        // dates as text: the driver would make them midnight in the server's zone
        sql<string>`r.period_from::text`.as('period_from'),
        sql<string>`r.period_to::text`.as('period_to'),
        'r.trigger',
        's.display_name as requested_by_name',
        'r.row_count',
        'r.size_bytes',
        'r.sha256',
        'r.created_at',
      ]);
  }

  private async view(db: Db, id: string): Promise<ReportRunView | null> {
    const r = await this.runs(db).where('r.id', '=', id).executeTakeFirst();
    return r ? toView(r as RunRow) : null;
  }
}

function toView(r: RunRow): ReportRunView {
  return {
    id: r.id,
    kind: r.kind,
    period: { from: r.period_from, to: r.period_to },
    trigger: r.trigger,
    requestedByName: r.requested_by_name,
    rowCount: r.row_count,
    sizeBytes: r.size_bytes,
    sha256: r.sha256,
    createdAt: r.created_at.toISOString(),
  };
}
