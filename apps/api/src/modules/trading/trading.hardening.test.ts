import { asPpm, publishCustomerPrices } from '@sharghi/money';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sellCapacity } from '../money-core/pricing/application/sell-capacity.js';
import { FakeSupervisoryAdapter } from '../platform/adapters/fakes.js';
import { SUPERVISORY_PORT } from '../platform/adapters/ports.js';
import { setupTestDb, type TestDb } from '../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../test-support/test-app.js';
import { allDayHours, TradingFixture, type OrderJson } from '../../test-support/trading-fixture.js';

/**
 * Phase 3 slice 5: capacity guard under concurrent approvals, kill switches, Friday session
 * extras, the supervisory gate (P3-8) and the customer watch list, on real PostgreSQL.
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[trading.hardening] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

describe.skipIf(ctx === null)('Phase 3 slice 5: trading hardening on real PostgreSQL', () => {
  let t: TestApp;
  let f: TradingFixture;
  let desk1: { cookie: string; id: string };
  let desk2: { cookie: string; id: string };
  let gm: { cookie: string; id: string };
  let a: { cookie: string; id: string };
  let b: { cookie: string; id: string };
  let supervisory: FakeSupervisoryAdapter;

  const GOLD_BUY = (quantity: string) => ({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity });
  const kill = (enabled: boolean, side: 'BUY' | 'SELL' = 'BUY') =>
    t.request('PATCH', '/v1/staff/market', { cookie: desk1.cookie, body: { kill: { scope: 'INSTRUMENT_SIDE', instrument: 'GOLD_750', side, enabled } } });

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    desk1 = await f.staff('hard.desk1', 'DESK');
    desk2 = await f.staff('hard.desk2', 'DESK');
    gm = await f.staff('hard.gm', 'GENERAL_MANAGER');
    a = await f.customer('+989127550001', 'آرش');
    b = await f.customer('+989127550002', 'بهار');
    await f.fundIrr(a.id, 20_000_000_000n);
    await f.fundIrr(b.id, 20_000_000_000n);
    supervisory = t.app.get<FakeSupervisoryAdapter>(SUPERVISORY_PORT);
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  describe('capacity guard', () => {
    it('two concurrent BUY approvals that fit only one: one completes, the other is refused and its hold released on reject', async () => {
      const first = await f.order(a.cookie, GOLD_BUY('6000'));
      const second = await f.order(b.cookie, GOLD_BUY('6000'));
      expect([first.status, second.status]).toEqual(['PENDING', 'PENDING']);
      // leave room for exactly one 6 g settlement: vault − customer liabilities = 9 g
      const c = await sellCapacity(ctx!.db, 'GOLD_750');
      const drained = c.vault - c.customerLiabilities - 9_000n;
      await f.drainCompany('vault_gold', 'XAU750_MG', drained);

      expect((await f.desk(desk1.cookie, first.id, 'claim')).status).toBe(200);
      expect((await f.desk(desk2.cookie, second.id, 'claim')).status).toBe(200);
      const [r1, r2] = await Promise.all([f.desk(desk1.cookie, first.id, 'approve'), f.desk(desk2.cookie, second.id, 'approve')]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);
      const loser = r1.status === 409 ? { res: r1, order: first, staff: desk1, owner: a } : { res: r2, order: second, staff: desk2, owner: b };
      const winner = loser.order === first ? second : first;
      expect(loser.res.json['code']).toBe('INSUFFICIENT_CAPACITY');
      expect((await f.orderRow(winner.id)).state).toBe('COMPLETED');
      const loserRow = await f.orderRow(loser.order.id);
      expect(loserRow).toMatchObject({ state: 'CLAIMED', journal_id: null });
      expect(await f.orderJournals(loser.order.id)).toEqual(['HOLD_ORDER']);

      // the vault was never oversold
      const after = await sellCapacity(ctx!.db, 'GOLD_750');
      expect(after.vault - after.customerLiabilities).toBe(3_000n);

      const reservedBefore = await f.balance(loser.owner.id, 'reserved_order', 'IRR');
      const rejected = await f.desk(loser.staff.cookie, loser.order.id, 'reject', { reason: 'CAPACITY_OR_LIQUIDITY' });
      expect(rejected.status).toBe(200);
      expect(await f.balance(loser.owner.id, 'reserved_order', 'IRR')).toBe(reservedBefore - loserRow.total_irr);
      expect(await f.orderJournals(loser.order.id)).toEqual(['HOLD_ORDER', 'RELEASE_ORDER']);
      await f.fundCompany('vault_gold', 'XAU750_MG', drained);
      await f.assertLedgerSound();
    });
  });

  describe('kill switch', () => {
    it('a side killed after quoting refuses the submit with no hold; an order already at the desk is still approved', async () => {
      const atDesk = await f.order(a.cookie, GOLD_BUY('6000'));
      expect((await f.desk(desk1.cookie, atDesk.id, 'claim')).status).toBe(200);
      const q = await f.quote(a.cookie, GOLD_BUY('500'));
      const reservedBefore = await f.balance(a.id, 'reserved_order', 'IRR');
      expect((await kill(true)).status).toBe(200);
      try {
        const refused = await f.submit(a.cookie, q.id);
        expect(refused.status).toBe(409);
        expect(refused.json['code']).toBe('SIDE_DISABLED');
        expect(await f.balance(a.id, 'reserved_order', 'IRR')).toBe(reservedBefore);
        expect((await t.request('POST', '/v1/quotes', { cookie: a.cookie, body: GOLD_BUY('500') })).json['code']).toBe('SIDE_DISABLED');
        // the other side keeps trading
        expect((await t.request('POST', '/v1/quotes', { cookie: a.cookie, body: { instrument: 'GOLD_750', side: 'SELL', inputMode: 'QUANTITY', quantity: '500' } })).status).toBe(201);

        const approved = await f.desk(desk1.cookie, atDesk.id, 'approve');
        expect(approved.status, JSON.stringify(approved.json)).toBe(200);
        expect((await f.orderRow(atDesk.id)).state).toBe('COMPLETED');
      } finally {
        await kill(false);
      }
      await f.assertLedgerSound();
    });
  });

  describe('Friday session extras (P3-12)', () => {
    it('extraSpreadPpm is baked into the locked price; orderCapMg sends larger orders to the desk', async () => {
      await f.setSetting('market.trading_hours', allDayHours({ extraSpreadPpm: 2000, orderCapMg: 2000 }), 'json');
      try {
        const status = await t.request('GET', '/v1/market/status', { cookie: a.cookie });
        expect(status.json['market']).toMatchObject({ open: true, extraSpreadPpm: '2000', orderCapMg: '2000' });

        const withExtra = publishCustomerPrices(24_700_000n, asPpm(7000n), asPpm(7000n), 1000n);
        const small = await f.quote(a.cookie, GOLD_BUY('1000'));
        expect(small.priceToman).toBe(withExtra.customerBuyToman.toString());
        const smallOrder = (await f.submit(a.cookie, small.id)).json['order'] as OrderJson & { priceToman: string };
        expect(smallOrder).toMatchObject({ status: 'COMPLETED', priceToman: withExtra.customerBuyToman.toString() });

        // 3 g: under the 5 g auto cap but over the 2 g session cap
        const mid = await f.order(a.cookie, GOLD_BUY('3000'));
        expect(mid.status).toBe('PENDING');
        const flags = (await f.orderRow(mid.id)).risk_flags as Record<string, unknown>;
        expect(flags).toMatchObject({ OVER_SESSION_CAP: true });
        expect(flags['OVER_AUTO_CAP']).toBeUndefined();
      } finally {
        await f.setSetting('market.trading_hours', allDayHours(), 'json');
      }
      const normal = await f.order(a.cookie, GOLD_BUY('3000'));
      expect(normal.status).toBe('COMPLETED');
    });
  });

  describe('supervisory gate (P3-8)', () => {
    const enable = (on: boolean) => f.setSetting('trading.supervisory_enabled', on ? 'true' : 'false', 'boolean');

    it('off by default: the adapter is never called', async () => {
      supervisory.reset();
      expect((await f.order(a.cookie, GOLD_BUY('500'))).status).toBe('COMPLETED');
      expect(supervisory.calls).toHaveLength(0);
    });

    it('UNKNOWN on a desk approval parks the order in MANUAL_REVIEW with the hold kept; OK later settles it', async () => {
      const order = await f.order(a.cookie, GOLD_BUY('6000'));
      await f.desk(desk1.cookie, order.id, 'claim');
      await enable(true);
      supervisory.outcome = 'UNKNOWN';
      try {
        const reservedBefore = await f.balance(a.id, 'reserved_order', 'IRR');
        const res = await f.desk(desk1.cookie, order.id, 'approve');
        expect(res.status, JSON.stringify(res.json)).toBe(200);
        expect((res.json['order'] as { state: string }).state).toBe('MANUAL_REVIEW');
        expect(supervisory.calls.at(-1)).toMatchObject({ orderId: order.id, side: 'BUY', quantity: 6000n });
        const row = await f.orderRow(order.id);
        expect(row).toMatchObject({ state: 'MANUAL_REVIEW', journal_id: null });
        expect(await f.balance(a.id, 'reserved_order', 'IRR')).toBe(reservedBefore);
        expect(await f.orderJournals(order.id)).toEqual(['HOLD_ORDER']);
        expect((await t.request('GET', `/v1/orders/${order.id}`, { cookie: a.cookie })).json['order']).toMatchObject({ status: 'UNDER_REVIEW' });

        supervisory.outcome = 'OK';
        const settled = await f.desk(desk2.cookie, order.id, 'approve');
        expect(settled.status).toBe(200);
        expect(await f.orderRow(order.id)).toMatchObject({ state: 'COMPLETED', decided_by: desk2.id });
      } finally {
        supervisory.reset();
        await enable(false);
      }
      await f.assertLedgerSound();
    });

    it('UNKNOWN on an auto-approval parks the order instead of settling it', async () => {
      await enable(true);
      supervisory.outcome = 'UNKNOWN';
      try {
        const order = await f.order(a.cookie, GOLD_BUY('500'));
        expect(order.status).toBe('UNDER_REVIEW');
        expect(await f.orderRow(order.id)).toMatchObject({ state: 'MANUAL_REVIEW', auto_approved: false, journal_id: null });
        expect(supervisory.calls.at(-1)?.orderId).toBe(order.id);
        const rejected = await f.desk(gm.cookie, order.id, 'reject', { reason: 'OTHER' });
        expect(rejected.status).toBe(200);
        expect(await f.orderJournals(order.id)).toEqual(['HOLD_ORDER', 'RELEASE_ORDER']);
      } finally {
        supervisory.reset();
        await enable(false);
      }
      await f.assertLedgerSound();
    });
  });

  describe('customer restrictions', () => {
    it('a watched customer never auto-approves; only manage_block_customers may set the watch', async () => {
      const watch = (cookie: string, watched: boolean) => t.request('POST', `/v1/staff/customers/${b.id}/watch`, { cookie, body: { watched, reason: 'بررسی' } });
      expect((await watch(desk1.cookie, true)).status).toBe(403);
      expect((await watch(gm.cookie, true)).status).toBe(200);
      const watched = await f.order(b.cookie, GOLD_BUY('500'));
      expect(watched.status).toBe('PENDING');
      expect((await f.orderRow(watched.id)).risk_flags).toMatchObject({ CUSTOMER_WATCH: true });
      const audit = await ctx!.db.selectFrom('audit_events').select('action').where('entity_id', '=', b.id).where('action', 'like', 'customer.trade_watch%').execute();
      expect(audit.map((r) => r.action)).toEqual(['customer.trade_watch_set']);

      expect((await watch(gm.cookie, false)).status).toBe(200);
      expect((await f.order(b.cookie, GOLD_BUY('500'))).status).toBe('COMPLETED');
    });

    it('a blocked customer can neither quote nor submit', async () => {
      const q = await f.quote(b.cookie, GOLD_BUY('500'));
      await sql`UPDATE customers SET status = 'BLOCKED' WHERE id = ${b.id}`.execute(ctx!.db);
      try {
        expect((await t.request('POST', '/v1/quotes', { cookie: b.cookie, body: GOLD_BUY('500') })).status).toBe(401);
        expect((await f.submit(b.cookie, q.id)).status).toBe(401);
        expect(await ctx!.db.selectFrom('orders').select('id').where('quote_id', '=', q.id).executeTakeFirst()).toBeUndefined();
      } finally {
        await sql`UPDATE customers SET status = 'ACTIVE' WHERE id = ${b.id}`.execute(ctx!.db);
      }
    });
  });
});
