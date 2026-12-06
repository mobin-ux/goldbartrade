import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';

/** Phase 3 slice 6: AdminOrders / AdminOrderDetail / AdminDashboard read models. */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[staff-orders.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

interface Row {
  id: string;
  humanCode: string;
  state: string;
  side: string;
  decidedByName: string | null;
  journalId: string | null;
}

describe.skipIf(ctx === null)('Phase 3 slice 6: staff orders and dashboard', () => {
  let t: TestApp;
  let f: TradingFixture;
  let desk: { cookie: string; id: string };
  let trader: { cookie: string; id: string };
  let completedId = '';
  let pendingId = '';
  let sellId = '';

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    desk = await f.staff('orders.desk', 'DESK');
    trader = await f.customer('+989127880001', 'رضا');
    await f.fundIrr(trader.id, 20_000_000_000n);
    await f.fundMetal(trader.id, 'XAU750_MG', 3000n);
    completedId = (await f.order(trader.cookie, { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '1000' })).id;
    pendingId = (await f.order(trader.cookie, { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '6000' })).id;
    sellId = (await f.order(trader.cookie, { instrument: 'GOLD_750', side: 'SELL', inputMode: 'QUANTITY', quantity: '1000' })).id;
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  const list = (query = '') => t.request('GET', `/v1/staff/orders${query}`, { cookie: desk.cookie });

  it('lists newest first with tab counts, KPIs and filters', async () => {
    const all = await list();
    expect(all.status).toBe(200);
    const body = all.json as { orders: Row[]; total: number; counts: Record<string, number>; kpis: { completedBuys: number; completedSells: number } };
    expect(body.orders.map((o) => o.id)).toEqual([sellId, pendingId, completedId]);
    expect(body.total).toBe(3);
    expect(body.counts).toMatchObject({ all: 3, DESK: 1, COMPLETED: 2, NOT_DONE: 0, MANUAL_REVIEW: 0 });
    expect(body.kpis).toMatchObject({
      completedBuys: 1,
      completedSells: 1,
      buys: 2,
      sells: 1,
      completedBuyMg: '1000',
      completedSellMg: '1000',
      rejected: 0,
      expired: 0,
      failed: 0,
      supervisoryEscalations: 0,
    });
    // AdminOrders shows the masked mobile under the name; the completed buy and sell count as trades
    expect(body.orders[0]).toMatchObject({ customerMobileMasked: '+98912***0001', customerTrades: 2 });

    const desked = (await list('?bucket=DESK')).json as { orders: Row[]; total: number; counts: Record<string, number> };
    expect(desked.orders.map((o) => o.id)).toEqual([pendingId]);
    expect(desked.counts['all']).toBe(3);
    expect(((await list('?side=SELL')).json as { orders: Row[] }).orders.map((o) => o.id)).toEqual([sellId]);
    expect(((await list('?instrument=EMAMI_COIN')).json as { total: number }).total).toBe(0);
    const code = (body.orders.find((o) => o.id === pendingId) as Row).humanCode;
    expect(((await list(`?q=${code}`)).json as { orders: Row[] }).orders.map((o) => o.id)).toEqual([pendingId]);
    expect(((await list('?limit=1&offset=1')).json as { orders: Row[] }).orders.map((o) => o.id)).toEqual([pendingId]);
    // the board's search box: part of the mobile (Persian digits too) or of the name
    expect(((await list(`?q=${encodeURIComponent('۰۹۱۲۷۸۸')}`)).json as { total: number }).total).toBe(3);
    expect(((await list(`?q=${encodeURIComponent('رضا')}`)).json as { total: number }).total).toBe(3);
    expect(((await list('?q=0935')).json as { total: number }).total).toBe(0);
    expect(((await list(`?q=${encodeURIComponent('%')}`)).json as { total: number }).total).toBe(0);
    expect((await list('?from=2020-01-01&to=2020-01-02')).json['total']).toBe(0);
    expect((await list('?state=NOPE')).status).toBe(400);
  });

  it('detail: summary, quote, timeline and the ledger lines of every order journal', async () => {
    const res = await t.request('GET', `/v1/staff/orders/${completedId}`, { cookie: desk.cookie });
    expect(res.status).toBe(200);
    const d = res.json as {
      order: Row;
      quote: { humanCode: string };
      timeline: Array<{ kind: string }>;
      journals: Array<{ type: string; lines: Array<{ side: string; amount: string; unit: string }> }>;
      supervisoryEnabled: boolean;
    };
    expect(d.order).toMatchObject({ id: completedId, state: 'COMPLETED' });
    expect(d.order.journalId).not.toBeNull();
    expect(d.quote.humanCode).toMatch(/^Q-/);
    expect(d.timeline.map((e) => e.kind)).toEqual(['quote_locked', 'reserved', 'autoApprove', 'complete']);
    expect(d.journals.map((j) => j.type)).toEqual(['HOLD_ORDER', 'ORDER_BUY_COMPLETED']);
    for (const j of d.journals) {
      for (const unit of new Set(j.lines.map((l) => l.unit))) {
        const net = j.lines.filter((l) => l.unit === unit).reduce((s, l) => s + (l.side === 'debit' ? BigInt(l.amount) : -BigInt(l.amount)), 0n);
        expect(net).toBe(0n);
      }
    }
    expect(d.supervisoryEnabled).toBe(false);
    // the customer card, the submit key and no desk snapshot for an auto-approved order
    const more = res.json as { idempotencyKey: string | null; wallet: Record<string, string>; approvalChecks: unknown; notes: unknown[] };
    expect(more.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(Object.keys(more.wallet).sort()).toEqual(['coins', 'goldMg', 'irr']);
    expect(more.approvalChecks).toBeNull();
    expect(more.notes).toEqual([]);
    expect((await t.request('GET', '/v1/staff/orders/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', { cookie: desk.cookie })).status).toBe(404);
    expect((await t.request('GET', `/v1/staff/orders/${completedId}`, { cookie: trader.cookie })).status).toBe(401);
  });

  it('internal notes: desk staff add them; they stay out of the timeline and away from the customer', async () => {
    const add = (body: unknown, cookie = desk.cookie) => t.request('POST', `/v1/staff/orders/${pendingId}/notes`, { cookie, body });
    const ok = await add({ text: '  مشتری قدیمی است  ' });
    expect(ok.status, JSON.stringify(ok.json)).toBe(201);
    expect((await add({ text: '   ' })).status).toBe(400);
    expect((await add({ text: 'x' }, trader.cookie)).status).toBe(401);
    expect((await t.request('POST', '/v1/staff/orders/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b/notes', { cookie: desk.cookie, body: { text: 'x' } })).status).toBe(404);
    const d = (await t.request('GET', `/v1/staff/orders/${pendingId}`, { cookie: desk.cookie })).json as { notes: Array<{ text: string; authorName: string | null }>; timeline: Array<{ kind: string }> };
    expect(d.notes).toHaveLength(1);
    expect(d.notes[0]!.text).toBe('مشتری قدیمی است');
    expect(d.timeline.map((e) => e.kind)).not.toContain('note');
    const mine = (await t.request('GET', `/v1/orders/${pendingId}`, { cookie: trader.cookie })).json;
    expect(JSON.stringify(mine)).not.toContain('مشتری قدیمی');
  });

  it('CSV export of the filtered list', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/v1/staff/orders/export.csv?side=BUY', headers: { cookie: desk.cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    const lines = res.body.trim().split('\n');
    expect(lines[0]).toContain('human_code');
    expect(lines).toHaveLength(3);
  });

  it('dashboard: queue counts, market, capacity / coverage and liquidity', async () => {
    const res = await t.request('GET', '/v1/staff/dashboard', { cookie: desk.cookie });
    expect(res.status).toBe(200);
    const d = res.json['dashboard'] as {
      queues: { deskOpen: number; manualReview: number; nearestDeadline: string | null };
      market: { open: boolean };
      capacity: Array<{ instrument: string; coveragePpm: string | null; capacity: string }>;
      today: { orders: number; completed: number };
    };
    expect(d.queues).toMatchObject({ deskOpen: 1, manualReview: 0 });
    expect(d.queues.nearestDeadline).not.toBeNull();
    expect(d.market.open).toBe(true);
    const gold = d.capacity.find((c) => c.instrument === 'GOLD_750')!;
    expect(BigInt(gold.coveragePpm!)).toBeGreaterThan(1_000_000n);
    expect(d.today).toMatchObject({ orders: 3, completed: 2 });
  });
});
