/**
 * Price feed poller (step 2 slice 4, brief §8) against real PostgreSQL: off by default (W-4),
 * polling publishes, the interval is respected, a spike is stored but never published nor used as
 * a mid, a staff ingest re-baselines (W-7), and a feed outage writes nothing.
 */
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import { PRICE_FEED_PORT } from '../../platform/adapters/ports.js';
import type { FakePriceFeedAdapter } from '../../platform/adapters/fakes.js';
import { PriceFeedPoller } from './application/price-feed-poller.service.js';
import { PricingService } from './application/pricing.service.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[pricing.poller] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const GOLD_MID = 24_700_000n; // the fake feed's sample mid, also published by TradingFixture.init

describe.skipIf(ctx === null)('price feed poller', () => {
  let t: TestApp;
  let f: TradingFixture;
  let poller: PriceFeedPoller;
  let pricing: PricingService;
  let feed: FakePriceFeedAdapter;
  let gm: { cookie: string; id: string };

  const count = async (table: 'price_ticks' | 'published_prices', instrument = 'GOLD_750'): Promise<number> =>
    (await ctx!.db.selectFrom(table).select(sql<number>`count(*)::int`.as('n')).where('instrument_code', '=', instrument).executeTakeFirstOrThrow()).n;
  /** Makes every instrument due again (the poll interval is judged on the DB clock). */
  const ageTicks = () => sql`UPDATE price_ticks SET ingested_at = ingested_at - interval '1 hour'`.execute(ctx!.db);

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    poller = t.app.get(PriceFeedPoller);
    pricing = t.app.get(PricingService);
    feed = t.app.get(PRICE_FEED_PORT) as FakePriceFeedAdapter;
    gm = await f.staff('pp.gm', 'GENERAL_MANAGER');
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  beforeEach(() => {
    feed.hang = false;
    delete feed.midOverride.GOLD_750;
    delete feed.midOverride.EMAMI_COIN;
  });

  it('is off by default (W-4): nothing is fetched or written', async () => {
    const ticks = await count('price_ticks');
    expect(await poller.pollIfDue()).toEqual([]);
    expect(await count('price_ticks')).toBe(ticks);
  });

  it('when enabled, publishes each due instrument once per interval', async () => {
    await f.setSetting('pricing.feed_poll_seconds', '30', 'integer');
    await ageTicks();
    const published = await count('published_prices');

    const outcomes = await poller.pollIfDue();
    expect(outcomes).toEqual([
      { instrument: 'GOLD_750', result: 'PUBLISHED' },
      { instrument: 'EMAMI_COIN', result: 'PUBLISHED' },
    ]);
    expect(await count('published_prices')).toBe(published + 1);
    const [latest] = await pricing.getLatestPublished('GOLD_750');
    expect(latest?.midToman).toBe(GOLD_MID);

    // Just polled: not due again within the interval.
    expect(await poller.pollIfDue()).toEqual([]);
  });

  it('a spike is stored as rejected, never published, never a mid, and audited', async () => {
    const spiked = (GOLD_MID * 102n) / 100n; // +2% against the 1.5% seed limit
    feed.midOverride.GOLD_750 = spiked;
    const published = await count('published_prices');

    expect(await poller.pollInstrument('GOLD_750')).toEqual({ instrument: 'GOLD_750', result: 'SPIKE_REJECTED' });
    const last = await ctx!.db.selectFrom('price_ticks').select(['mid_toman', 'rejected_reason']).where('instrument_code', '=', 'GOLD_750').orderBy('id', 'desc').limit(1).executeTakeFirstOrThrow();
    expect(last).toEqual({ mid_toman: spiked, rejected_reason: 'SPIKE' });
    expect(await count('published_prices')).toBe(published);
    expect((await pricing.latestTick('GOLD_750'))?.midToman).toBe(GOLD_MID); // the OMS / publish mid is unchanged
    const audit = await ctx!.db.selectFrom('audit_events').select('action').where('action', '=', 'pricing.tick.rejected').execute();
    expect(audit.length).toBeGreaterThanOrEqual(1);

    // The rejected tick is not a baseline: the same value is refused again.
    expect((await poller.pollInstrument('GOLD_750')).result).toBe('SPIKE_REJECTED');
  });

  it('a staff ingest re-baselines after a genuine move (W-7)', async () => {
    const moved = (GOLD_MID * 102n) / 100n;
    feed.midOverride.GOLD_750 = moved;
    const ingest = await t.request('POST', '/v1/staff/pricing/ingest', { cookie: gm.cookie, body: { instrument: 'GOLD_750' } });
    expect(ingest.status).toBe(201);
    expect(await poller.pollInstrument('GOLD_750')).toEqual({ instrument: 'GOLD_750', result: 'PUBLISHED' });
    const [latest] = await pricing.getLatestPublished('GOLD_750');
    expect(latest?.midToman).toBe(moved);
  });

  it('a staff ingest or publish never takes a feed price beyond the limit on hand-set prices (P3-55)', async () => {
    const [before] = await pricing.getLatestPublished('GOLD_750');
    const ticks = await count('price_ticks');
    feed.midOverride.GOLD_750 = before!.midToman * 100n;
    const ingest = await t.request('POST', '/v1/staff/pricing/ingest', { cookie: gm.cookie, body: { instrument: 'GOLD_750' } });
    expect(ingest.status).toBe(422);
    expect(ingest.json['code']).toBe('PRICE_MOVE_TOO_LARGE');
    // publish fetches a fresh feed price itself once the last one is stale
    await sql`INSERT INTO settings (key, value_json, value_type, affects_money) VALUES ('pricing.staleness_seconds', '0', 'integer', true)`.execute(ctx!.db);
    await new Promise((r) => setTimeout(r, 20));
    const publish = await t.request('POST', '/v1/staff/pricing/publish', { cookie: gm.cookie, body: { instrument: 'GOLD_750' } });
    await sql`INSERT INTO settings (key, value_json, value_type, affects_money) VALUES ('pricing.staleness_seconds', '60', 'integer', true)`.execute(ctx!.db);
    expect(publish.status).toBe(422);
    expect(publish.json['code']).toBe('PRICE_MOVE_TOO_LARGE');
    expect(await count('price_ticks')).toBe(ticks);
    expect((await pricing.getLatestPublished('GOLD_750'))[0]!.id).toBe(before!.id);
  });

  it('a feed outage writes nothing', async () => {
    feed.hang = true;
    const ticks = await count('price_ticks');
    expect(await poller.pollInstrument('GOLD_750')).toEqual({ instrument: 'GOLD_750', result: 'FEED_UNAVAILABLE' });
    expect(await count('price_ticks')).toBe(ticks);
  });
});
