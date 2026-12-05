import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type QuoteView, type TradeTermsView } from '@sharghi/contracts';
import { asRial, feeTomanDisplayFromRial, type QuoteAmounts } from '@sharghi/money';
import { sql, type Selectable } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { ApiException, fail, type ServiceResult } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { InstrumentCode, QuoteInputMode, QuotesTable, TradeSide } from '../../../../db/types.js';
import { PricingService } from '../../../money-core/pricing/application/pricing.service.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';
import { MarketService } from '../../market-calendar/application/market.service.js';
import {
  computeQuoteAmounts,
  lockedPriceToman,
  meetsMinimums,
  QuoteInputError,
  quoteHumanCode,
  quoteStatusAt,
  type QuoteRequest,
} from '../domain/quote.domain.js';

const HUMAN_CODE_ATTEMPTS = 3;

export interface QuoteRecord {
  id: string;
  humanCode: string;
  customerId: string;
  instrument: InstrumentCode;
  side: TradeSide;
  inputMode: QuoteInputMode;
  lockedPriceToman: bigint;
  referenceMidToman: bigint;
  feePpm: bigint;
  calendarExtraPpm: bigint;
  quantity: bigint;
  notionalIrr: bigint;
  feeIrr: bigint;
  totalIrr: bigint;
  publishedPriceId: string | null;
  expiresAt: Date;
  consumedOrderId: string | null;
  createdAt: Date;
}

function toRecord(r: Selectable<QuotesTable>): QuoteRecord {
  return {
    id: r.id,
    humanCode: r.human_code,
    customerId: r.customer_id,
    instrument: r.instrument_code,
    side: r.side,
    inputMode: r.input_mode,
    lockedPriceToman: r.locked_price_toman,
    referenceMidToman: r.reference_mid_toman,
    feePpm: r.fee_ppm,
    calendarExtraPpm: r.calendar_extra_ppm,
    quantity: r.quantity,
    notionalIrr: r.notional_irr,
    feeIrr: r.fee_irr,
    totalIrr: r.total_irr,
    publishedPriceId: r.published_price_id,
    expiresAt: r.expires_at,
    consumedOrderId: r.consumed_order_id,
    createdAt: r.created_at,
  };
}

/** Customer view: every figure as an integer string; the reference mid and calendar extra stay internal. */
export function quoteView(q: QuoteRecord, now: Date): QuoteView {
  return {
    id: q.id,
    humanCode: q.humanCode,
    instrument: q.instrument,
    side: q.side,
    inputMode: q.inputMode,
    status: quoteStatusAt(q, now),
    priceToman: q.lockedPriceToman.toString(),
    feePpm: q.feePpm.toString(),
    quantity: q.quantity.toString(),
    notionalIrr: q.notionalIrr.toString(),
    feeIrr: q.feeIrr.toString(),
    feeToman: feeTomanDisplayFromRial(asRial(q.feeIrr)).toString(),
    totalIrr: q.totalIrr.toString(),
    expiresAt: q.expiresAt.toISOString(),
    createdAt: q.createdAt.toISOString(),
    now: now.toISOString(),
  };
}

/**
 * Quotes (Phase 3 slice 2). A quote locks the side price (calendar extra included), the fee and
 * every amount for `trading.quote_validity_seconds` against the database clock. Order submit
 * consumes a live quote exactly once via `requireLive` + `markConsumed` in its own transaction.
 */
