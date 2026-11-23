import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LedgerUnit } from '../money-core/ledger/domain/ledger.domain.js';
import { FakePriceFeedAdapter, FakeSupervisoryAdapter } from '../platform/adapters/fakes.js';
import { PRICE_FEED_PORT, SUPERVISORY_PORT } from '../platform/adapters/ports.js';
import { setupTestDb, type TestDb } from '../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../test-support/test-app.js';
import { TradingFixture, type OrderJson } from '../../test-support/trading-fixture.js';
import { OrderExpiryService } from './desk/application/order-expiry.service.js';

/**
 * Phase 3 exit criteria (brief §19, plan §6): double taps, two managers on one order, a restart
 * mid-countdown, approve-versus-expire, a stale quote and an adapter timeout all leave every
 * balance correct. Real PostgreSQL, full AppModule; skips without a database.
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[trading.exit] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

type Who = { cookie: string; id: string };
const UNITS: LedgerUnit[] = ['IRR', 'XAU750_MG', 'EMAMI_PC'];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(ctx === null)('Phase 3 exit: every balance stays correct', () => {
  let t: TestApp;
  let f: TradingFixture;
  let desk1: Who;
  let desk2: Who;
  let gm: Who;
  let trader: Who;

  const GOLD_BUY = (quantity: string) => ({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity });
  const SETTLED = ['ORDER_BUY_COMPLETED', 'ORDER_SELL_COMPLETED', 'RELEASE_ORDER'];

  /** available + reserved per unit for a customer: trading moves value between them, never loses it. */
  async function wallet(who: Who): Promise<Record<string, { available: bigint; reserved: bigint }>> {
    const out: Record<string, { available: bigint; reserved: bigint }> = {};
    for (const unit of UNITS) {
      out[unit] = { available: await f.balance(who.id, 'available', unit), reserved: await f.balance(who.id, 'reserved_order', unit) };
    }
    return out;
  }

  async function settlementCount(orderId: string): Promise<number> {
    return (await f.orderJournals(orderId)).filter((j) => SETTLED.includes(j)).length;
  }

  async function withWindow<T>(seconds: number, fn: () => Promise<T>): Promise<T> {
    await f.setSetting('trading.desk_review_window_seconds', String(seconds), 'integer');
    try {
      return await fn();
    } finally {
      await f.setSetting('trading.desk_review_window_seconds', '120', 'integer');
    }
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    desk1 = await f.staff('exit.desk1', 'DESK');
    desk2 = await f.staff('exit.desk2', 'DESK');
    gm = await f.staff('exit.gm', 'GENERAL_MANAGER');
    trader = await f.customer('+989127770001', 'سارا');
    await f.fundIrr(trader.id, 50_000_000_000n);
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  // -------------------------------------------------------------------------
  it('1. double tap: one key → one order, one hold, one settlement; a different body is 422', async () => {
    const before = await wallet(trader);
    const q = await f.quote(trader.cookie, GOLD_BUY('1000'));
    const key = uuidv7();
    // two taps in flight with the same key, then a late third
    const [r1, r2] = await Promise.all([f.submit(trader.cookie, q.id, key), f.submit(trader.cookie, q.id, key)]);
    const r3 = await f.submit(trader.cookie, q.id, key);
    const ok = [r1, r2, r3].filter((r) => r.status === 201);
    expect(ok.length).toBeGreaterThanOrEqual(2);
    expect([r1, r2, r3].every((r) => r.status === 201 || r.status === 409)).toBe(true);
    const ids = new Set(ok.map((r) => (r.json['order'] as OrderJson).id));
    expect(ids.size).toBe(1);
    const orderId = [...ids][0]!;
    expect(await f.orderJournals(orderId)).toEqual(['HOLD_ORDER', 'ORDER_BUY_COMPLETED']);

    const other = await f.quote(trader.cookie, GOLD_BUY('1000'));
    const reused = await f.submit(trader.cookie, other.id, key);
    expect(reused.status).toBe(422);
    expect(reused.json['code']).toBe('IDEMPOTENCY_KEY_REUSE');

    const after = await wallet(trader);
    const total = BigInt((await f.orderRow(orderId)).total_irr);
    expect(after['IRR']!.available).toBe(before['IRR']!.available - total);
    expect(after['IRR']!.reserved).toBe(before['IRR']!.reserved);
    expect(after['XAU750_MG']!.available).toBe(before['XAU750_MG']!.available + 1000n);
    await f.assertLedgerSound();
  });

  // -------------------------------------------------------------------------
  it('2. two managers, one order: one claim wins; concurrent approvals settle it exactly once', async () => {
    const order = await f.order(trader.cookie, GOLD_BUY('6000'));
    const claims = await Promise.all([f.desk(desk1.cookie, order.id, 'claim'), f.desk(desk2.cookie, order.id, 'claim')]);
    expect(claims.map((c) => c.status).sort()).toEqual([200, 409]);
    const claimant = claims[0]!.status === 200 ? desk1 : desk2;
    const other = claimant === desk1 ? desk2 : desk1;
    expect((await f.desk(other.cookie, order.id, 'approve')).json['code']).toBe('NOT_CLAIMANT');
    expect((await f.desk(other.cookie, order.id, 'reject', { reason: 'OTHER' })).json['code']).toBe('NOT_CLAIMANT');

    // the claimant and a general manager approve at the same instant
    const goldBefore = await f.balance(trader.id, 'available', 'XAU750_MG');
    const approvals = await Promise.all([f.desk(claimant.cookie, order.id, 'approve'), f.desk(gm.cookie, order.id, 'approve')]);
    expect(approvals.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await f.orderRow(order.id)).state).toBe('COMPLETED');
    expect(await settlementCount(order.id)).toBe(1);
    expect(await f.balance(trader.id, 'available', 'XAU750_MG')).toBe(goldBefore + 6000n);
    await f.assertLedgerSound();
  });

  // -------------------------------------------------------------------------
  it('3. restart mid-countdown: the deadline lives in the database; a new process expires the order once', async () => {
    const before = await wallet(trader);
    const order = await withWindow(2, () => f.order(trader.cookie, GOLD_BUY('6000')));
    const deadline = (await f.orderRow(order.id)).review_deadline;

    // "crash": the API process goes away mid-countdown with nothing in memory surviving
    await t.close();
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    const sweeper = t.app.get(OrderExpiryService);

    // before the deadline the new process leaves the order alone
    await sweeper.sweepOnce();
    expect((await f.orderRow(order.id)).state).toBe('PENDING_REVIEW');
    // the session survives the restart (server-side sessions) and the customer still sees it waiting
    expect((await t.request('GET', `/v1/orders/${order.id}`, { cookie: trader.cookie })).json['order']).toMatchObject({ status: 'PENDING', reviewDeadline: deadline.toISOString() });

    await sleep(Math.max(0, deadline.getTime() - Date.now()) + 300);
    await Promise.all([sweeper.sweepOnce(), sweeper.sweepOnce()]);
    await sweeper.sweepOnce();
    const row = await f.orderRow(order.id);
    expect(row.state).toBe('EXPIRED');
    expect(row.review_deadline.getTime()).toBe(deadline.getTime());
    expect(await f.orderJournals(order.id)).toEqual(['HOLD_ORDER', 'RELEASE_ORDER']);
    expect(await wallet(trader)).toEqual(before);
    await f.assertLedgerSound();
  }, 30_000);

  // -------------------------------------------------------------------------
  it('4. approve vs expire race: each order ends in exactly one terminal state with one settlement', async () => {
    const sweeper = t.app.get(OrderExpiryService);
    const orders = await withWindow(1, async () => [
      await f.order(trader.cookie, GOLD_BUY('6000')),
      await f.order(trader.cookie, GOLD_BUY('6000')),
      await f.order(trader.cookie, GOLD_BUY('6000')),
    ]);
    for (const o of orders) expect((await f.desk(desk1.cookie, o.id, 'claim')).status).toBe(200);
    const before = await wallet(trader);
    await sleep(1_050);
    const results = await Promise.all([...orders.map((o) => f.desk(desk1.cookie, o.id, 'approve')), sweeper.sweepOnce(), sweeper.sweepOnce()]);
    await sweeper.sweepOnce();

    let completedGold = 0n;
    let released = 0n;
    for (const [i, o] of orders.entries()) {
      const row = await f.orderRow(o.id);
      expect(['COMPLETED', 'EXPIRED']).toContain(row.state);
      expect((results[i] as { status: number }).status === 200).toBe(row.state === 'COMPLETED');
      expect(await settlementCount(o.id)).toBe(1);
      if (row.state === 'COMPLETED') completedGold += row.quantity;
      else released += row.total_irr;
    }
    // every hold is gone: settled into gold or released back to available Rial
    const after = await wallet(trader);
    expect(after['IRR']!.available).toBe(before['IRR']!.available + released);
    expect(after['XAU750_MG']!.available).toBe(before['XAU750_MG']!.available + completedGold);
    expect(after['IRR']!.reserved).toBe(0n);
    await f.assertLedgerSound();
  });

  // -------------------------------------------------------------------------
  describe('5. stale quote', () => {
    it('an expired quote is refused with no order and no hold', async () => {
      await f.setSetting('trading.quote_validity_seconds', '1', 'integer');
      const q = await f.quote(trader.cookie, GOLD_BUY('1000'));
      await f.setSetting('trading.quote_validity_seconds', '30', 'integer');
      const before = await wallet(trader);
      await sleep(1_100);
      const res = await f.submit(trader.cookie, q.id);
      expect(res.status).toBe(409);
      expect(res.json['code']).toBe('QUOTE_EXPIRED');
      expect(await ctx!.db.selectFrom('orders').select('id').where('quote_id', '=', q.id).executeTakeFirst()).toBeUndefined();
      expect(await wallet(trader)).toEqual(before);
    });

    it('a stale published price issues no quote at all', async () => {
      const quotesBefore = await ctx!.db.selectFrom('quotes').select(sql<string>`count(*)::text`.as('n')).executeTakeFirstOrThrow();
      await f.setSetting('pricing.staleness_seconds', '1', 'integer');
      try {
        await sleep(1_100);
        const res = await t.request('POST', '/v1/quotes', { cookie: trader.cookie, body: GOLD_BUY('1000') });
        expect(res.status).toBe(409);
        expect(res.json['code']).toBe('PRICE_STALE');
      } finally {
        await f.setSetting('pricing.staleness_seconds', '3600', 'integer');
      }
      const quotesAfter = await ctx!.db.selectFrom('quotes').select(sql<string>`count(*)::text`.as('n')).executeTakeFirstOrThrow();
      expect(quotesAfter.n).toBe(quotesBefore.n);
    });

    it('a quote whose mid moved beyond tolerance never auto-settles: it waits for the desk', async () => {
      const q = await f.quote(trader.cookie, GOLD_BUY('1000'));
      await f.tick('GOLD_750', 24_900_000n);
      try {
        const res = await f.submit(trader.cookie, q.id);
        expect((res.json['order'] as OrderJson).status).toBe('PENDING');
        const row = await f.orderRow((res.json['order'] as OrderJson).id);
        expect(row.risk_flags).toMatchObject({ PRICE_MOVE: true });
        expect(await f.orderJournals(row.id)).toEqual(['HOLD_ORDER']);
      } finally {
        await f.tick('GOLD_750', 24_700_000n);
      }
    });
  });

  // -------------------------------------------------------------------------
  describe('6. adapter timeout', () => {
    it('price feed hangs during publish: 503, no tick, no published price', async () => {
      const feed = t.app.get<FakePriceFeedAdapter>(PRICE_FEED_PORT);
      const count = async () => {
        const [ticks, prices] = await Promise.all([
          ctx!.db.selectFrom('price_ticks').select(sql<string>`count(*)::text`.as('n')).executeTakeFirstOrThrow(),
          ctx!.db.selectFrom('published_prices').select(sql<string>`count(*)::text`.as('n')).executeTakeFirstOrThrow(),
        ]);
        return [ticks.n, prices.n];
      };
      const before = await count();
      await f.setSetting('pricing.staleness_seconds', '1', 'integer');
      feed.hang = true;
      try {
        await sleep(1_100); // the latest tick is now stale, so publishing must ask the feed
        const res = await t.request('POST', '/v1/staff/pricing/publish', { cookie: gm.cookie, body: { instrument: 'GOLD_750' } });
        expect(res.status).toBe(503);
        expect(res.json['code']).toBe('SERVICE_UNAVAILABLE');
      } finally {
        feed.hang = false;
        await f.setSetting('pricing.staleness_seconds', '3600', 'integer');
      }
      expect(await count()).toEqual(before);
    });

    it('supervisory system hangs during a desk approval: MANUAL_REVIEW, no settlement journal, balances unchanged', async () => {
      const supervisory = t.app.get<FakeSupervisoryAdapter>(SUPERVISORY_PORT);
      const order = await f.order(trader.cookie, GOLD_BUY('6000'));
      await f.desk(desk1.cookie, order.id, 'claim');
      const before = await wallet(trader);
      const [fee, position] = await Promise.all([f.companyBalance('fee_revenue', 'IRR'), f.companyBalance('trading_position_xau', 'XAU750_MG')]);
      await f.setSetting('trading.supervisory_enabled', 'true', 'boolean');
      supervisory.hang = true;
      try {
        const started = Date.now();
        const res = await f.desk(desk1.cookie, order.id, 'approve');
        expect(res.status).toBe(200);
        expect(Date.now() - started).toBeLessThan(5_000);
        expect(await f.orderRow(order.id)).toMatchObject({ state: 'MANUAL_REVIEW', journal_id: null });
        expect(await f.orderJournals(order.id)).toEqual(['HOLD_ORDER']);

        // the same hang on an auto-approvable submit parks that order too
        const small = await f.order(trader.cookie, GOLD_BUY('500'));
        expect(small.status).toBe('UNDER_REVIEW');
        expect(await f.orderJournals(small.id)).toEqual(['HOLD_ORDER']);
        await f.desk(gm.cookie, small.id, 'reject', { reason: 'OTHER' });
      } finally {
        supervisory.reset();
        await f.setSetting('trading.supervisory_enabled', 'false', 'boolean');
      }
      expect(await wallet(trader)).toEqual(before);
      expect(await f.companyBalance('fee_revenue', 'IRR')).toBe(fee);
      expect(await f.companyBalance('trading_position_xau', 'XAU750_MG')).toBe(position);
      await f.assertLedgerSound();
    });
  });
});
