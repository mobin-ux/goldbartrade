import { Inject, Injectable } from '@nestjs/common';
import { INSTRUMENT_CODES, type DashboardAlert, type HedgingOverview, type PriceSourceCode, type StaffDashboard, type StaffShell } from '@sharghi/contracts';
import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import { HedgeService } from '../../../company/hedging/application/hedge.service.js';
import { LedgerService } from '../../../money-core/ledger/application/ledger.service.js';
import { twoPersonRequired } from '../../../platform/approvals/application/two-person.js';
import { freeLiquidity, segregationShortfall } from '../../../money-core/ledger/domain/cash-position.js';
import { PricingService } from '../../../money-core/pricing/application/pricing.service.js';
import { sellCapacity } from '../../../money-core/pricing/application/sell-capacity.js';
import { MarketService } from '../../../trading/market-calendar/application/market.service.js';
import { FinanceService } from '../../accounting-reporting/application/finance.service.js';

const PPM = 1_000_000n;
const DEPOSIT_PENDING = ['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT', 'FIRST_APPROVED'] as const;
const WITHDRAWAL_PENDING = ['REQUESTED', 'ON_HOLD', 'READY', 'SECOND_APPROVAL'] as const;
/** At most this many unverified deposit cards are listed one by one. */
const UNVERIFIED_ALERTS = 5;

const iso = (d: Date | null | undefined): string | null => (d ? new Date(d).toISOString() : null);

/**
 * The complete AdminDashboard (P5-33; moved from the Phase 3 desk module, same route): queues needing
 * action, company positions, today at a glance, the gold price today and the alerts. Every figure is
 * read live from the ledger and the work tables; nothing is cached, estimated or stored.
 */
