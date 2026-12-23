import { Inject, Injectable } from '@nestjs/common';
import {
  PRICING_CHANGE_FIELDS,
  setManualPricePayloadSchema,
  updateSettingMoneyPayloadSchema,
  updateSpreadFeePayloadSchema,
  type PriceHistory,
  type PriceHistoryRange,
  type PricingChangeField,
  type StaffPricingChange,
  type StaffPricingIntraday,
} from '@sharghi/contracts';
import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { InstrumentCode } from '../../../../db/types.js';
import { SPREAD_FEE_KEYS, instrumentKey } from './pricing.service.js';

/** Pricing rules AdminPricing edits through UPDATE_SETTING_MONEY, by the setting key. */
export const PRICING_RULE_KEYS: Readonly<Record<string, PricingChangeField>> = {
  'pricing.staleness_seconds': 'stalenessSeconds',
  'pricing.spike_ppm_per_minute': 'spikePpmPerMinute',
  'trading.quote_validity_seconds': 'quoteValiditySeconds',
  'pricing.manual_max_move_ppm': 'manualMaxMovePpm',
  'pricing.max_spread_fee_ppm': 'maxSpreadFeePpm',
};

const HISTORY_LIMIT = 20;

/** Customer chart steps per range (contracts `PRICE_HISTORY_RANGES`): how many, and how long. */
const RANGE_STEPS: Readonly<Record<PriceHistoryRange, { steps: number; step: string }>> = {
  day: { steps: 48, step: '30 minutes' },
  week: { steps: 42, step: '4 hours' },
  month: { steps: 30, step: '1 day' },
  year: { steps: 52, step: '7 days' },
};

interface ApprovalRow {
  id: string;
  type: string;
  state: 'PENDING' | 'APPROVED' | 'REJECTED';
  payload_json: unknown;
  maker_name: string;
  checker_name: string | null;
  created_at: Date;
  decided_at: Date | null;
}

/**
 * Read models behind AdminPricing's chart and change history. Only reads: today's accepted feed
 * ticks, and the approval requests that changed (or would change) a price figure.
 */
@Injectable()
export class PricingHistoryService {
  constructor(@Inject(KYSELY) private readonly db: Db) {}

  /**
   * Today's mid (Tehran day): the first accepted tick of each hour, then the latest tick, oldest
   * first. Spike-refused ticks are left out, as they never become a mid.
   */
  async intraday(instrument: InstrumentCode): Promise<StaffPricingIntraday> {
    const { rows } = await sql<{ observed_at: Date; mid_toman: bigint }>`
      WITH today AS (
        SELECT * FROM price_ticks
         WHERE instrument_code = ${instrument}
           AND rejected_reason IS NULL
           AND observed_at >= ((now() AT TIME ZONE 'Asia/Tehran')::date)::timestamp AT TIME ZONE 'Asia/Tehran'
           AND observed_at <= now()
      ),
      hourly AS (
        SELECT DISTINCT ON (date_trunc('hour', observed_at AT TIME ZONE 'Asia/Tehran')) observed_at, mid_toman, id
          FROM today
         ORDER BY date_trunc('hour', observed_at AT TIME ZONE 'Asia/Tehran'), observed_at, id
      ),
      latest AS (
        SELECT observed_at, mid_toman, id FROM today ORDER BY observed_at DESC, id DESC LIMIT 1
      )
      SELECT observed_at, mid_toman FROM hourly
      UNION
      SELECT observed_at, mid_toman FROM latest
      ORDER BY observed_at`.execute(this.db);
    return { instrument, points: rows.map((r) => ({ at: r.observed_at.toISOString(), midToman: r.mid_toman.toString() })) };
  }

  /**
   * The customer's chart (PriceDetail / PriceCoin): the published BUY price in force at each step
   * of the range, oldest first, ending now. Steps before the first publication are left out. At
   * most 53 index lookups (`published_prices_instrument_idx`).
   */
  async customerHistory(instrument: InstrumentCode, range: PriceHistoryRange): Promise<PriceHistory> {
    const { steps, step } = RANGE_STEPS[range];
    const { rows } = await sql<{ at: Date; customer_buy_toman: bigint }>`
      SELECT s.at, p.customer_buy_toman
        FROM generate_series(now() - ${step}::interval * ${steps}::int, now(), ${step}::interval) AS s (at)
        JOIN LATERAL (
          SELECT customer_buy_toman FROM published_prices
           WHERE instrument_code = ${instrument} AND published_at <= s.at
           ORDER BY published_at DESC
           LIMIT 1
        ) p ON true
       ORDER BY s.at`.execute(this.db);
    return {
      instrument,
      range,
      points: rows.map((r) => ({ at: r.at.toISOString(), priceToman: r.customer_buy_toman.toString() })),
    };
  }

