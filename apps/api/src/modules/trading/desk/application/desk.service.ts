import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, INSTRUMENT_CODES, type DeskOrderView, type DeskQueue, type PriceSourceCode } from '@sharghi/contracts';
import { adverseMovePpm } from '@sharghi/money';
import { sql } from 'kysely';
import type { RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { InstrumentCode, JsonValue, OrderRejectReason, OrderState } from '../../../../db/types.js';
import { mapDomainErrors, okResult, refusal } from '../../../customer-access/common/results.js';
import { canSettleBuy, lockTradeGuard, sellCapacity } from '../../../money-core/pricing/application/sell-capacity.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { SupervisoryGateway, type SupervisoryVerdict } from '../../compliance-gateway/application/supervisory.gateway.js';
import { COMPANY_RISK_PORT, type CompanyRiskPort } from '../../oms/application/company-risk.port.js';
import { OrderService, supervisoryReport, type OrderActor, type OrderRow } from '../../oms/application/order.service.js';
import { cashAfterSale, needsOutOfTolerancePermission } from '../../oms/domain/auto-approval.js';

export interface DeskStaff {
  id: string;
  roleCode: string;
  permissions: ReadonlySet<string>;
}

const OPEN_DESK_STATES: readonly OrderState[] = ['PENDING_REVIEW', 'CLAIMED', 'APPROVING', 'MANUAL_REVIEW'];
const DECIDED_STATES: readonly OrderState[] = ['COMPLETED', 'REJECTED', 'EXPIRED', 'FAILED'];

type DeskRow = OrderRow & {
  first_name: string | null;
  last_name: string | null;
  kyc_level: 'L0' | 'L1' | 'L2' | 'L3' | null;
  claimed_by_name: string | null;
  decided_by_name: string | null;
  customer_since: Date;
  customer_trades: number;
};

function flagsOf(raw: JsonValue): Record<string, string | boolean> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string | boolean> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' || typeof v === 'boolean') out[k] = v;
  }
  return out;
}

function deskView(r: DeskRow, mids: ReadonlyMap<InstrumentCode, bigint | null>, tolerancePpm: bigint): DeskOrderView {
  const mid = mids.get(r.instrument_code) ?? null;
  const name = [r.first_name, r.last_name].filter((p): p is string => !!p).join(' ');
  return {
    id: r.id,
    humanCode: r.human_code,
    customerId: r.customer_id,
    customerName: name === '' ? null : name,
    kycLevel: r.kyc_level ?? 'L0',
    instrument: r.instrument_code,
    side: r.side,
    state: r.state,
    quantity: r.quantity.toString(),
    priceToman: r.locked_price_toman.toString(),
    referenceMidToman: r.reference_mid_toman.toString(),
    feePpm: r.fee_ppm.toString(),
    notionalIrr: r.notional_irr.toString(),
    feeIrr: r.fee_irr.toString(),
    totalIrr: r.total_irr.toString(),
    reviewDeadline: r.review_deadline.toISOString(),
    claimedBy: r.claimed_by,
    claimedByName: r.claimed_by_name,
    claimedAt: r.claimed_at ? r.claimed_at.toISOString() : null,
    decidedBy: r.decided_by,
    rejectReasonCode: r.reject_reason_code,
    riskFlags: flagsOf(r.risk_flags),
    autoApproved: r.auto_approved,
    adverseMovePpm: mid === null ? null : adverseMovePpm(r.side, r.reference_mid_toman, mid).toString(),
    withinTolerance: mid === null ? null : !needsOutOfTolerancePermission(r.side, r.reference_mid_toman, mid, tolerancePpm),
    version: r.version,
    createdAt: r.created_at.toISOString(),
    decidedByName: r.decided_by_name,
    decidedAt: r.decided_at ? r.decided_at.toISOString() : null,
    customerTrades: r.customer_trades,
    customerSince: r.customer_since.toISOString(),
  };
}

/**
 * Trading desk (Phase 3 slice 4, brief §9). Orders above the auto-approval gates wait here,
 * sorted by deadline. Claiming locks the decision to one person and never extends the deadline;
 * only the claimant (or a general manager holding `decide_orders`) may approve or reject.
 */
