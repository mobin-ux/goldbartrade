import { Inject, Injectable } from '@nestjs/common';
import { INSTRUMENT_CODES, type StaffDashboard } from '@sharghi/contracts';
import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import { sellCapacity } from '../../../money-core/pricing/application/sell-capacity.js';
import { MarketService } from '../../market-calendar/application/market.service.js';
import { COMPANY_RISK_PORT, type CompanyRiskPort } from '../../oms/application/company-risk.port.js';
import { OrderService } from '../../oms/application/order.service.js';

const PPM = 1_000_000n;

/**
 * AdminDashboard basics (Phase 3): queue counts across desks, market status and kills, and the
 * coverage / sell-capacity / liquidity strip. Every figure is read live from the ledger and the
 * work tables; nothing is cached or estimated.
 */
@Injectable()
export class DashboardService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(OrderService) private readonly orders: OrderService,
    @Inject(MarketService) private readonly market: MarketService,
    @Inject(COMPANY_RISK_PORT) private readonly companyRisk: CompanyRiskPort,
  ) {}

  private async count(query: Promise<{ n: string } | undefined>): Promise<number> {
    return Number((await query)?.n ?? '0');
  }

  async view(): Promise<StaffDashboard> {
    const db = this.db;
    const n = sql<string>`count(*)::text`.as('n');
    const [desk, manualReview, nearest, deposits, withdrawals, kyc, approvals, market, kills, capacities, liquidity, today, exposure, now] = await Promise.all([
      this.count(db.selectFrom('orders').select(n).where('state', 'in', ['PENDING_REVIEW', 'CLAIMED', 'APPROVING']).executeTakeFirst()),
      this.count(db.selectFrom('orders').select(n).where('state', '=', 'MANUAL_REVIEW').executeTakeFirst()),
      db.selectFrom('orders').select(sql<Date | null>`min(review_deadline)`.as('d')).where('state', 'in', ['PENDING_REVIEW', 'CLAIMED']).executeTakeFirst(),
      this.count(db.selectFrom('deposits').select(n).where('state', 'in', ['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT', 'FIRST_APPROVED']).executeTakeFirst()),
      this.count(db.selectFrom('withdrawals').select(n).where('state', 'in', ['REQUESTED', 'ON_HOLD', 'READY', 'SECOND_APPROVAL']).executeTakeFirst()),
      this.count(db.selectFrom('kyc_requests').select(n).where('state', 'in', ['SUBMITTED', 'UNDER_REVIEW']).executeTakeFirst()),
      this.count(db.selectFrom('approval_requests').select(n).where('state', '=', 'PENDING').executeTakeFirst()),
      this.market.getStatus(db),
      this.market.activeKills(db),
      Promise.all(INSTRUMENT_CODES.map((i) => sellCapacity(db, i))),
      this.orders.freeLiquidityIrr(db),
      db
        .selectFrom('orders')
        .select([
          n,
          sql<string>`count(*) FILTER (WHERE state = 'COMPLETED')::text`.as('completed'),
          sql<string>`COALESCE(SUM(total_irr) FILTER (WHERE state = 'COMPLETED'), 0)::text`.as('value'),
        ])
        .where('created_at', '>=', sql<Date>`date_trunc('day', now() AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'Asia/Tehran'`)
        .executeTakeFirstOrThrow(),
      this.companyRisk.exposureStatus(db),
      sql<{ now: Date }>`SELECT now() AS now`.execute(db),
    ]);
    return {
      queues: {
        deskOpen: desk,
        manualReview,
        nearestDeadline: nearest?.d ? new Date(nearest.d).toISOString() : null,
        depositsPending: deposits,
        withdrawalsPending: withdrawals,
        kycPending: kyc,
        approvalsPending: approvals,
      },
      market,
      kills: kills.map((k) => ({ scope: k.scope, instrument: k.instrument, side: k.side, reason: k.reason, setAt: k.setAt.toISOString() })),
      capacity: capacities.map((c) => ({
        instrument: c.instrument,
        unit: c.unit,
        vault: c.vault.toString(),
        customerLiabilities: c.customerLiabilities.toString(),
        openBuyOrders: c.openBuyOrders.toString(),
        capacity: c.capacity.toString(),
        coveragePpm: c.customerLiabilities > 0n ? ((c.vault * PPM) / c.customerLiabilities).toString() : null,
      })),
      freeLiquidityIrr: liquidity.toString(),
      today: { orders: Number(today.n), completed: Number(today.completed), completedValueIrr: today.value },
      exposureBreached: exposure.breached,
      exposureBreachReasons: exposure.breachReasons,
      now: now.rows[0]!.now.toISOString(),
    };
  }
}
