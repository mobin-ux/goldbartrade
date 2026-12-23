import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type PublishedPriceView, type StaffPublishedPrice, type StaffPricingView } from '@sharghi/contracts';
import { asPpm, isPriceSpike, publishCustomerPrices, type CustomerPrices } from '@sharghi/money';
import { sql } from 'kysely';
import { ApiException, fail, type RequestMeta, type ServiceResult } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { InstrumentCode, TradeSide } from '../../../../db/types.js';
import { PRICE_FEED_PORT, type PriceFeedPort } from '../../../platform/adapters/ports.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { SettingValueError, SettingsService } from '../../../platform/settings/settings.service.js';
import { sellCapacity } from './sell-capacity.js';

export const INSTRUMENTS: readonly InstrumentCode[] = ['GOLD_750', 'EMAMI_COIN'];
export type PriceSourceCode = 'PRIMARY' | 'BACKUP' | 'MANUAL';

/** Shared spread / fee keys; each instrument has its own `<key>.<instrument>` since 025 (UI-21). */
export const SPREAD_FEE_KEYS = {
  buySpreadPpm: 'pricing.buy_spread_ppm',
  sellSpreadPpm: 'pricing.sell_spread_ppm',
  feePpm: 'fees.commission_ppm',
} as const;
export type SpreadFeeField = keyof typeof SPREAD_FEE_KEYS;

export function instrumentKey(base: string, instrument: InstrumentCode): string {
  return `${base}.${instrument}`;
}

export interface SpreadFee {
  buySpreadPpm: bigint;
  sellSpreadPpm: bigint;
  feePpm: bigint;
}

/** Feed call timeout; `PRICE_FEED_TIMEOUT_MS` overrides the 5 s default (operational, not money). */
function feedTimeoutMs(): number {
  const raw = Number(process.env['PRICE_FEED_TIMEOUT_MS'] ?? '5000');
  return Number.isSafeInteger(raw) && raw > 0 ? raw : 5_000;
}

export interface PublishedPriceRow {
  id: string;
  instrumentCode: InstrumentCode;
  midToman: bigint;
  buySpreadPpm: bigint;
  sellSpreadPpm: bigint;
  feePpm: bigint;
  customerBuyToman: bigint;
  customerSellToman: bigint;
  source: PriceSourceCode;
  publishedAt: Date;
  expiresAt: Date | null;
}

export interface FeedObservation {
  instrument: InstrumentCode;
  midToman: bigint;
  observedAt: Date;
}

export interface TickRow {
  instrument: InstrumentCode;
  midToman: bigint;
  source: PriceSourceCode;
  observedAt: Date;
}

export type PricingActor = { type: 'staff'; id: string } | { type: 'system' };

export interface PublishInput {
  instrument: InstrumentCode;
  actor: PricingActor;
  /** Explicit mid (e.g. an approved manual price). Otherwise: active manual price, else latest fresh tick. */
  mid?: { midToman: bigint; source: PriceSourceCode; expiresAt: Date | null } | undefined;
  /** Internal only (never from an HTTP body): figures already approved in the calling transaction. */
  overrides?: { buySpreadPpm?: bigint; sellSpreadPpm?: bigint; feePpm?: bigint } | undefined;
  meta?: RequestMeta | undefined;
}

/** True when a price published at `publishedAt` is older than the staleness window at `now`. */
export function isStaleAt(publishedAt: Date, now: Date, stalenessSeconds: number): boolean {
  return now.getTime() - publishedAt.getTime() > stalenessSeconds * 1000;
}

interface PublishedDbRow {
  id: string;
  instrument_code: string;
  mid_toman: bigint;
  buy_spread_ppm: bigint;
  sell_spread_ppm: bigint;
  fee_ppm: bigint;
  customer_buy_toman: bigint;
  customer_sell_toman: bigint;
  source_code: string;
  published_at: Date;
  expires_at: Date | null;
}

function toRow(r: PublishedDbRow): PublishedPriceRow {
  return {
    id: r.id,
    instrumentCode: r.instrument_code as InstrumentCode,
    midToman: r.mid_toman,
    buySpreadPpm: r.buy_spread_ppm,
    sellSpreadPpm: r.sell_spread_ppm,
    feePpm: r.fee_ppm,
    customerBuyToman: r.customer_buy_toman,
    customerSellToman: r.customer_sell_toman,
    source: r.source_code as PriceSourceCode,
    publishedAt: r.published_at,
    expiresAt: r.expires_at,
  };
}