@Injectable()
export class QuoteService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(PricingService) private readonly pricing: PricingService,
    @Inject(MarketService) private readonly market: MarketService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  async issue(trx: Db, customerId: string, req: QuoteRequest): Promise<ServiceResult<QuoteView>> {
    const tradable = await this.market.checkTradable(trx, req.instrument, req.side);
    if (!tradable.ok) {
      return tradable;
    }

    const [published] = await this.pricing.getLatestPublished(req.instrument, trx);
    const [now, stalenessSeconds] = await Promise.all([this.pricing.dbNow(trx), this.pricing.stalenessSeconds(trx)]);
    if (!published || this.pricing.rowStale(published, now, stalenessSeconds)) {
      return fail(409, ErrorCode.PRICE_STALE, `No fresh published price for ${req.instrument}`);
    }

    const instrument = await trx
      .selectFrom('instruments')
      .select(['price_step_toman', 'min_order', 'enabled'])
      .where('code', '=', req.instrument)
      .executeTakeFirst();
    if (!instrument || !instrument.enabled) {
      return fail(422, ErrorCode.VALIDATION, `Instrument ${req.instrument} is not enabled`);
    }

    const extraPpm = BigInt(tradable.value.extraSpreadPpm ?? '0');
    let price: bigint;
    let amounts: QuoteAmounts;
    try {
      price = lockedPriceToman(published, req.side, extraPpm, instrument.price_step_toman);
      amounts = computeQuoteAmounts(req, price, published.feePpm);
    } catch (err) {
      if (err instanceof QuoteInputError) {
        return fail(422, ErrorCode.VALIDATION, err.message);
      }
      throw err;
    }

    const [minNotionalToman, validitySeconds] = await Promise.all([
      this.settings.getBigInt('trading.min_notional_toman', trx),
      this.settings.getInt('trading.quote_validity_seconds', trx),
    ]);
    if (!meetsMinimums(amounts, instrument.min_order, minNotionalToman)) {
      return fail(
        422,
        ErrorCode.AMOUNT_BELOW_MINIMUM,
        `Minimum order is ${instrument.min_order} ${req.instrument === 'GOLD_750' ? 'mg' : 'coin(s)'} and ${minNotionalToman} Toman`,
      );
    }

    for (let attempt = 0; attempt < HUMAN_CODE_ATTEMPTS; attempt += 1) {
      const id = uuidv7();
      const row = await trx
        .insertInto('quotes')
        .values({
          id,
          human_code: quoteHumanCode(id),
          customer_id: customerId,
          instrument_code: req.instrument,
          side: req.side,
          locked_price_toman: price,
          reference_mid_toman: published.midToman,
          fee_ppm: published.feePpm,
          calendar_extra_ppm: extraPpm,
          quantity: amounts.quantity,
          notional_irr: amounts.grossIrr,
          fee_irr: amounts.feeIrr,
          total_irr: amounts.totalIrr,
          input_mode: req.inputMode,
          published_price_id: published.id,
          expires_at: sql<Date>`now() + make_interval(secs => ${validitySeconds})`,
        })
        .onConflict((oc) => oc.column('human_code').doNothing())
        .returningAll()
        .executeTakeFirst();
      if (row) {
        return { ok: true, value: quoteView(toRecord(row), now) };
      }
    }
    throw new ApiException(503, ErrorCode.SERVICE_UNAVAILABLE, 'Could not allocate a quote code; retry');
  }

  /**
   * Read-only terms for the order form preview: the price a quote would lock now, the fee and both
   * minimums. Null when the instrument has no published price or is not enabled. Issuing a quote
   * re-reads everything, so this never decides an amount.
   */
  async terms(instrument: InstrumentCode, side: TradeSide): Promise<TradeTermsView | null> {
    const [published] = await this.pricing.getLatestPublished(instrument, this.db);
    const row = await this.db
      .selectFrom('instruments')
      .select(['price_step_toman', 'min_order', 'enabled'])
      .where('code', '=', instrument)
      .executeTakeFirst();
    if (!published || !row || !row.enabled) {
      return null;
    }
    const [status, now, stalenessSeconds, minNotionalToman, validitySeconds, reviewSeconds] = await Promise.all([
      this.market.getStatus(this.db),
      this.pricing.dbNow(this.db),
      this.pricing.stalenessSeconds(this.db),
      this.settings.getBigInt('trading.min_notional_toman', this.db),
      this.settings.getInt('trading.quote_validity_seconds', this.db),
      this.settings.getInt('trading.desk_review_window_seconds', this.db),
    ]);
    const price = lockedPriceToman(published, side, BigInt(status.extraSpreadPpm ?? '0'), row.price_step_toman);
    return {
      instrument,
      side,
      priceToman: price.toString(),
      feePpm: published.feePpm.toString(),
      minQuantity: row.min_order.toString(),
      minNotionalToman: minNotionalToman.toString(),
      quoteValiditySeconds: validitySeconds,
      reviewWindowSeconds: reviewSeconds,
      stale: this.pricing.rowStale(published, now, stalenessSeconds),
      now: now.toISOString(),
    };
  }

  /** The customer's own quote (any status), or null. */
  async get(id: string, customerId: string, trx?: Db): Promise<QuoteView | null> {
    const db = trx ?? this.db;
    const row = await db.selectFrom('quotes').selectAll().where('id', '=', id).where('customer_id', '=', customerId).executeTakeFirst();
    if (!row) {
      return null;
    }
    return quoteView(toRecord(row), await this.pricing.dbNow(db));
  }

  /**
   * For order submit: locks the quote row and requires it to belong to `customerId`, be unused
   * and unexpired by the database clock.
   */
  async requireLive(trx: Db, quoteId: string, customerId: string): Promise<ServiceResult<QuoteRecord>> {
    const row = await trx
      .selectFrom('quotes')
      .selectAll()
      .select(sql<boolean>`expires_at > now()`.as('live'))
      .where('id', '=', quoteId)
      .where('customer_id', '=', customerId)
      .forUpdate()
      .executeTakeFirst();
    if (!row) {
      return fail(404, ErrorCode.NOT_FOUND, 'Quote not found');
    }
    if (row.consumed_order_id !== null) {
      return fail(409, ErrorCode.QUOTE_CONSUMED, 'Quote has already been used');
    }
    if (!row.live) {
      return fail(409, ErrorCode.QUOTE_EXPIRED, 'Quote has expired; request a new one');
    }
    return { ok: true, value: toRecord(row) };
  }

  /** Marks a quote consumed by `orderId`, once. Throws (rolling back the order) if already used. */
  async markConsumed(trx: Db, quoteId: string, orderId: string): Promise<void> {
    const updated = await trx
      .updateTable('quotes')
      .set({ consumed_order_id: orderId })
      .where('id', '=', quoteId)
      .where('consumed_order_id', 'is', null)
      .returning('id')
      .executeTakeFirst();
    if (!updated) {
      throw new ApiException(409, ErrorCode.QUOTE_CONSUMED, 'Quote has already been used');
    }
  }
}
