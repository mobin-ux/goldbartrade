import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type OrderView } from '@sharghi/contracts';
import { asRial, feeTomanDisplayFromRial, tomanToRial } from '@sharghi/money';
import { sql, type Selectable, type UpdateObject } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { ApiException, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { Database, InstrumentCode, JsonValue, OrderRejectReason, OrdersTable } from '../../../../db/types.js';
import type { CustomerContext } from '../../../customer-access/common/customer-context.js';
import { concurrentModification, iso, mapDomainErrors, okResult, refusal } from '../../../customer-access/common/results.js';
import { KycService } from '../../../customer-access/kyc-aml/application/kyc.service.js';
import { LedgerVerificationService } from '../../../money-core/ledger/application/ledger-verification.service.js';
import { LedgerService } from '../../../money-core/ledger/application/ledger.service.js';
import { freeLiquidity, segregationExcess } from '../../../money-core/ledger/domain/cash-position.js';
import { CoverageBreachError, type JournalLine } from '../../../money-core/ledger/domain/ledger.domain.js';
import { PricingService } from '../../../money-core/pricing/application/pricing.service.js';
import { canSettleBuy, lockTradeGuard, sellCapacity } from '../../../money-core/pricing/application/sell-capacity.js';
import type { SupervisoryTradeReport } from '../../../platform/adapters/ports.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { HandlerResult } from '../../../platform/idempotency/idempotency.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { SettingValueError, SettingsService } from '../../../platform/settings/settings.service.js';
import { CustomerWatchService } from '../../../customer-access/kyc-aml/application/customer-watch.service.js';
import { SupervisoryGateway, type SupervisoryVerdict } from '../../compliance-gateway/application/supervisory.gateway.js';
import { MarketService } from '../../market-calendar/application/market.service.js';
import { QuoteService } from '../../quotes/application/quote.service.js';
import { cashAfterSale, evaluateAutoApproval, type AutoApprovalDecision, type SaleCash } from '../domain/auto-approval.js';
import { COMPANY_RISK_PORT, type CompanyRiskPort } from './company-risk.port.js';
import {
  customerOutcomeReason,
  customerStatus,
  orderHumanCode,
  orderMachine,
  type OrderEvent,
} from '../domain/order.state-machine.js';

export type OrderRow = Selectable<OrdersTable>;
type OrderPatch = UpdateObject<Database, 'orders'>;

export type OrderActor = { type: 'customer'; id: string } | { type: 'staff'; id: string } | { type: 'system' };

/** Computed before the submit transaction (see `prepareSubmit`). */
export interface SubmitPreparation {
  orderId: string;
  supervision: SupervisoryVerdict;
}

const HUMAN_CODE_ATTEMPTS = 3;
const NO_META: RequestMeta = { ip: null, userAgent: null };

const METAL: Record<InstrumentCode, { unit: 'XAU750_MG' | 'EMAMI_PC'; position: 'trading_position_xau' | 'trading_position_emami' }> = {
  GOLD_750: { unit: 'XAU750_MG', position: 'trading_position_xau' },
  EMAMI_COIN: { unit: 'EMAMI_PC', position: 'trading_position_emami' },
};

/** The hold an open order keeps: BUY reserves the Rial total, SELL reserves the metal. */
export function holdOf(o: Pick<OrderRow, 'side' | 'instrument_code' | 'total_irr' | 'quantity'>): { unit: 'IRR' | 'XAU750_MG' | 'EMAMI_PC'; amount: bigint } {
  return o.side === 'BUY' ? { unit: 'IRR', amount: o.total_irr } : { unit: METAL[o.instrument_code].unit, amount: o.quantity };
}

export function supervisoryReport(o: OrderRow): SupervisoryTradeReport {
  return { orderId: o.id, customerId: o.customer_id, instrument: o.instrument_code, side: o.side, quantity: o.quantity, totalIrr: o.total_irr };
}

export function orderView(o: OrderRow, now: Date): OrderView {
  return {
    id: o.id,
    humanCode: o.human_code,
    instrument: o.instrument_code,
    side: o.side,
    status: customerStatus(o.state),
    outcomeReason: customerOutcomeReason(o.state, o.reject_reason_code),
    priceToman: o.locked_price_toman.toString(),
    feePpm: o.fee_ppm.toString(),
    quantity: o.quantity.toString(),
    notionalIrr: o.notional_irr.toString(),
    feeIrr: o.fee_irr.toString(),
    feeToman: feeTomanDisplayFromRial(asRial(o.fee_irr)).toString(),
    totalIrr: o.total_irr.toString(),
    reviewDeadline: o.review_deadline.toISOString(),
    createdAt: o.created_at.toISOString(),
    decidedAt: iso(o.decided_at),
    now: now.toISOString(),
  };
}

function floorSetting(raw: JsonValue, field: string): bigint {
  const v = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw[field] : undefined;
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) {
    throw new SettingValueError(`treasury.floors.${field}`, 'integer');
  }
  return BigInt(v);
}

