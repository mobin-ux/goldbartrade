import { Inject, Injectable } from '@nestjs/common';
import {
  REPORT_REJECTION_REASONS,
  REPORT_TOP_CUSTOMERS_LIMIT,
  type KycLevelCode,
  type ReportCustomerGrowthView,
  type ReportQuery,
  type ReportRejectionReason,
  type ReportRejectionsView,
  type ReportTopCustomersView,
  type ReportVolumeView,
} from '@sharghi/contracts';
import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';

/** Every calendar day from `from` to `to`, both included (YYYY-MM-DD). */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`); t <= end; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/**
 * Reports (P5-31): read-only analytics for AdminReports over whole Tehran days. Completed orders
 * count by the time their journal posted (as in finance, P5-28) and a reversed one is left out;
 * rejections count by the time the order was placed.
 */
@Injectable()
export class ReportsService {
  constructor(@Inject(KYSELY) private readonly db: Db) {}

  async volume(q: ReportQuery): Promise<ReportVolumeView> {
    const { starts, ends } = await this.bounds(q);
    const { rows } = await sql<{ d: string; buy_mg: bigint; sell_mg: bigint }>`
      SELECT to_char((j.created_at AT TIME ZONE 'Asia/Tehran')::date, 'YYYY-MM-DD') AS d,
             COALESCE(SUM(o.quantity) FILTER (WHERE o.side = 'BUY'), 0)::bigint AS buy_mg,
             COALESCE(SUM(o.quantity) FILTER (WHERE o.side = 'SELL'), 0)::bigint AS sell_mg
        FROM orders o
        JOIN ledger_journals j ON j.id = o.journal_id
       WHERE o.state = 'COMPLETED' AND o.instrument_code = 'GOLD_750'
         AND j.created_at >= ${starts} AND j.created_at < ${ends}
         AND NOT EXISTS (SELECT 1 FROM ledger_journals r WHERE r.reverses_journal_id = j.id)
       GROUP BY 1`.execute(this.db);
    const byDay = new Map(rows.map((r) => [r.d, r]));
    return {
      period: { from: q.from, to: q.to },
      days: daysBetween(q.from, q.to).map((date) => ({
        date,
        buyMg: (byDay.get(date)?.buy_mg ?? 0n).toString(),
        sellMg: (byDay.get(date)?.sell_mg ?? 0n).toString(),
      })),
    };
  }

  async rejections(q: ReportQuery): Promise<ReportRejectionsView> {
    const { starts, ends } = await this.bounds(q);
    const [grouped, placed] = await Promise.all([
      sql<{ reason: ReportRejectionReason; side: 'BUY' | 'SELL'; n: number }>`
        SELECT CASE WHEN state = 'EXPIRED' THEN 'EXPIRED' ELSE reject_reason_code END AS reason, side, count(*)::int AS n
          FROM orders
         WHERE state IN ('REJECTED', 'EXPIRED') AND created_at >= ${starts} AND created_at < ${ends}
         GROUP BY 1, 2`.execute(this.db),
      sql<{ n: number }>`SELECT count(*)::int AS n FROM orders WHERE created_at >= ${starts} AND created_at < ${ends}`.execute(this.db),
    ]);
    const count = (reason: ReportRejectionReason, side: 'BUY' | 'SELL'): number =>
      grouped.rows.find((r) => r.reason === reason && r.side === side)?.n ?? 0;
    return {
      period: { from: q.from, to: q.to },
      rows: REPORT_REJECTION_REASONS.map((reason) => ({ reason, buy: count(reason, 'BUY'), sell: count(reason, 'SELL') })),
      ordersPlaced: placed.rows[0]?.n ?? 0,
    };
  }

  async topCustomers(q: ReportQuery): Promise<ReportTopCustomersView> {
    const { starts, ends } = await this.bounds(q);
    const { rows } = await sql<{ customer_id: string; first_name: string | null; last_name: string | null; level: KycLevelCode; volume_irr: bigint; trades: number }>`
      SELECT o.customer_id, p.first_name, p.last_name, COALESCE(p.kyc_level, 'L0') AS level,
             SUM(o.notional_irr)::bigint AS volume_irr, count(*)::int AS trades
        FROM orders o
        JOIN ledger_journals j ON j.id = o.journal_id
        LEFT JOIN customer_profiles p ON p.customer_id = o.customer_id
       WHERE o.state = 'COMPLETED' AND j.created_at >= ${starts} AND j.created_at < ${ends}
         AND NOT EXISTS (SELECT 1 FROM ledger_journals r WHERE r.reverses_journal_id = j.id)
       GROUP BY o.customer_id, p.first_name, p.last_name, p.kyc_level
       ORDER BY volume_irr DESC, o.customer_id
       LIMIT ${REPORT_TOP_CUSTOMERS_LIMIT}`.execute(this.db);
    return {
      period: { from: q.from, to: q.to },
      customers: rows.map((r) => ({
        customerId: r.customer_id,
        name: [r.first_name, r.last_name].filter(Boolean).join(' ') || null,
        level: r.level,
        volumeIrr: r.volume_irr.toString(),
        trades: r.trades,
      })),
    };
  }

  async customerGrowth(q: ReportQuery): Promise<ReportCustomerGrowthView> {
    const { starts, ends } = await this.bounds(q);
    const [before, daily] = await Promise.all([
      sql<{ n: number }>`SELECT count(*)::int AS n FROM customers WHERE created_at < ${starts}`.execute(this.db),
      sql<{ d: string; n: number }>`
        SELECT to_char((created_at AT TIME ZONE 'Asia/Tehran')::date, 'YYYY-MM-DD') AS d, count(*)::int AS n
          FROM customers
         WHERE created_at >= ${starts} AND created_at < ${ends}
         GROUP BY 1`.execute(this.db),
    ]);
    const joined = new Map(daily.rows.map((r) => [r.d, r.n]));
    let total = before.rows[0]?.n ?? 0;
    return {
      period: { from: q.from, to: q.to },
      days: daysBetween(q.from, q.to).map((date) => {
        total += joined.get(date) ?? 0;
        return { date, total };
      }),
    };
  }

  /** The period as instants: from the start of `from` to the end of `to`, Tehran time. */
  private async bounds(q: ReportQuery): Promise<{ starts: Date; ends: Date }> {
    const { rows } = await sql<{ starts: Date; ends: Date }>`
      SELECT (${q.from}::date)::timestamp AT TIME ZONE 'Asia/Tehran' AS starts,
             (${q.to}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran' AS ends`.execute(this.db);
    return rows[0]!;
  }
}