@Injectable()
export class DeskService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(OrderService) private readonly orders: OrderService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(SupervisoryGateway) private readonly supervisory: SupervisoryGateway,
    @Inject(COMPANY_RISK_PORT) private readonly companyRisk: CompanyRiskPort,
  ) {}

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------
  private rows(db: Db) {
    return db
      .selectFrom('orders as o')
      .innerJoin('customers as c', 'c.id', 'o.customer_id')
      .leftJoin('customer_profiles as p', 'p.customer_id', 'o.customer_id')
      .leftJoin('staff_users as s', 's.id', 'o.claimed_by')
      .leftJoin('staff_users as d', 'd.id', 'o.decided_by')
      .selectAll('o')
      .select(['p.first_name', 'p.last_name', 'p.kyc_level', 's.display_name as claimed_by_name', 'd.display_name as decided_by_name', 'c.created_at as customer_since'])
      .select(
        sql<number>`(SELECT count(*)::int FROM orders h WHERE h.customer_id = o.customer_id AND h.state = 'COMPLETED')`.as('customer_trades'),
      );
  }

  private async mids(db: Db): Promise<Map<InstrumentCode, bigint | null>> {
    const entries = await Promise.all(INSTRUMENT_CODES.map(async (i) => [i, await this.orders.currentMid(db, i)] as const));
    return new Map(entries);
  }

  async view(db: Db, id: string): Promise<DeskOrderView | null> {
    const [row, mids, tolerance] = await Promise.all([
      this.rows(db).where('o.id', '=', id).executeTakeFirst(),
      this.mids(db),
      this.settings.getBigInt('trading.price_tolerance_ppm', db),
    ]);
    return row ? deskView(row, mids, tolerance) : null;
  }

  async queue(): Promise<DeskQueue> {
    const db = this.db;
    const [open, recent, mids, tolerance, capMg, capCoins, window, cash, capacities, exposure, supervisoryEnabled, goldMid, now] = await Promise.all([
      this.rows(db).where('o.state', 'in', OPEN_DESK_STATES).orderBy('o.review_deadline', 'asc').limit(200).execute(),
      this.rows(db).where('o.state', 'in', DECIDED_STATES).orderBy('o.updated_at', 'desc').limit(20).execute(),
      this.mids(db),
      this.settings.getBigInt('trading.price_tolerance_ppm', db),
      this.settings.getBigInt('trading.auto_approval_cap_mg', db),
      this.settings.getBigInt('trading.auto_approval_cap_coins', db),
      this.settings.getInt('trading.desk_review_window_seconds', db),
      this.orders.saleCash(db),
      Promise.all(INSTRUMENT_CODES.map((i) => sellCapacity(db, i))),
      this.companyRisk.exposureStatus(db),
      this.settings.getBool('trading.supervisory_enabled', db),
      db
        .selectFrom('published_prices')
        .select(['mid_toman', 'source_code', 'published_at'])
        .where('instrument_code', '=', 'GOLD_750')
        .orderBy('published_at', 'desc')
        .limit(1)
        .executeTakeFirst(),
      sql<{ now: Date }>`SELECT now() AS now`.execute(db),
    ]);
    return {
      orders: open.map((r) => deskView(r, mids, tolerance)),
      recent: recent.map((r) => deskView(r, mids, tolerance)),
      strip: {
        capacity: capacities.map((c) => ({
          instrument: c.instrument,
          unit: c.unit,
          vault: c.vault.toString(),
          customerLiabilities: c.customerLiabilities.toString(),
          openBuyOrders: c.openBuyOrders.toString(),
          capacity: c.capacity.toString(),
        })),
        freeLiquidityIrr: cash.freeLiquidityIrr.toString(),
        customerFundsExcessIrr: cash.customerFundsExcessIrr.toString(),
        liquidityFloorIrr: cash.floorIrr.toString(),
        priceTolerancePpm: tolerance.toString(),
        autoApprovalCapMg: capMg.toString(),
        autoApprovalCapCoins: capCoins.toString(),
        reviewWindowSeconds: window,
        exposureBreached: exposure.breached,
        goldMid: goldMid
          ? { midToman: goldMid.mid_toman.toString(), source: goldMid.source_code as PriceSourceCode, publishedAt: goldMid.published_at.toISOString() }
          : null,
        goldOpen: exposure.gold,
        supervisoryEnabled,
      },
      now: now.rows[0]!.now.toISOString(),
    };
  }

  // -------------------------------------------------------------------------
  // Commands
  // -------------------------------------------------------------------------
  private canDecide(staff: DeskStaff, o: OrderRow): boolean {
    if (o.state === 'MANUAL_REVIEW') return true;
    return o.claimed_by === staff.id || (staff.roleCode === 'GENERAL_MANAGER' && staff.permissions.has('decide_orders'));
  }

  private async deadlinePassed(trx: Db, o: OrderRow): Promise<boolean> {
    const { rows } = await sql<{ passed: boolean }>`SELECT ${o.review_deadline}::timestamptz <= now() AS passed`.execute(trx);
    return rows[0]?.passed === true;
  }

  private async answer(trx: Db, id: string): Promise<HandlerResult> {
    return okResult(200, { order: await this.view(trx, id) });
  }

  async claim(trx: Db, staff: DeskStaff, id: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const o = await this.orders.lock(trx, id);
      if (!o) return refusal(404, ErrorCode.NOT_FOUND, 'Order not found');
      if (o.state !== 'PENDING_REVIEW') {
        return refusal(409, ErrorCode.ILLEGAL_STATE, o.state === 'CLAIMED' ? 'Order is already claimed' : `Order is ${o.state}`);
      }
      if (await this.deadlinePassed(trx, o)) return refusal(409, ErrorCode.DEADLINE_PASSED, 'Review deadline has passed');
      await this.orders.transition(trx, o, 'claim', { claimed_by: staff.id, claimed_at: sql<Date>`now()` }, { type: 'staff', id: staff.id }, {}, meta);
      return this.answer(trx, id);
    });
  }

  async release(trx: Db, staff: DeskStaff, id: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const o = await this.orders.lock(trx, id);
      if (!o) return refusal(404, ErrorCode.NOT_FOUND, 'Order not found');
      if (o.state !== 'CLAIMED') return refusal(409, ErrorCode.ILLEGAL_STATE, `Order is ${o.state}`);
      if (!this.canDecide(staff, o)) return refusal(403, ErrorCode.NOT_CLAIMANT, 'Only the claimant may release this order');
      await this.orders.transition(trx, o, 'release', { claimed_by: null, claimed_at: null }, { type: 'staff', id: staff.id }, { releasedBy: staff.id }, meta);
      return this.answer(trx, id);
    });
  }

  async handover(trx: Db, staff: DeskStaff, id: string, toStaffId: string, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const o = await this.orders.lock(trx, id);
      if (!o) return refusal(404, ErrorCode.NOT_FOUND, 'Order not found');
      if (o.state !== 'CLAIMED') return refusal(409, ErrorCode.ILLEGAL_STATE, `Order is ${o.state}`);
      if (!this.canDecide(staff, o)) return refusal(403, ErrorCode.NOT_CLAIMANT, 'Only the claimant may hand this order over');
      if (toStaffId === o.claimed_by) return refusal(409, ErrorCode.ILLEGAL_STATE, 'Order is already with that person');
      const target = await trx
        .selectFrom('staff_users as s')
        .innerJoin('role_permissions as rp', 'rp.role_id', 's.role_id')
        .select('s.id')
        .where('s.id', '=', toStaffId)
        .where('s.status', '=', 'ACTIVE')
        .where('rp.permission_code', '=', 'decide_orders')
        .executeTakeFirst();
      if (!target) return refusal(422, ErrorCode.VALIDATION, 'Target staff member cannot decide orders');
      await this.orders.transition(
        trx,
        o,
        'handover',
        { claimed_by: toStaffId, claimed_at: sql<Date>`now()` },
        { type: 'staff', id: staff.id },
        { fromStaffId: o.claimed_by, toStaffId },
        meta,
      );
      return this.answer(trx, id);
    });
  }

  /** Before the approve transaction: the supervisory check (an adapter call) for a decidable order. */
  async prepareApprove(id: string): Promise<SupervisoryVerdict> {
    const o = await this.db.selectFrom('orders').selectAll().where('id', '=', id).executeTakeFirst();
    if (!o || (o.state !== 'CLAIMED' && o.state !== 'MANUAL_REVIEW')) return 'NOT_CHECKED';
    return this.supervisory.check(supervisoryReport(o));
  }

  async approve(trx: Db, staff: DeskStaff, id: string, meta: RequestMeta, supervision: SupervisoryVerdict = 'NOT_CHECKED'): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const o = await this.orders.lock(trx, id);
      if (!o) return refusal(404, ErrorCode.NOT_FOUND, 'Order not found');
      if (o.state !== 'CLAIMED' && o.state !== 'MANUAL_REVIEW') {
        return refusal(409, ErrorCode.ILLEGAL_STATE, o.state === 'PENDING_REVIEW' ? 'Claim the order first' : `Order is ${o.state}`);
      }
      if (!this.canDecide(staff, o)) return refusal(403, ErrorCode.NOT_CLAIMANT, 'Only the claimant may decide this order');
      if (o.state === 'CLAIMED' && (await this.deadlinePassed(trx, o))) {
        return refusal(409, ErrorCode.DEADLINE_PASSED, 'Review deadline has passed');
      }
      const [mid, tolerance] = await Promise.all([this.orders.currentMid(trx, o.instrument_code), this.settings.getBigInt('trading.price_tolerance_ppm', trx)]);
      const outOfTolerance = needsOutOfTolerancePermission(o.side, o.reference_mid_toman, mid, tolerance);
      if (outOfTolerance && !staff.permissions.has('approve_out_of_tolerance')) {
        return refusal(403, ErrorCode.OUT_OF_TOLERANCE, 'Price moved beyond tolerance: approve_out_of_tolerance permission required');
      }
      // Concurrent approvals of different orders serialise here; the loser re-reads balances after
      // the winner commits and is refused with its hold intact (the desk then rejects it).
      await lockTradeGuard(trx, o.instrument_code, o.side);
      const capacity = o.side === 'BUY' ? await sellCapacity(trx, o.instrument_code) : null;
      if (capacity && !canSettleBuy(capacity, o.quantity)) {
        return refusal(409, ErrorCode.INSUFFICIENT_CAPACITY, 'Not enough company inventory to complete this order');
      }
      const cash = o.side === 'SELL' ? await this.orders.saleCash(trx) : null;
      const after = cash === null ? 'ABOVE_FLOOR' : cashAfterSale(cash, o.total_irr);
      if (after === 'SHORT') {
        return refusal(409, ErrorCode.FREE_LIQUIDITY_INSUFFICIENT, 'Not enough free company cash to pay for this order');
      }
      if (after === 'BELOW_FLOOR' && !staff.permissions.has('approve_below_cash_floor')) {
        return refusal(403, ErrorCode.BELOW_CASH_FLOOR, 'Company cash would go below its floor: approve_below_cash_floor permission required');
      }
      const actor: OrderActor = { type: 'staff', id: staff.id };
      // what the desk saw when it decided (AdminOrderDetail "checks at approval")
      const approving = await this.orders.transition(
        trx,
        o,
        'approve',
        {},
        actor,
        {
          outOfTolerance,
          adverseMovePpm: mid === null ? null : adverseMovePpm(o.side, o.reference_mid_toman, mid).toString(),
          tolerancePpm: tolerance.toString(),
          capacity: capacity ? (capacity.vault - capacity.customerLiabilities).toString() : null,
          freeLiquidityIrr: cash === null ? null : cash.freeLiquidityIrr.toString(),
          belowCashFloor: after === 'BELOW_FLOOR',
        },
        meta,
      );
      await this.orders.completeTrade(trx, approving, actor, meta, supervision);
      return this.answer(trx, id);
    });
  }

  async reject(trx: Db, staff: DeskStaff, id: string, reason: OrderRejectReason, note: string | null, meta: RequestMeta): Promise<HandlerResult> {
    return mapDomainErrors(async () => {
      const o = await this.orders.lock(trx, id);
      if (!o) return refusal(404, ErrorCode.NOT_FOUND, 'Order not found');
      if (o.state !== 'CLAIMED' && o.state !== 'MANUAL_REVIEW') {
        return refusal(409, ErrorCode.ILLEGAL_STATE, o.state === 'PENDING_REVIEW' ? 'Claim the order first' : `Order is ${o.state}`);
      }
      if (!this.canDecide(staff, o)) return refusal(403, ErrorCode.NOT_CLAIMANT, 'Only the claimant may decide this order');
      await this.orders.rejectOrder(trx, o, reason, note, { type: 'staff', id: staff.id }, meta);
      return this.answer(trx, id);
    });
  }
}