/**
 * Order management (Phase 3 slice 3). Submit consumes a live quote, reserves the customer's side
 * of the trade on the ledger and either completes it at once (every auto-approval gate green) or
 * queues it for the desk. The quote is the only input: no client figure is ever trusted.
 */
@Injectable()
export class OrderService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(QuoteService) private readonly quotes: QuoteService,
    @Inject(MarketService) private readonly market: MarketService,
    @Inject(PricingService) private readonly pricing: PricingService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(KycService) private readonly kyc: KycService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(SupervisoryGateway) private readonly supervisory: SupervisoryGateway,
    @Inject(CustomerWatchService) private readonly watch: CustomerWatchService,
    @Inject(COMPANY_RISK_PORT) private readonly companyRisk: CompanyRiskPort,
    @Inject(LedgerVerificationService) private readonly ledgerChecks: LedgerVerificationService,
  ) {}

  // -------------------------------------------------------------------------
  // Customer: submit
  // -------------------------------------------------------------------------
  /**
   * Before the submit transaction: allocate the order id and, when supervisory reporting is on,
   * run the supervisory check for the quoted trade (an adapter call, so never inside the money
   * transaction). The verdict is only used if the order auto-approves.
   */
  async prepareSubmit(customerId: string, quoteId: string): Promise<SubmitPreparation> {
    const orderId = uuidv7();
    const q = await this.db
      .selectFrom('quotes')
      .select(['instrument_code', 'side', 'quantity', 'total_irr'])
      .where('id', '=', quoteId)
      .where('customer_id', '=', customerId)
      .where('consumed_order_id', 'is', null)
      .executeTakeFirst();
    if (!q) return { orderId, supervision: 'NOT_CHECKED' };
    const supervision = await this.supervisory.check({
      orderId,
      customerId,
      instrument: q.instrument_code,
      side: q.side,
      quantity: q.quantity,
      totalIrr: q.total_irr,
    });
    return { orderId, supervision };
  }

  async submit(trx: Db, customer: CustomerContext, quoteId: string, meta: RequestMeta, prep?: SubmitPreparation): Promise<HandlerResult> {
    // One submit per customer at a time, so the daily-limit sum and the balance check are stable.
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`order-submit:${customer.id}`}, 0))`.execute(trx);

    const live = await this.quotes.requireLive(trx, quoteId, customer.id);
    if (!live.ok) return refusal(live.status, live.code, live.message);
    const q = live.value;

    if (customer.status !== 'ACTIVE') {
      return refusal(403, ErrorCode.CUSTOMER_RESTRICTED, 'Account is restricted');
    }
    const tradable = await this.market.checkTradable(trx, q.instrument, q.side);
    if (!tradable.ok) return refusal(tradable.status, tradable.code, tradable.message);

    const limits = await this.checkKycLimits(trx, customer.id, q.instrument, q.side, q.quantity, q.totalIrr);
    if (limits) return limits;

    const hold = holdOf({ side: q.side, instrument_code: q.instrument, total_irr: q.totalIrr, quantity: q.quantity });
    const availableId = await this.ledger.getCustomerAccountId(customer.id, 'available', hold.unit, trx);
    if ((await this.ledger.getBalance(availableId, trx)) < hold.amount) {
      return refusal(422, ErrorCode.INSUFFICIENT_FUNDS, 'Insufficient available balance');
    }

    return mapDomainErrors(async () => {
      // Gates first (under the capacity lock); this order's metal counts as an open BUY.
      await lockTradeGuard(trx, q.instrument, q.side);
      const decision = await this.evaluateGates(trx, {
        instrument: q.instrument,
        side: q.side,
        quantity: q.quantity,
        totalIrr: q.totalIrr,
        referenceMid: q.referenceMidToman,
        sessionOrderCapMg: tradable.value.orderCapMg === null ? null : BigInt(tradable.value.orderCapMg),
        alreadyCounted: false,
        customerWatched: await this.watch.isWatched(customer.id, trx),
      });
      // P6-59: no one at the desk could settle this, so say so now instead of holding the customer's
      // money or metal until the deadline. One answer for both sides: it never tells what is short.
      if (!decision.coverable) {
        return refusal(409, ErrorCode.INSUFFICIENT_CAPACITY, 'The company cannot cover this order right now');
      }

      const windowSeconds = await this.settings.getInt('trading.desk_review_window_seconds', trx);
      let order: OrderRow | undefined;
      for (let attempt = 0; attempt < HUMAN_CODE_ATTEMPTS && !order; attempt += 1) {
        // The prepared id is the one the supervisory check saw; a code collision draws a new one.
        const id = attempt === 0 && prep ? prep.orderId : uuidv7();
        order = await trx
          .insertInto('orders')
          .values({
            id,
            human_code: orderHumanCode(id),
            customer_id: customer.id,
            quote_id: q.id,
            instrument_code: q.instrument,
            side: q.side,
            state: 'PENDING_REVIEW',
            quantity: q.quantity,
            locked_price_toman: q.lockedPriceToman,
            reference_mid_toman: q.referenceMidToman,
            fee_ppm: q.feePpm,
            notional_irr: q.notionalIrr,
            fee_irr: q.feeIrr,
            total_irr: q.totalIrr,
            review_deadline: sql<Date>`now() + make_interval(secs => ${windowSeconds})`,
            risk_flags: JSON.stringify(decision.flags),
          })
          .onConflict((oc) => oc.column('human_code').doNothing())
          .returningAll()
          .executeTakeFirst();
      }
      if (!order) {
        throw new ApiException(503, ErrorCode.SERVICE_UNAVAILABLE, 'Could not allocate an order code; retry');
      }
      await this.quotes.markConsumed(trx, q.id, order.id);
      const actor: OrderActor = { type: 'customer', id: customer.id };
      const holdJournal = await this.ledger.transferHold(
        {
          idempotencyKey: uuidv7(),
          customerId: customer.id,
          unit: hold.unit,
          amount: hold.amount,
          reason: 'order',
          direction: 'hold',
          causation: { type: 'order', id: order.id },
          actor,
        },
        trx,
      );
      await this.appendEvent(trx, order.id, 'quote_locked', actor, { quoteId: q.id, quoteCode: q.humanCode });
      await this.appendEvent(trx, order.id, 'reserved', actor, { unit: hold.unit, amount: hold.amount.toString(), journalId: holdJournal.journalId });
      await this.audit.append(
        {
          actorType: 'customer',
          actorId: customer.id,
          action: 'order.submitted',
          entityType: 'order',
          entityId: order.id,
          after: { state: order.state, instrument: order.instrument_code, side: order.side, quantity: order.quantity.toString(), totalIrr: order.total_irr.toString() },
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
        trx,
      );

      if (decision.approve) {
        const approving = await this.transition(trx, order, 'autoApprove', { auto_approved: true }, { type: 'system' });
        const supervision = prep && prep.orderId === order.id ? prep.supervision : 'NOT_CHECKED';
        order = await this.completeTrade(trx, approving, { type: 'system' }, NO_META, supervision);
      } else {
        await this.appendEvent(trx, order.id, 'queued', { type: 'system' }, { riskFlags: decision.flags });
        await this.outbox.enqueue(
          { type: 'order.queued', aggregateType: 'order', aggregateId: order.id, payload: this.eventPayload(order) },
          trx,
        );
      }
      return okResult(201, { order: orderView(order, await this.pricing.dbNow(trx)) });
    });
  }

  /** KYC tier limits (brief §11 / §17): order size (gold) and the Tehran-day BUY total. */
  private async checkKycLimits(
    trx: Db,
    customerId: string,
    instrument: InstrumentCode,
    side: 'BUY' | 'SELL',
    quantity: bigint,
    totalIrr: bigint,
  ): Promise<HandlerResult | null> {
    const [level, tiers] = await Promise.all([this.kyc.getLevel(customerId, trx), this.kyc.getTiers(trx)]);
    const tier = tiers[level];
    if (!tier) {
      return refusal(403, ErrorCode.KYC_LEVEL_REQUIRED, 'Your verification level does not allow trading');
    }
    if (instrument === 'GOLD_750') {
      if (tier.maxOrderMg === null || !Number.isSafeInteger(tier.maxOrderMg)) {
        return refusal(403, ErrorCode.KYC_LEVEL_REQUIRED, 'Your verification level does not allow trading');
      }
      if (quantity > BigInt(tier.maxOrderMg)) {
        return refusal(422, ErrorCode.LIMIT_EXCEEDED, 'Order is above the size allowed for your verification level');
      }
    }
    if (side === 'BUY') {
      if (tier.dailyBuyToman === null || !Number.isSafeInteger(tier.dailyBuyToman)) {
        return refusal(403, ErrorCode.KYC_LEVEL_REQUIRED, 'Your verification level does not allow buying');
      }
      const today = await trx
        .selectFrom('orders')
        .select(sql<string>`COALESCE(SUM(total_irr), 0)::text`.as('total'))
        .where('customer_id', '=', customerId)
        .where('side', '=', 'BUY')
        .where('state', 'not in', ['REJECTED', 'EXPIRED', 'FAILED'])
        .where('created_at', '>=', sql<Date>`date_trunc('day', now() AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'Asia/Tehran'`)
        .executeTakeFirstOrThrow();
      if (BigInt(today.total) + totalIrr > tomanToRial(BigInt(tier.dailyBuyToman))) {
        return refusal(422, ErrorCode.LIMIT_EXCEEDED, 'Daily buy limit exceeded');
      }
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // Gates and market inputs (also used by the desk and the expiry sweeper)
  // -------------------------------------------------------------------------

  /**
   * Auto-approval gates. Call after `lockTradeGuard`. `alreadyCounted` = the order row exists
   * in an open state, so its metal is already inside `sellCapacity`.
   */
  async evaluateGates(
    trx: Db,
    o: {
      instrument: InstrumentCode;
      side: 'BUY' | 'SELL';
      quantity: bigint;
      totalIrr: bigint;
      referenceMid: bigint;
      sessionOrderCapMg: bigint | null;
      alreadyCounted: boolean;
      customerWatched: boolean;
    },
  ): Promise<AutoApprovalDecision & { coverable: boolean }> {
    const [capMg, capCoins, tolerance, cash, floors, currentMid, capacity, countOpenDiff, ledgerOpenDiff, exposure] = await Promise.all([
      this.settings.getBigInt('trading.auto_approval_cap_mg', trx),
      this.settings.getBigInt('trading.auto_approval_cap_coins', trx),
      this.settings.getBigInt('trading.price_tolerance_ppm', trx),
      this.saleCash(trx),
      this.settings.getJson('treasury.floors', trx),
      this.currentMid(trx, o.instrument),
      sellCapacity(trx, o.instrument),
      this.companyRisk.hasOpenCountDiff(trx),
      this.ledgerChecks.hasOpenFinding(trx),
      this.companyRisk.exposureStatus(trx),
    ]);
    const ownBuy = o.side === 'BUY' && !o.alreadyCounted ? o.quantity : 0n;
    const decision = evaluateAutoApproval({
      instrument: o.instrument,
      side: o.side,
      quantity: o.quantity,
      totalIrr: o.totalIrr,
      autoCapMg: capMg,
      autoCapCoins: capCoins,
      sessionOrderCapMg: o.sessionOrderCapMg,
      tolerancePpm: tolerance,
      referenceMid: o.referenceMid,
      currentMid,
      capacity: capacity.capacity - ownBuy,
      minCompanyGoldMg: floorSetting(floors, 'minCompanyGoldMg'),
      freeLiquidityIrr: cash.freeLiquidityIrr,
      liquidityFloorIrr: cash.floorIrr,
      customerWatched: o.customerWatched,
      countOpenDiff,
      ledgerOpenDiff,
      exposureBreached: exposure.breached,
    });
    const coverable = o.side === 'BUY' ? canSettleBuy(capacity, o.quantity) : cashAfterSale(cash, o.totalIrr) !== 'SHORT';
    return { ...decision, coverable };
  }

  /** The cash behind customers' sales and its floor (`treasury.floors.freeLiquidityToman`, in Rial). */
  async saleCash(trx: Db): Promise<SaleCash> {
    const [position, floors] = await Promise.all([this.ledger.cashPosition(trx), this.settings.getJson('treasury.floors', trx)]);
    return {
      freeLiquidityIrr: freeLiquidity(position),
      customerFundsExcessIrr: segregationExcess(position),
      floorIrr: tomanToRial(floorSetting(floors, 'freeLiquidityToman')),
    };
  }

  /** Latest known market mid: the newer of the last feed tick and the last published price. */
  async currentMid(trx: Db, instrument: InstrumentCode): Promise<bigint | null> {
    const [tick, [published]] = await Promise.all([this.pricing.latestTick(instrument, trx), this.pricing.getLatestPublished(instrument, trx)]);
    if (tick && (!published || tick.observedAt.getTime() > published.publishedAt.getTime())) return tick.midToman;
    return published?.midToman ?? null;
  }

  /**
   * Free company cash for SELL (P5-1, replaces the Phase 3 proxy P3-31): the operating bank less
   * what it owes the customer-funds account and less hedge cash still payable.
   */
  async freeLiquidityIrr(trx: Db): Promise<bigint> {
    return freeLiquidity(await this.ledger.cashPosition(trx));
  }

  // -------------------------------------------------------------------------
  // Settlement and release (shared by auto-approve, desk and sweeper)
  // -------------------------------------------------------------------------

  /**
   * APPROVING → COMPLETED: posts the settlement journal from the reserved account in the same
   * transaction. Re-checks capacity under the capacity guard and throws (rolling everything back)
   * if a BUY would oversell the vault or a SELL would spend cash the company does not have; callers pre-check to answer with a clean refusal.
   *
   * Supervisory gate (P3-8), before any journal: with `trading.supervisory_enabled` on, anything
   * but an `OK` verdict (checked by the caller before the transaction) parks the order in
   * MANUAL_REVIEW with its hold untouched, and the escalated row is returned instead.
   */
  async completeTrade(
    trx: Db,
    order: OrderRow,
    actor: OrderActor,
    meta: RequestMeta = NO_META,
    supervision: SupervisoryVerdict = 'NOT_CHECKED',
  ): Promise<OrderRow> {
    if (order.state !== 'APPROVING') {
      orderMachine.next(order.state, 'complete');
    }
    if (supervision !== 'OK' && (await this.supervisory.enabled(trx))) {
      const escalated = await this.transition(trx, order, 'escalate', { auto_approved: false }, actor, { reason: 'supervisory_unconfirmed', supervision }, meta);
      await this.outbox.enqueue(
        { type: 'order.manual_review', aggregateType: 'order', aggregateId: order.id, payload: this.eventPayload(escalated) },
        trx,
      );
      return escalated;
    }
    await lockTradeGuard(trx, order.instrument_code, order.side);
    if (order.side === 'BUY' && !canSettleBuy(await sellCapacity(trx, order.instrument_code), order.quantity)) {
      throw new ApiException(409, ErrorCode.INSUFFICIENT_CAPACITY, 'Not enough company inventory to complete this order');
    }
    if (order.side === 'SELL' && cashAfterSale(await this.saleCash(trx), order.total_irr) === 'SHORT') {
      throw new ApiException(409, ErrorCode.FREE_LIQUIDITY_INSUFFICIENT, 'Not enough free company cash to pay for this order');
    }
    const lines = await this.settlementLines(trx, order);
    let journalId: string;
    try {
      const posted = await this.ledger.postJournal(
        {
          idempotencyKey: uuidv7(),
          type: order.side === 'BUY' ? 'ORDER_BUY_COMPLETED' : 'ORDER_SELL_COMPLETED',
          causation: { type: 'order', id: order.id },
          actor,
          lines,
          enforceCoverage: order.side === 'BUY',
        },
        trx,
      );
      journalId = posted.journalId;
    } catch (err) {
      if (err instanceof CoverageBreachError) {
        throw new ApiException(409, ErrorCode.INSUFFICIENT_CAPACITY, 'Not enough company inventory to complete this order');
      }
      throw err;
    }
    const completed = await this.transition(
      trx,
      order,
      'complete',
      { journal_id: journalId, decided_at: sql<Date>`now()`, decided_by: actor.type === 'staff' ? actor.id : null },
      actor,
      { journalId },
      meta,
    );
    await this.outbox.enqueue({ type: 'order.completed', aggregateType: 'order', aggregateId: order.id, payload: this.eventPayload(completed) }, trx);
    return completed;
  }

  /**
   * Settlement journal (brief §7). SELL is the golden journal (order 48217):
   *   Dr reserved metal / Cr trading position metal; Dr trading position IRR (notional) /
   *   Cr customer available IRR (net) + Cr fee revenue (fee).
   * BUY mirrors it: Dr reserved IRR (total) / Cr trading position IRR (notional) + Cr fee revenue;
   *   Dr trading position metal / Cr customer available metal.
   */
  private async settlementLines(trx: Db, o: OrderRow): Promise<JournalLine[]> {
    const metal = METAL[o.instrument_code];
    const [reservedIrr, availIrr, reservedMetal, availMetal, positionIrr, positionMetal, feeRevenue] = await Promise.all([
      this.ledger.getCustomerAccountId(o.customer_id, 'reserved_order', 'IRR', trx),
      this.ledger.getCustomerAccountId(o.customer_id, 'available', 'IRR', trx),
      this.ledger.getCustomerAccountId(o.customer_id, 'reserved_order', metal.unit, trx),
      this.ledger.getCustomerAccountId(o.customer_id, 'available', metal.unit, trx),
      this.ledger.getCompanyAccountId('trading_position_irr', 'IRR', trx),
      this.ledger.getCompanyAccountId(metal.position, metal.unit, trx),
      this.ledger.getCompanyAccountId('fee_revenue', 'IRR', trx),
    ]);
    const fee: JournalLine[] = o.fee_irr > 0n ? [{ accountId: feeRevenue, unit: 'IRR', side: 'credit', amount: o.fee_irr }] : [];
    if (o.side === 'SELL') {
      return [
        { accountId: reservedMetal, unit: metal.unit, side: 'debit', amount: o.quantity },
        { accountId: positionMetal, unit: metal.unit, side: 'credit', amount: o.quantity },
        { accountId: positionIrr, unit: 'IRR', side: 'debit', amount: o.notional_irr },
        { accountId: availIrr, unit: 'IRR', side: 'credit', amount: o.total_irr },
        ...fee,
      ];
    }
    return [
      { accountId: reservedIrr, unit: 'IRR', side: 'debit', amount: o.total_irr },
      { accountId: positionIrr, unit: 'IRR', side: 'credit', amount: o.notional_irr },
      ...fee,
      { accountId: positionMetal, unit: metal.unit, side: 'debit', amount: o.quantity },
      { accountId: availMetal, unit: metal.unit, side: 'credit', amount: o.quantity },
    ];
  }

  /** REJECTED: the full hold goes back to available in the same transaction. */
  async rejectOrder(
    trx: Db,
    order: OrderRow,
    reason: OrderRejectReason,
    note: string | null,
    actor: OrderActor,
    meta: RequestMeta = NO_META,
  ): Promise<OrderRow> {
    const journalId = await this.releaseHold(trx, order, actor);
    const rejected = await this.transition(
      trx,
      order,
      'reject',
      { reject_reason_code: reason, reject_note: note, decided_at: sql<Date>`now()`, decided_by: actor.type === 'staff' ? actor.id : null },
      actor,
      { reason, releaseJournalId: journalId },
      meta,
    );
    await this.outbox.enqueue({ type: 'order.rejected', aggregateType: 'order', aggregateId: order.id, payload: this.eventPayload(rejected) }, trx);
    return rejected;
  }

  /** EXPIRED (review deadline passed, `auto_reject`): release the hold. */
  async expireOrder(trx: Db, order: OrderRow): Promise<OrderRow> {
    const actor: OrderActor = { type: 'system' };
    const journalId = await this.releaseHold(trx, order, actor);
    const expired = await this.transition(trx, order, 'expire', { decided_at: sql<Date>`now()` }, actor, { releaseJournalId: journalId });
    await this.outbox.enqueue({ type: 'order.expired', aggregateType: 'order', aggregateId: order.id, payload: this.eventPayload(expired) }, trx);
    return expired;
  }

  /** MANUAL_REVIEW (expiry action `manual_review`): the hold stays until a desk decision. */
  async escalate(trx: Db, order: OrderRow, reason: string): Promise<OrderRow> {
    const escalated = await this.transition(trx, order, 'escalate', {}, { type: 'system' }, { reason });
    await this.outbox.enqueue({ type: 'order.manual_review', aggregateType: 'order', aggregateId: order.id, payload: this.eventPayload(escalated) }, trx);
    return escalated;
  }

  private async releaseHold(trx: Db, order: OrderRow, actor: OrderActor): Promise<string> {
    const hold = holdOf(order);
    const posted = await this.ledger.transferHold(
      {
        idempotencyKey: uuidv7(),
        customerId: order.customer_id,
        unit: hold.unit,
        amount: hold.amount,
        reason: 'order',
        direction: 'release',
        causation: { type: 'order', id: order.id },
        actor,
      },
      trx,
    );
    return posted.journalId;
  }

  // -------------------------------------------------------------------------
  // Rows, transitions, timeline
  // -------------------------------------------------------------------------
  async lock(trx: Db, id: string, customerId?: string): Promise<OrderRow | undefined> {
    let q = trx.selectFrom('orders').selectAll().where('id', '=', id);
    if (customerId) q = q.where('customer_id', '=', customerId);
    return q.forUpdate().executeTakeFirst();
  }

  /** Guarded transition with optimistic `version`, timeline event and audit row. */
  async transition(
    trx: Db,
    order: OrderRow,
    event: OrderEvent,
    patch: OrderPatch,
    actor: OrderActor,
    data: Record<string, JsonValue> = {},
    meta: RequestMeta = NO_META,
  ): Promise<OrderRow> {
    const to = orderMachine.next(order.state, event);
    const updated = await trx
      .updateTable('orders')
      .set({ ...patch, state: to, version: order.version + 1, updated_at: sql<Date>`now()` })
      .where('id', '=', order.id)
      .where('state', '=', order.state)
      .where('version', '=', order.version)
      .returningAll()
      .executeTakeFirst();
    if (!updated) throw concurrentModification();
    await this.appendEvent(trx, order.id, event, actor, { from: order.state, to, ...data });
    await this.audit.append(
      {
        actorType: actor.type,
        actorId: actor.type === 'system' ? null : actor.id,
        action: `order.${event}`,
        entityType: 'order',
        entityId: order.id,
        before: { state: order.state, version: order.version },
        after: { state: to, version: updated.version, ...data },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return updated;
  }

  async appendEvent(trx: Db, orderId: string, kind: string, actor: OrderActor, data: Record<string, JsonValue>): Promise<void> {
    await trx
      .insertInto('order_events')
      .values({ order_id: orderId, kind, actor_type: actor.type, actor_id: actor.type === 'system' ? null : actor.id, data_json: JSON.stringify(data) })
      .execute();
  }

  /** Outbox payload: ids, amounts and the customer-safe outcome only (never the internal reason). */
  private eventPayload(o: OrderRow): JsonValue {
    return {
      customerId: o.customer_id,
      orderId: o.id,
      instrument: o.instrument_code,
      side: o.side,
      quantity: o.quantity.toString(),
      amountIrr: o.total_irr.toString(),
      state: customerStatus(o.state),
      reason: customerOutcomeReason(o.state, o.reject_reason_code),
    };
  }

  // -------------------------------------------------------------------------
  // Customer queries (always scoped by the session customer)
  // -------------------------------------------------------------------------
  async getForCustomer(customerId: string, id: string): Promise<OrderView | null> {
    const row = await this.db.selectFrom('orders').selectAll().where('id', '=', id).where('customer_id', '=', customerId).executeTakeFirst();
    return row ? orderView(row, await this.pricing.dbNow()) : null;
  }

  async listForCustomer(customerId: string): Promise<OrderView[]> {
    const [rows, now] = await Promise.all([
      this.db.selectFrom('orders').selectAll().where('customer_id', '=', customerId).orderBy('created_at', 'desc').limit(50).execute(),
      this.pricing.dbNow(),
    ]);
    return rows.map((r) => orderView(r, now));
  }
}