  /** The latest price-related approval requests, newest first, with the figures before and after. */
  async changes(): Promise<StaffPricingChange[]> {
    const ruleKeys = Object.keys(PRICING_RULE_KEYS);
    const { rows } = await sql<ApprovalRow>`
      SELECT a.id, a.type, a.state, a.payload_json, a.created_at, a.decided_at,
             m.display_name AS maker_name, c.display_name AS checker_name
        FROM approval_requests a
        JOIN staff_users m ON m.id = a.maker_id
        LEFT JOIN staff_users c ON c.id = a.checker_id
       WHERE a.type IN ('UPDATE_SPREAD_FEE', 'SET_MANUAL_PRICE')
          OR (a.type = 'UPDATE_SETTING_MONEY' AND a.payload_json->>'key' IN (${sql.join(ruleKeys)}))
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT ${HISTORY_LIMIT}`.execute(this.db);
    const out: StaffPricingChange[] = [];
    for (const row of rows) {
      const change = await this.toChange(row);
      if (change) out.push(change);
    }
    return out;
  }

  private async toChange(row: ApprovalRow): Promise<StaffPricingChange | null> {
    const base = {
      id: row.id,
      at: row.created_at.toISOString(),
      makerName: row.maker_name,
      checkerName: row.checker_name,
    };
    if (row.type === 'SET_MANUAL_PRICE') {
      const p = setManualPricePayloadSchema.safeParse(row.payload_json);
      if (!p.success) return null;
      const until = new Date(p.data.effectiveUntil);
      const startedAt = row.decided_at ?? row.created_at;
      return {
        ...base,
        kind: 'MANUAL_PRICE',
        instrument: p.data.instrumentCode,
        fields: [],
        manual: {
          midToman: p.data.midToman,
          effectiveUntil: until.toISOString(),
          minutes: Math.max(0, Math.round((until.getTime() - startedAt.getTime()) / 60_000)),
        },
        state: await this.manualState(row),
      };
    }
    if (row.type === 'UPDATE_SPREAD_FEE') {
      const p = updateSpreadFeePayloadSchema.safeParse(row.payload_json);
      if (!p.success) return null;
      const scope = p.data.scope ?? null;
      const fields: StaffPricingChange['fields'] = [];
      for (const field of ['buySpreadPpm', 'sellSpreadPpm', 'feePpm'] as const) {
        const to = p.data[field];
        if (to === undefined) continue;
        const key = scope ? instrumentKey(SPREAD_FEE_KEYS[field], scope) : SPREAD_FEE_KEYS[field];
        fields.push({ field, from: await this.valueBefore(key, row), to: BigInt(to).toString() });
      }
      return { ...base, kind: 'SPREAD_FEE', instrument: scope, fields, manual: null, state: this.decidedState(row) };
    }
    const p = updateSettingMoneyPayloadSchema.safeParse(row.payload_json);
    if (!p.success) return null;
    const field = PRICING_RULE_KEYS[p.data.key];
    if (!field || !PRICING_CHANGE_FIELDS.includes(field) || typeof p.data.value !== 'number' || !Number.isSafeInteger(p.data.value)) {
      return null;
    }
    return {
      ...base,
      kind: 'RULE',
      instrument: null,
      fields: [{ field, from: await this.valueBefore(p.data.key, row), to: String(p.data.value) }],
      manual: null,
      state: this.decidedState(row),
    };
  }

  private decidedState(row: ApprovalRow): StaffPricingChange['state'] {
    return row.state === 'PENDING' ? 'PENDING' : row.state === 'REJECTED' ? 'REJECTED' : 'PUBLISHED';
  }

  private async manualState(row: ApprovalRow): Promise<StaffPricingChange['state']> {
    if (row.state !== 'APPROVED') return this.decidedState(row);
    const manual = await this.db
      .selectFrom('manual_prices')
      .select([sql<boolean>`state = 'ACTIVE' AND effective_until > now()`.as('active')])
      .where('approval_request_id', '=', row.id)
      .executeTakeFirst();
    return manual?.active ? 'ACTIVE' : 'EXPIRED';
  }

  /**
   * The value a key had before this request: before the decision for decided requests, now for
   * pending ones. The version the request itself wrote is never counted.
   */
  private async valueBefore(key: string, row: ApprovalRow): Promise<string | null> {
    const at = row.decided_at ?? sql<Date>`now()`;
    const found = await this.db
      .selectFrom('settings')
      .select('value_json')
      .where('key', '=', key)
      .where('effective_from', '<=', at)
      .where((eb) => eb.or([eb('approval_request_id', 'is', null), eb('approval_request_id', '!=', row.id)]))
      .orderBy('effective_from', 'desc')
      .limit(1)
      .executeTakeFirst();
    const value: unknown = found?.value_json;
    return typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : null;
  }
}
