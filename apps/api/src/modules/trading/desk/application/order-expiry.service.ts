import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { withTransaction, type Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { OrderState } from '../../../../db/types.js';
import { canSettleBuy, lockTradeGuard, sellCapacity } from '../../../money-core/pricing/application/sell-capacity.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { SupervisoryGateway, type SupervisoryVerdict } from '../../compliance-gateway/application/supervisory.gateway.js';
import { OrderService, supervisoryReport, type OrderRow } from '../../oms/application/order.service.js';
import { cashAfterSale, needsOutOfTolerancePermission } from '../../oms/domain/auto-approval.js';
import { parseExpiryAction } from '../../oms/domain/order.state-machine.js';

export interface SweepResult {
  processed: number;
  failed: number;
}

const OVERDUE_STATES: OrderState[] = ['PENDING_REVIEW', 'CLAIMED'];

/**
 * Review-deadline sweeper (brief §9). Each overdue order is handled in its own transaction under
 * `FOR UPDATE SKIP LOCKED`, so it never waits on (or double-handles) an order a desk member is
 * approving right now: whichever transaction locks the row first decides it, the other sees the
 * final state. The deadline is the stored `review_deadline` against the database clock, so a
 * process restart mid-countdown changes nothing.
 */
@Injectable()
export class OrderExpiryService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(OrderService) private readonly orders: OrderService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(SupervisoryGateway) private readonly supervisory: SupervisoryGateway,
  ) {}

  /**
   * Each round peeks at the next overdue order without a lock, runs the supervisory check when the
   * expiry action may settle it (adapter call, outside any transaction), then decides it in its own
   * transaction after re-locking it with SKIP LOCKED. Rows a desk member holds are skipped.
   */
  async sweepOnce(limit = 50): Promise<SweepResult> {
    const failedIds: string[] = [];
    const skippedIds: string[] = [];
    let processed = 0;
    while (processed + failedIds.length < limit) {
      let peek = this.db
        .selectFrom('orders')
        .selectAll()
        .where('state', 'in', OVERDUE_STATES)
        .where('review_deadline', '<', sql<Date>`now()`)
        .orderBy('review_deadline', 'asc')
        .limit(1);
      const excluded = [...failedIds, ...skippedIds];
      if (excluded.length > 0) peek = peek.where('id', 'not in', excluded);
      const candidate = await peek.executeTakeFirst();
      if (!candidate) break;
      const action = parseExpiryAction(await this.settings.getJson('trading.expiry_action'));
      const supervision: SupervisoryVerdict =
        action === 'auto_approve_in_tolerance' ? await this.supervisory.check(supervisoryReport(candidate)) : 'NOT_CHECKED';
      try {
        const handled = await withTransaction(this.db, async (trx) => {
          const order = await trx
            .selectFrom('orders')
            .selectAll()
            .where('id', '=', candidate.id)
            .where('state', 'in', OVERDUE_STATES)
            .where('review_deadline', '<', sql<Date>`now()`)
            .forUpdate()
            .skipLocked()
            .executeTakeFirst();
          if (!order) return false;
          await this.apply(trx, order, supervision);
          return true;
        });
        if (handled) processed += 1;
        else skippedIds.push(candidate.id);
      } catch {
        failedIds.push(candidate.id);
      }
    }
    return { processed, failed: failedIds.length };
  }

  /** `trading.expiry_action` (P3-6): auto_reject (default) | auto_approve_in_tolerance | manual_review. */
  private async apply(trx: Db, order: OrderRow, supervision: SupervisoryVerdict): Promise<void> {
    const action = parseExpiryAction(await this.settings.getJson('trading.expiry_action', trx));
    if (action === 'manual_review') {
      await this.orders.escalate(trx, order, 'deadline');
      return;
    }
    if (action === 'auto_approve_in_tolerance' && (await this.mayAutoApprove(trx, order))) {
      const approving = await this.orders.transition(trx, order, 'autoApprove', { auto_approved: true }, { type: 'system' }, { reason: 'deadline_in_tolerance' });
      await this.orders.completeTrade(trx, approving, { type: 'system' }, undefined, supervision);
      return;
    }
    await this.orders.expireOrder(trx, order);
  }

  /** In tolerance, with enough metal (BUY) or free cash above its floor (SELL). Size caps do not apply. */
  private async mayAutoApprove(trx: Db, order: OrderRow): Promise<boolean> {
    const [mid, tolerance] = await Promise.all([
      this.orders.currentMid(trx, order.instrument_code),
      this.settings.getBigInt('trading.price_tolerance_ppm', trx),
    ]);
    if (needsOutOfTolerancePermission(order.side, order.reference_mid_toman, mid, tolerance)) return false;
    await lockTradeGuard(trx, order.instrument_code, order.side);
    if (order.side === 'SELL') return cashAfterSale(await this.orders.saleCash(trx), order.total_irr) === 'ABOVE_FLOOR';
    return canSettleBuy(await sellCapacity(trx, order.instrument_code), order.quantity);
  }
}
