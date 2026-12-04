/**
 * Phase 5 slice 6a (P5-31) against real PostgreSQL: the AdminReports analytics — gold volume per
 * day, rejections by reason and side, top customers and customer growth — from orders that went
 * through the real desk, rejection and expiry paths.
 */
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import { OrderExpiryService } from '../../trading/desk/application/order-expiry.service.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[reports.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(ctx === null)('reports (P5-31)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let gm: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let big: { cookie: string; id: string };
  let small: { cookie: string; id: string };
  let today: string;

  const get = async <T>(path: string, key: string): Promise<T> => {
    const res = await t.request('GET', path, { cookie: desk.cookie });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return res.json[key] as T;
  };
  async function complete(orderId: string): Promise<void> {
    if ((await f.orderRow(orderId)).state === 'COMPLETED') return;
    expect((await f.desk(gm.cookie, orderId, 'claim')).status).toBe(200);
    const res = await f.desk(gm.cookie, orderId, 'approve');
    expect(res.status, JSON.stringify(res.json)).toBe(200);
  }
  async function reject(orderId: string, reason: string): Promise<void> {
    expect((await f.desk(desk.cookie, orderId, 'claim')).status).toBe(200);
    const res = await f.desk(desk.cookie, orderId, 'reject', { reason });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    gm = await f.staff('rp.gm', 'GENERAL_MANAGER');
    desk = await f.staff('rp.desk', 'DESK');
    big = await f.customer('+989127770101', 'رضا حسینی');
    small = await f.customer('+989127770102', 'مریم کریمی');
    for (const c of [big, small]) {
      await f.fundIrr(c.id, 50_000_000_000n);
      await f.fundMetal(c.id, 'XAU750_MG', 20_000n);
    }
    today = (await sql<{ d: string }>`SELECT ((now() AT TIME ZONE 'Asia/Tehran')::date)::text AS d`.execute(ctx!.db)).rows[0]!.d;

    const gold = (side: string, quantity: string) => ({ instrument: 'GOLD_750', side, inputMode: 'QUANTITY', quantity });
    await complete((await f.order(big.cookie, gold('BUY', '6000'))).id);
    await complete((await f.order(big.cookie, gold('SELL', '2000'))).id);
    await complete((await f.order(small.cookie, gold('BUY', '1000'))).id);
    await reject((await f.order(big.cookie, gold('BUY', '6000'))).id, 'PRICE_MOVE');
    await reject((await f.order(small.cookie, gold('SELL', '6000'))).id, 'CAPACITY_OR_LIQUIDITY');

    // one order left to the sweeper after a one-second review window
    await f.setSetting('trading.desk_review_window_seconds', '1', 'integer');
    try {
      const late = await f.order(small.cookie, gold('BUY', '6000'));
      await new Promise((r) => setTimeout(r, 1_100));
      await t.app.get(OrderExpiryService).sweepOnce();
      expect((await f.orderRow(late.id)).state).toBe('EXPIRED');
    } finally {
      await f.setSetting('trading.desk_review_window_seconds', '120', 'integer');
    }
  }, 180_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('gold volume per Tehran day, every day of the range listed', async () => {
    const v = await get<{ days: Array<{ date: string; buyMg: string; sellMg: string }> }>(`/v1/staff/reports/volume?from=${addDays(today, -2)}&to=${today}`, 'volume');
    expect(v.days).toEqual([
      { date: addDays(today, -2), buyMg: '0', sellMg: '0' },
      { date: addDays(today, -1), buyMg: '0', sellMg: '0' },
      { date: today, buyMg: '7000', sellMg: '2000' },
    ]);
  });

  it('rejections by reason and side, expired orders included, over every order placed', async () => {
    const r = await get<{ rows: Array<{ reason: string; buy: number; sell: number }>; ordersPlaced: number }>(`/v1/staff/reports/rejections?from=${today}&to=${today}`, 'rejections');
    expect(r.ordersPlaced).toBe(6);
    expect(r.rows).toEqual([
      { reason: 'PRICE_MOVE', buy: 1, sell: 0 },
      { reason: 'CAPACITY_OR_LIQUIDITY', buy: 0, sell: 1 },
      { reason: 'ACCOUNT_RESTRICTION', buy: 0, sell: 0 },
      { reason: 'SUSPECTED_FRAUD', buy: 0, sell: 0 },
      { reason: 'OTHER', buy: 0, sell: 0 },
      { reason: 'EXPIRED', buy: 1, sell: 0 },
    ]);
  });

  it('top customers by completed volume with name, level and trade count', async () => {
    const notional = async (customerId: string) =>
      (await sql<{ v: string }>`SELECT SUM(notional_irr)::text AS v FROM orders WHERE customer_id = ${customerId} AND state = 'COMPLETED'`.execute(ctx!.db)).rows[0]!.v;
    const top = await get<{ customers: Array<{ customerId: string; name: string | null; level: string; volumeIrr: string; trades: number }> }>(
      `/v1/staff/reports/top-customers?from=${today}&to=${today}`,
      'topCustomers',
    );
    expect(top.customers).toEqual([
      { customerId: big.id, name: expect.stringContaining('رضا حسینی') as unknown as string, level: 'L3', volumeIrr: await notional(big.id), trades: 2 },
      { customerId: small.id, name: expect.stringContaining('مریم کریمی') as unknown as string, level: 'L3', volumeIrr: await notional(small.id), trades: 1 },
    ]);
  });

  it('customer accounts at the end of each day', async () => {
    const { n } = (await sql<{ n: number }>`SELECT count(*)::int AS n FROM customers`.execute(ctx!.db)).rows[0]!;
    const g = await get<{ days: Array<{ date: string; total: number }> }>(`/v1/staff/reports/customer-growth?from=${addDays(today, -1)}&to=${today}`, 'customerGrowth');
    expect(g.days).toEqual([
      { date: addDays(today, -1), total: 0 },
      { date: today, total: n },
    ]);
  });

  it('an empty period is empty; a reversed or too long range is refused; customers are refused', async () => {
    const top = await get<{ customers: unknown[] }>('/v1/staff/reports/top-customers?from=2025-01-01&to=2025-01-31', 'topCustomers');
    expect(top.customers).toEqual([]);
    const r = await get<{ ordersPlaced: number }>('/v1/staff/reports/rejections?from=2025-01-01&to=2025-01-31', 'rejections');
    expect(r.ordersPlaced).toBe(0);
    expect((await t.request('GET', '/v1/staff/reports/volume?from=2025-02-01&to=2025-01-01', { cookie: desk.cookie })).status).toBe(400);
    expect((await t.request('GET', '/v1/staff/reports/volume?from=2024-01-01&to=2025-03-01', { cookie: desk.cookie })).status).toBe(400);
    expect((await t.request('GET', `/v1/staff/reports/volume?from=${today}&to=${today}`, { cookie: big.cookie })).status).toBe(401);
  });
});