/**
 * Pricing (brief §7, money-core). Mid prices come from the price-feed port (outside any money
 * transaction) or an approved manual price; customer prices are computed only by
 * `@sharghi/money.publishCustomerPrices` and stored append-only in `published_prices`.
 */
@Injectable()
export class PricingService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PRICE_FEED_PORT) private readonly feed: PriceFeedPort,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  async dbNow(trx?: Db): Promise<Date> {
    const { rows } = await sql<{ now: Date }>`SELECT now() AS now`.execute(trx ?? this.db);
    return rows[0]!.now;
  }

  async stalenessSeconds(trx?: Db): Promise<number> {
    return this.settings.getInt('pricing.staleness_seconds', trx);
  }

  /** Staleness against the database clock and `pricing.staleness_seconds`. */
  async isStale(publishedAt: Date, trx?: Db): Promise<boolean> {
    const [now, window] = await Promise.all([this.dbNow(trx), this.stalenessSeconds(trx)]);
    return isStaleAt(publishedAt, now, window);
  }

  /** Latest published row per instrument (or for one instrument). */
  async getLatestPublished(instrument?: InstrumentCode, trx?: Db): Promise<PublishedPriceRow[]> {
    const { rows } = await sql<PublishedDbRow>`
      SELECT DISTINCT ON (instrument_code) *
        FROM published_prices
       WHERE ${instrument === undefined ? sql`true` : sql`instrument_code = ${instrument}`}
       ORDER BY instrument_code, published_at DESC, id DESC`.execute(trx ?? this.db);
    return rows.map(toRow);
  }

  /** Customer-facing single price for `side` (BUY = what the customer pays). */
  async getCustomerPriceView(instrument: InstrumentCode, side: TradeSide, trx?: Db): Promise<PublishedPriceView | null> {
    const db = trx ?? this.db;
    const [latest] = await this.getLatestPublished(instrument, db);
    if (!latest) {
      return null;
    }
    const [now, window] = await Promise.all([this.dbNow(db), this.stalenessSeconds(db)]);
    const prior = await db
      .selectFrom('published_prices')
      .select(['customer_buy_toman', 'customer_sell_toman'])
      .where('instrument_code', '=', instrument)
      .where('published_at', '<=', sql<Date>`now() - interval '24 hours'`)
      .orderBy('published_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    const price = side === 'BUY' ? latest.customerBuyToman : latest.customerSellToman;
    const priorPrice = prior ? (side === 'BUY' ? prior.customer_buy_toman : prior.customer_sell_toman) : null;
    return {
      instrument,
      side,
      priceToman: price.toString(),
      change24hToman: priorPrice === null ? null : (price - priorPrice).toString(),
      publishedAt: latest.publishedAt.toISOString(),
      stale: this.rowStale(latest, now, window),
    };
  }

  /** Calls the feed adapter. Never call inside a money transaction. */
  async fetchFeed(instrument: InstrumentCode): Promise<FeedObservation> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const obs = await Promise.race([
        this.feed.getMidTomanPerGram(instrument),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('price feed timeout')), feedTimeoutMs());
        }),
      ]);
      if (obs.midToman <= 0n) {
        throw new Error('price feed returned a non-positive mid');
      }
      return { instrument, midToman: obs.midToman, observedAt: obs.observedAt };
    } catch {
      throw new ApiException(503, ErrorCode.SERVICE_UNAVAILABLE, `Price feed unavailable for ${instrument}`);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async recordTick(trx: Db, obs: FeedObservation): Promise<TickRow> {
    const row = await trx
      .insertInto('price_ticks')
      .values({ instrument_code: obs.instrument, source_code: 'PRIMARY', mid_toman: obs.midToman, observed_at: obs.observedAt })
      .returning(['instrument_code', 'source_code', 'mid_toman', 'observed_at'])
      .executeTakeFirstOrThrow();
    return {
      instrument: row.instrument_code as InstrumentCode,
      midToman: row.mid_toman,
      source: row.source_code as PriceSourceCode,
      observedAt: row.observed_at,
    };
  }

  /**
   * A feed price staff bring in by hand (ingest / publish). It may pass the poller's spike filter to
   * re-baseline after a genuine move (W-7), but not the wider limit on hand-set prices (P3-55): one
   * person must not be able to publish a broken feed value.
   */
  async recordStaffTick(trx: Db, obs: FeedObservation): Promise<TickRow> {
    await this.assertMidAllowed(trx, obs.instrument, obs.midToman);
    return this.recordTick(trx, obs);
  }

  /** The mid customers trade on now: the last published one, else the last accepted feed tick. */
  async midInForce(instrument: InstrumentCode, trx?: Db): Promise<bigint | null> {
    const [published] = await this.getLatestPublished(instrument, trx);
    return published?.midToman ?? (await this.latestTick(instrument, trx))?.midToman ?? null;
  }

  /** Refuses a hand-set mid too far from the one in force; the very first price has nothing to compare with. */
  async assertMidAllowed(trx: Db, instrument: InstrumentCode, next: bigint): Promise<void> {
    const current = await this.midInForce(instrument, trx);
    if (current === null) return;
    const limitPpm = await this.settings.getBigInt('pricing.manual_max_move_ppm', trx);
    if (!isPriceSpike(current, next, asPpm(limitPpm))) return;
    throw new ApiException(
      422,
      ErrorCode.PRICE_MOVE_TOO_LARGE,
      `${instrument}: ${next} is more than ${limitPpm} ppm from the current ${current} (pricing.manual_max_move_ppm)`,
      { currentMidToman: current.toString(), midToman: next.toString(), limitPpm: limitPpm.toString() },
    );
  }

  async latestTick(instrument: InstrumentCode, trx?: Db): Promise<TickRow | null> {
    const row = await (trx ?? this.db)
      .selectFrom('price_ticks')
      .select(['instrument_code', 'source_code', 'mid_toman', 'observed_at'])
      .where('instrument_code', '=', instrument)
      .where('rejected_reason', 'is', null) // spike-rejected ticks are never a mid (015)
      .orderBy('observed_at', 'desc')
      .orderBy('id', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row
      ? { instrument, midToman: row.mid_toman, source: row.source_code as PriceSourceCode, observedAt: row.observed_at }
      : null;
  }

  async activeManualPrice(instrument: InstrumentCode, trx?: Db): Promise<{ midToman: bigint; effectiveUntil: Date } | null> {
    const row = await (trx ?? this.db)
      .selectFrom('manual_prices')
      .select(['mid_toman', 'effective_until'])
      .where('instrument_code', '=', instrument)
      .where('state', '=', 'ACTIVE')
      .where('effective_until', '>', sql<Date>`now()`)
      .orderBy('created_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row ? { midToman: row.mid_toman, effectiveUntil: row.effective_until } : null;
  }

  /** True when publishing needs a fresh feed observation first (no manual price, tick stale). */
  async needsFreshMid(instrument: InstrumentCode): Promise<boolean> {
    if (await this.activeManualPrice(instrument)) {
      return false;
    }
    const tick = await this.latestTick(instrument);
    return tick === null || (await this.isStale(tick.observedAt));
  }

  async priceStep(instrument: InstrumentCode, trx?: Db): Promise<bigint> {
    const row = await (trx ?? this.db)
      .selectFrom('instruments')
      .select(['price_step_toman', 'enabled'])
      .where('code', '=', instrument)
      .executeTakeFirst();
    if (!row || !row.enabled) {
      throw new ApiException(422, ErrorCode.VALIDATION, `Instrument ${instrument} is not enabled`);
    }
    return row.price_step_toman;
  }

  /** What the customer prices would be for a mid and spreads (no write). */
  async preview(mid: bigint, buySpreadPpm: bigint, sellSpreadPpm: bigint, instrument: InstrumentCode): Promise<CustomerPrices> {
    const step = await this.priceStep(instrument);
    try {
      return publishCustomerPrices(mid, asPpm(buySpreadPpm), asPpm(sellSpreadPpm), step);
    } catch (err) {
      throw new ApiException(422, ErrorCode.VALIDATION, err instanceof Error ? err.message : 'invalid price inputs');
    }
  }

  /**
   * Publish customer prices for one instrument inside `trx`. Spreads and fee come from settings
   * (or approved overrides from the calling approval), the step from `instruments`.
   */
  async publishNow(trx: Db, input: PublishInput): Promise<ServiceResult<PublishedPriceRow>> {
    const mid = input.mid ?? (await this.resolveMid(trx, input.instrument));
    if (mid === null) {
      return fail(409, ErrorCode.PRICE_STALE, `No fresh mid price for ${input.instrument}; ingest from the feed first`);
    }
    const effective = await this.spreadFee(input.instrument, trx);
    const buySpreadPpm = input.overrides?.buySpreadPpm ?? effective.buySpreadPpm;
    const sellSpreadPpm = input.overrides?.sellSpreadPpm ?? effective.sellSpreadPpm;
    const feePpm = input.overrides?.feePpm ?? effective.feePpm;
    const step = await this.priceStep(input.instrument, trx);
    let prices: CustomerPrices;
    try {
      prices = publishCustomerPrices(mid.midToman, asPpm(buySpreadPpm), asPpm(sellSpreadPpm), step);
      asPpm(feePpm);
    } catch (err) {
      return fail(422, ErrorCode.VALIDATION, err instanceof Error ? err.message : 'invalid price inputs');
    }
    const row = await trx
      .insertInto('published_prices')
      .values({
        instrument_code: input.instrument,
        mid_toman: mid.midToman,
        buy_spread_ppm: buySpreadPpm,
        sell_spread_ppm: sellSpreadPpm,
        fee_ppm: feePpm,
        customer_buy_toman: prices.customerBuyToman,
        customer_sell_toman: prices.customerSellToman,
        source_code: mid.source,
        expires_at: mid.expiresAt,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    const published = toRow(row);
    await this.audit.append(
      {
        actorType: input.actor.type,
        actorId: input.actor.type === 'staff' ? input.actor.id : null,
        action: 'pricing.published',
        entityType: 'published_price',
        entityId: published.id,
        after: {
          instrument: input.instrument,
          source: mid.source,
          midToman: mid.midToman.toString(),
          buySpreadPpm: buySpreadPpm.toString(),
          sellSpreadPpm: sellSpreadPpm.toString(),
          feePpm: feePpm.toString(),
          customerBuyToman: prices.customerBuyToman.toString(),
          customerSellToman: prices.customerSellToman.toString(),
        },
        ip: input.meta?.ip ?? null,
        userAgent: input.meta?.userAgent ?? null,
      },
      trx,
    );
    await this.outbox.enqueue(
      {
        type: 'price.published',
        aggregateType: 'published_price',
        aggregateId: published.id,
        payload: {
          instrument: input.instrument,
          customerBuyToman: prices.customerBuyToman.toString(),
          customerSellToman: prices.customerSellToman.toString(),
          publishedAt: published.publishedAt.toISOString(),
        },
      },
      trx,
    );
    return { ok: true, value: published };
  }

  /**
   * Activates an approved manual mid (SET_MANUAL_PRICE) and publishes from it. Any earlier
   * ACTIVE manual price for the instrument is expired. Throws to roll back the approval.
   */
  async activateManualPrice(
    trx: Db,
    input: { instrument: InstrumentCode; midToman: bigint; effectiveUntil: Date; makerId: string; checkerId: string; approvalRequestId: string },
  ): Promise<PublishedPriceRow> {
    const now = await this.dbNow(trx);
    if (input.effectiveUntil.getTime() <= now.getTime()) {
      throw new ApiException(409, ErrorCode.VALIDATION, 'Manual price effectiveUntil is already in the past');
    }
    await this.assertMidAllowed(trx, input.instrument, input.midToman);
    await trx
      .updateTable('manual_prices')
      .set({ state: 'EXPIRED' })
      .where('instrument_code', '=', input.instrument)
      .where('state', '=', 'ACTIVE')
      .execute();
    await trx
      .insertInto('manual_prices')
      .values({
        instrument_code: input.instrument,
        mid_toman: input.midToman,
        state: 'ACTIVE',
        created_by: input.makerId,
        approved_by: input.checkerId,
        effective_until: input.effectiveUntil,
        approval_request_id: input.approvalRequestId,
      })
      .execute();
    const published = await this.publishNow(trx, {
      instrument: input.instrument,
      actor: { type: 'staff', id: input.checkerId },
      mid: { midToman: input.midToman, source: 'MANUAL', expiresAt: input.effectiveUntil },
    });
    if (!published.ok) {
      throw new ApiException(published.status, published.code, published.message);
    }
    return published.value;
  }

  /** One spread / fee figure for an instrument: its own key, else the shared key. */
  async instrumentSetting(field: SpreadFeeField, instrument: InstrumentCode, trx?: Db): Promise<bigint> {
    const key = instrumentKey(SPREAD_FEE_KEYS[field], instrument);
    const own = await this.settings.getEffective(key, trx);
    if (own === undefined) {
      return this.settings.getBigInt(SPREAD_FEE_KEYS[field], trx);
    }
    if (typeof own.value !== 'number' || !Number.isSafeInteger(own.value)) {
      throw new SettingValueError(key, 'integer');
    }
    return BigInt(own.value);
  }

  async spreadFee(instrument: InstrumentCode, trx?: Db): Promise<SpreadFee> {
    const [buySpreadPpm, sellSpreadPpm, feePpm] = await Promise.all([
      this.instrumentSetting('buySpreadPpm', instrument, trx),
      this.instrumentSetting('sellSpreadPpm', instrument, trx),
      this.instrumentSetting('feePpm', instrument, trx),
    ]);
    return { buySpreadPpm, sellSpreadPpm, feePpm };
  }

  async staffView(): Promise<StaffPricingView> {
    const [now, window, latest] = await Promise.all([this.dbNow(), this.stalenessSeconds(), this.getLatestPublished()]);
    const byInstrument = new Map(latest.map((r) => [r.instrumentCode, r]));
    const instruments = await Promise.all(
      INSTRUMENTS.map(async (instrument) => {
        const [tick, manual, capacity, step, own] = await Promise.all([
          this.latestTick(instrument),
          this.activeManualPrice(instrument),
          sellCapacity(this.db, instrument),
          this.priceStep(instrument),
          this.spreadFee(instrument),
        ]);
        const row = byInstrument.get(instrument);
        return {
          instrument,
          priceStepToman: step.toString(),
          settings: { buySpreadPpm: own.buySpreadPpm.toString(), sellSpreadPpm: own.sellSpreadPpm.toString(), feePpm: own.feePpm.toString() },
          latest: row ? this.staffPriceView(row, now, window) : null,
          latestTick: tick ? { midToman: tick.midToman.toString(), source: tick.source, observedAt: tick.observedAt.toISOString() } : null,
          manual: manual ? { midToman: manual.midToman.toString(), effectiveUntil: manual.effectiveUntil.toISOString() } : null,
          capacity: {
            instrument,
            unit: capacity.unit,
            vault: capacity.vault.toString(),
            customerLiabilities: capacity.customerLiabilities.toString(),
            openBuyOrders: capacity.openBuyOrders.toString(),
            capacity: capacity.capacity.toString(),
          },
        };
      }),
    );
    const [buy, sell, fee, spike, quoteValidity, manualMaxMove, maxSpreadFee] = await Promise.all([
      this.settings.getBigInt(SPREAD_FEE_KEYS.buySpreadPpm),
      this.settings.getBigInt(SPREAD_FEE_KEYS.sellSpreadPpm),
      this.settings.getBigInt(SPREAD_FEE_KEYS.feePpm),
      this.settings.getInt('pricing.spike_ppm_per_minute'),
      this.settings.getInt('trading.quote_validity_seconds'),
      this.settings.getInt('pricing.manual_max_move_ppm'),
      this.settings.getInt('pricing.max_spread_fee_ppm'),
    ]);
    return {
      instruments,
      settings: {
        buySpreadPpm: buy.toString(),
        sellSpreadPpm: sell.toString(),
        feePpm: fee.toString(),
        stalenessSeconds: window,
        spikePpmPerMinute: spike,
        quoteValiditySeconds: quoteValidity,
        manualMaxMovePpm: manualMaxMove,
        maxSpreadFeePpm: maxSpreadFee,
      },
      now: now.toISOString(),
    };
  }

  staffPriceView(row: PublishedPriceRow, now: Date, stalenessSeconds: number): StaffPublishedPrice {
    return {
      id: row.id,
      instrument: row.instrumentCode,
      midToman: row.midToman.toString(),
      buySpreadPpm: row.buySpreadPpm.toString(),
      sellSpreadPpm: row.sellSpreadPpm.toString(),
      feePpm: row.feePpm.toString(),
      customerBuyToman: row.customerBuyToman.toString(),
      customerSellToman: row.customerSellToman.toString(),
      source: row.source,
      publishedAt: row.publishedAt.toISOString(),
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      stale: this.rowStale(row, now, stalenessSeconds),
    };
  }

  /** A manual price is valid until its `expires_at`; feed prices age out after the staleness window. */
  rowStale(row: PublishedPriceRow, now: Date, stalenessSeconds: number): boolean {
    if (row.source === 'MANUAL' && row.expiresAt) {
      return now.getTime() >= row.expiresAt.getTime();
    }
    return isStaleAt(row.publishedAt, now, stalenessSeconds);
  }

  private async resolveMid(
    trx: Db,
    instrument: InstrumentCode,
  ): Promise<{ midToman: bigint; source: PriceSourceCode; expiresAt: Date | null } | null> {
    const manual = await this.activeManualPrice(instrument, trx);
    if (manual) {
      return { midToman: manual.midToman, source: 'MANUAL', expiresAt: manual.effectiveUntil };
    }
    const tick = await this.latestTick(instrument, trx);
    if (!tick || (await this.isStale(tick.observedAt, trx))) {
      return null;
    }
    return { midToman: tick.midToman, source: tick.source, expiresAt: null };
  }
}