@Injectable()
export class DashboardService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(MarketService) private readonly market: MarketService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(HedgeService) private readonly hedging: HedgeService,
    @Inject(FinanceService) private readonly finance: FinanceService,
    @Inject(PricingService) private readonly pricing: PricingService,
  ) {}

  /**
   * What the admin shell shows on every page: who is signed in, the side menu's work counts, the
   * market state and the published prices. Read-only; every signed-in staff member may read it.
   */
  async shell(staff: { id: string; displayName: string; roleCode: string }): Promise<StaffShell> {
    const [queues, market, latest, now, window, role, twoPerson] = await Promise.all([
      this.queues(),
      this.market.getStatus(this.db),
      this.pricing.getLatestPublished(),
      this.pricing.dbNow(),
      this.pricing.stalenessSeconds(),
      this.db.selectFrom('roles').select('name_fa').where('code', '=', staff.roleCode).executeTakeFirst(),
      twoPersonRequired(this.db),
    ]);
    const order = new Map(INSTRUMENT_CODES.map((code, i) => [code, i]));
    return {
      staff: { id: staff.id, displayName: staff.displayName, roleNameFa: role?.name_fa ?? staff.roleCode },
      counts: {
        desk: queues.deskOpen + queues.manualReview,
        deposits: queues.depositsPending,
        withdrawals: queues.withdrawalsPending,
        kyc: queues.kycPending,
        approvals: queues.approvalsPending,
        delivery: queues.deliveriesNew,
        support: queues.ticketsOpen,
      },
      twoPersonRequired: twoPerson,
      market: { open: market.open, closesAt: market.closesAt, nextOpenAt: market.nextOpenAt },
      prices: [...latest]
        .sort((a, b) => (order.get(a.instrumentCode) ?? 0) - (order.get(b.instrumentCode) ?? 0))
        .map((row) => ({
          instrument: row.instrumentCode,
          customerBuyToman: row.customerBuyToman.toString(),
          customerSellToman: row.customerSellToman.toString(),
          stale: this.pricing.rowStale(row, now, window),
        })),
    };
  }

  async view(): Promise<StaffDashboard> {
    const db = this.db;
    const { rows } = await sql<{ today: string; starts: Date; now: Date }>`
      SELECT ((now() AT TIME ZONE 'Asia/Tehran')::date)::text AS today,
             ((now() AT TIME ZONE 'Asia/Tehran')::date)::timestamp AT TIME ZONE 'Asia/Tehran' AS starts,
             now() AS now`.execute(db);
    const { today, starts, now } = rows[0]!;

    const [queues, market, kills, capacities, cash, overview, placed, completed, deskSeconds, income, price, alerts] = await Promise.all([
      this.queues(),
      this.market.getStatus(db),
      this.market.activeKills(db),
      Promise.all(INSTRUMENT_CODES.map((i) => sellCapacity(db, i))),
      this.ledger.cashPosition(db),
      this.hedging.overview(db),
      db
        .selectFrom('orders')
        .select([
          sql<number>`count(*)::int`.as('orders'),
          sql<number>`count(*) FILTER (WHERE side = 'BUY')::int`.as('buys'),
          sql<number>`count(*) FILTER (WHERE side = 'SELL')::int`.as('sells'),
          sql<number>`count(*) FILTER (WHERE auto_approved)::int`.as('auto'),
          sql<number>`count(*) FILTER (WHERE state = 'REJECTED')::int`.as('rejected'),
          sql<number>`count(*) FILTER (WHERE state = 'EXPIRED')::int`.as('expired'),
        ])
        .where('created_at', '>=', starts)
        .executeTakeFirstOrThrow(),
      // completed today by the journal that completed them, reversed journals left out (P5-31)
      sql<{ n: number; value: bigint; buy_mg: bigint; sell_mg: bigint; coin_buys: bigint; coin_sells: bigint }>`
        SELECT count(*)::int AS n,
               COALESCE(SUM(o.total_irr), 0)::bigint AS value,
               COALESCE(SUM(o.quantity) FILTER (WHERE o.instrument_code = 'GOLD_750' AND o.side = 'BUY'), 0)::bigint AS buy_mg,
               COALESCE(SUM(o.quantity) FILTER (WHERE o.instrument_code = 'GOLD_750' AND o.side = 'SELL'), 0)::bigint AS sell_mg,
               COALESCE(SUM(o.quantity) FILTER (WHERE o.instrument_code = 'EMAMI_COIN' AND o.side = 'BUY'), 0)::bigint AS coin_buys,
               COALESCE(SUM(o.quantity) FILTER (WHERE o.instrument_code = 'EMAMI_COIN' AND o.side = 'SELL'), 0)::bigint AS coin_sells
          FROM orders o
          JOIN ledger_journals j ON j.id = o.journal_id
         WHERE o.state = 'COMPLETED' AND j.created_at >= ${starts}
           AND NOT EXISTS (SELECT 1 FROM ledger_journals r WHERE r.reverses_journal_id = j.id)`.execute(db),
      sql<{ s: number | null }>`
        SELECT round(avg(extract(epoch FROM decided_at - created_at)))::int AS s
          FROM orders
         WHERE NOT auto_approved AND decided_by IS NOT NULL AND decided_at >= ${starts}`.execute(db),
      this.finance.income(today, today),
      this.goldPrice(starts),
      this.alerts(today, starts),
    ]);

    const c = completed.rows[0]!;
    const shortfall = segregationShortfall(cash);
    const gold = overview.gold;
    const allAlerts: DashboardAlert[] = [
      ...(shortfall > 0n ? [{ code: 'SEGREGATION_SHORTFALL' as const, shortfallIrr: shortfall.toString() }] : []),
      ...(overview.breached
        ? [{ code: 'EXPOSURE_BREACHED' as const, reasons: overview.breachReasons, goldOpenMg: gold.open, goldBandMg: gold.band }]
        : []),
      ...alerts,
    ];
    // most serious first: money and records, then risk, then what waits on people
    const order = ['SEGREGATION_SHORTFALL', 'LEDGER_FINDINGS_OPEN', 'COUNT_DIFF_OPEN', 'EXPOSURE_BREACHED', 'DAY_NOT_CLOSED', 'DEPOSIT_CARD_UNVERIFIED', 'PRICE_SOURCE_FALLBACK', 'VAULT_COUNT_PENDING'];
    allAlerts.sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code));

    return {
      queues,
      market,
      kills: kills.map((k) => ({ scope: k.scope, instrument: k.instrument, side: k.side, reason: k.reason, setAt: k.setAt.toISOString() })),
      capacity: capacities.map((cap) => ({
        instrument: cap.instrument,
        unit: cap.unit,
        vault: cap.vault.toString(),
        customerLiabilities: cap.customerLiabilities.toString(),
        openBuyOrders: cap.openBuyOrders.toString(),
        capacity: cap.capacity.toString(),
        coveragePpm: cap.customerLiabilities > 0n ? ((cap.vault * PPM) / cap.customerLiabilities).toString() : null,
      })),
      positions: { gold: position(overview.gold), coins: position(overview.coins) },
      freeLiquidityIrr: freeLiquidity(cash).toString(),
      today: {
        date: today,
        orders: placed.orders,
        buys: placed.buys,
        sells: placed.sells,
        autoApproved: placed.auto,
        rejected: placed.rejected,
        expired: placed.expired,
        completed: c.n,
        completedValueIrr: c.value.toString(),
        customerBuyMg: c.buy_mg.toString(),
        customerSellMg: c.sell_mg.toString(),
        coinBuys: c.coin_buys.toString(),
        coinSells: c.coin_sells.toString(),
        spreadIrr: income.spreadIrr.toString(),
        commissionIrr: income.commissionIrr.toString(),
        avgDeskDecisionSeconds: deskSeconds.rows[0]?.s ?? null,
      },
      goldPrice: price,
      alerts: allAlerts,
      exposureBreached: overview.breached,
      exposureBreachReasons: overview.breachReasons,
      now: now.toISOString(),
    };
  }

  private async queues(): Promise<StaffDashboard['queues']> {
    const db = this.db;
    const [desk, manualReview, nearest, deposits, withdrawals, kyc, approvals, deliveries, tickets] = await Promise.all([
      db.selectFrom('orders').select(sql<number>`count(*)::int`.as('n')).where('state', 'in', ['PENDING_REVIEW', 'CLAIMED', 'APPROVING']).executeTakeFirstOrThrow(),
      db.selectFrom('orders').select(sql<number>`count(*)::int`.as('n')).where('state', '=', 'MANUAL_REVIEW').executeTakeFirstOrThrow(),
      db.selectFrom('orders').select(sql<Date | null>`min(review_deadline)`.as('d')).where('state', 'in', ['PENDING_REVIEW', 'CLAIMED']).executeTakeFirstOrThrow(),
      db
        .selectFrom('deposits')
        .select([sql<number>`count(*)::int`.as('n'), sql<bigint>`COALESCE(SUM(amount_irr), 0)::bigint`.as('irr')])
        .where('state', 'in', DEPOSIT_PENDING)
        .executeTakeFirstOrThrow(),
      db
        .selectFrom('withdrawals')
        .select([sql<number>`count(*)::int`.as('n'), sql<bigint>`COALESCE(SUM(amount_irr), 0)::bigint`.as('irr')])
        .where('state', 'in', WITHDRAWAL_PENDING)
        .executeTakeFirstOrThrow(),
      db
        .selectFrom('kyc_requests')
        .select([sql<number>`count(*)::int`.as('n'), sql<Date | null>`min(created_at)`.as('oldest')])
        .where('state', 'in', ['SUBMITTED', 'UNDER_REVIEW'])
        .executeTakeFirstOrThrow(),
      db
        .selectFrom('approval_requests')
        .select([sql<number>`count(*)::int`.as('n'), sql<Date | null>`min(created_at)`.as('oldest')])
        .where('state', '=', 'PENDING')
        .executeTakeFirstOrThrow(),
      db.selectFrom('deliveries').select(sql<number>`count(*)::int`.as('n')).where('status', '=', 'REQUESTED').executeTakeFirstOrThrow(),
      db
        .selectFrom('support_tickets')
        .select([sql<number>`count(*)::int`.as('n'), sql<number>`(count(*) FILTER (WHERE reply_due_at < now()))::int`.as('overdue')])
        .where('status', '=', 'OPEN')
        .executeTakeFirstOrThrow(),
    ]);
    return {
      deskOpen: desk.n,
      manualReview: manualReview.n,
      nearestDeadline: iso(nearest.d),
      depositsPending: deposits.n,
      depositsPendingIrr: deposits.irr.toString(),
      withdrawalsPending: withdrawals.n,
      withdrawalsPendingIrr: withdrawals.irr.toString(),
      kycPending: kyc.n,
      kycOldestAt: iso(kyc.oldest),
      approvalsPending: approvals.n,
      approvalsOldestAt: iso(approvals.oldest),
      deliveriesNew: deliveries.n,
      ticketsOpen: tickets.n,
      ticketsOverdue: tickets.overdue,
    };
  }

  /** The last published gold mid of each Tehran hour today, and the newest price whenever it was published. */
  private async goldPrice(starts: Date): Promise<StaffDashboard['goldPrice']> {
    const db = this.db;
    const [hourly, latest] = await Promise.all([
      sql<{ published_at: Date; mid_toman: bigint }>`
        SELECT DISTINCT ON (date_trunc('hour', published_at AT TIME ZONE 'Asia/Tehran')) published_at, mid_toman
          FROM published_prices
         WHERE instrument_code = 'GOLD_750' AND published_at >= ${starts}
         ORDER BY date_trunc('hour', published_at AT TIME ZONE 'Asia/Tehran'), published_at DESC`.execute(db),
      db
        .selectFrom('published_prices')
        .select(['mid_toman', 'customer_buy_toman', 'customer_sell_toman', 'source_code', 'published_at'])
        .where('instrument_code', '=', 'GOLD_750')
        .orderBy('published_at', 'desc')
        .limit(1)
        .executeTakeFirst(),
    ]);
    return {
      hourly: hourly.rows.map((r) => ({ at: r.published_at.toISOString(), midToman: r.mid_toman.toString() })),
      latest: latest
        ? {
            midToman: latest.mid_toman.toString(),
            customerBuyToman: latest.customer_buy_toman.toString(),
            customerSellToman: latest.customer_sell_toman.toString(),
            source: latest.source_code as PriceSourceCode,
            publishedAt: latest.published_at.toISOString(),
          }
        : null,
    };
  }

  /** Alerts read from records; segregation and exposure come from figures `view()` already has. */
  private async alerts(today: string, starts: Date): Promise<DashboardAlert[]> {
    const db = this.db;
    const [findings, countDiffs, unclosed, unverified, fallbacks, vault] = await Promise.all([
      db.selectFrom('ledger_check_findings').select(sql<number>`count(*)::int`.as('n')).where('state', '=', 'OPEN').executeTakeFirstOrThrow(),
      db.selectFrom('reconciliation_items').select(sql<number>`count(*)::int`.as('n')).where('kind', '=', 'COUNT_DIFF').where('state', '=', 'OPEN').executeTakeFirstOrThrow(),
      // P5-16: a day still not closed once noon of the next Tehran day has passed
      sql<{ d: string; n: number }>`
        SELECT business_date::text AS d, (count(*) OVER ())::int AS n
          FROM business_days
         WHERE state <> 'CLOSED'
           AND now() >= ((business_date + 1)::timestamp + interval '12 hours') AT TIME ZONE 'Asia/Tehran'
         ORDER BY business_date
         LIMIT 1`.execute(db),
      sql<{ id: string; tracking_number: string; amount_irr: bigint; name: string | null }>`
        SELECT d.id, d.tracking_number, d.amount_irr,
               NULLIF(trim(concat_ws(' ', p.first_name, p.last_name)), '') AS name
          FROM deposits d
          LEFT JOIN customer_profiles p ON p.customer_id = d.customer_id
         WHERE d.card_check = 'UNKNOWN' AND d.state IN ('SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT', 'FIRST_APPROVED')
         ORDER BY d.created_at
         LIMIT ${UNVERIFIED_ALERTS}`.execute(db),
      sql<{ source_code: PriceSourceCode; first: Date; last: Date; n: number }>`
        SELECT source_code, min(published_at) AS first, max(published_at) AS last, count(*)::int AS n
          FROM published_prices
         WHERE published_at >= ${starts} AND source_code <> 'PRIMARY'
         GROUP BY source_code
         ORDER BY source_code`.execute(db),
      sql<{ due: boolean }>`
        SELECT NOT EXISTS (SELECT 1 FROM market_special_days WHERE day = ${today}::date AND kind = 'HOLIDAY')
           AND NOT EXISTS (SELECT 1 FROM vault_counts WHERE scheduled_for = ${today}::date AND state = 'COMPLETED') AS due`.execute(db),
    ]);
    const out: DashboardAlert[] = [];
    if (findings.n > 0) out.push({ code: 'LEDGER_FINDINGS_OPEN', count: findings.n });
    if (countDiffs.n > 0) out.push({ code: 'COUNT_DIFF_OPEN', count: countDiffs.n });
    const day = unclosed.rows[0];
    if (day) out.push({ code: 'DAY_NOT_CLOSED', businessDate: day.d, days: day.n });
    for (const m of unverified.rows) {
      out.push({ code: 'DEPOSIT_CARD_UNVERIFIED', depositId: m.id, trackingNumber: m.tracking_number, customerName: m.name, amountIrr: m.amount_irr.toString() });
    }
    for (const f of fallbacks.rows) {
      out.push({ code: 'PRICE_SOURCE_FALLBACK', source: f.source_code, from: f.first.toISOString(), to: f.last.toISOString(), count: f.n });
    }
    if (vault.rows[0]?.due) out.push({ code: 'VAULT_COUNT_PENDING' });
    return out;
  }
}

function position(u: HedgingOverview['gold']): StaffDashboard['positions']['gold'] {
  return {
    companyOwned: (BigInt(u.vault) - BigInt(u.customerLiabilities)).toString(),
    open: u.open,
    target: u.target,
    band: u.band,
    inBand: u.inBand,
  };
}
