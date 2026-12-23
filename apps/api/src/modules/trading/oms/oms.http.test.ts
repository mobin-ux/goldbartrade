import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { TradingFixture, type OrderJson } from '../../../test-support/trading-fixture.js';
import { sellCapacity } from '../../money-core/pricing/application/sell-capacity.js';
import { OutboxDispatcher } from '../../platform/outbox/outbox-dispatcher.service.js';
import { OrderService } from './application/order.service.js';

/**
 * Phase 3 slice 3: order submit, holds and auto-approval on real PostgreSQL (skips without one).
 * Only `{ quoteId }` goes over the wire; every figure asserted here comes from the server quote.
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[oms.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

describe.skipIf(ctx === null)('Phase 3 slice 3: OMS submit on real PostgreSQL', () => {
  let t: TestApp;
  let f: TradingFixture;
  let desk: { cookie: string; id: string };
  let buyer: { cookie: string; id: string };
  let other: { cookie: string; id: string };

  const GOLD_BUY = (quantity: string) => ({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity });
  const GOLD_SELL = (quantity: string) => ({ instrument: 'GOLD_750', side: 'SELL', inputMode: 'QUANTITY', quantity });

  async function holdJournals(orderId: string): Promise<number> {
    const rows = await ctx!.db.selectFrom('ledger_journals').select('id').where('causation_type', '=', 'order').where('causation_id', '=', orderId).where('type', '=', 'HOLD_ORDER').execute();
    return rows.length;
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    desk = await f.staff('oms.desk', 'DESK');
    buyer = await f.customer('+989127330001');
    other = await f.customer('+989127330002');
    await f.fundIrr(buyer.id, 20_000_000_000n);
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  describe('auto-approval', () => {
    it('completes a small BUY at once: IRR hold settles, gold credited, fee booked', async () => {
      const q = await f.quote(buyer.cookie, GOLD_BUY('1000'));
      const [irrBefore, feeBefore, tpIrrBefore, tpXauBefore] = await Promise.all([
        f.balance(buyer.id, 'available', 'IRR'),
        f.companyBalance('fee_revenue', 'IRR'),
        f.companyBalance('trading_position_irr', 'IRR'),
        f.companyBalance('trading_position_xau', 'XAU750_MG'),
      ]);
      const res = await f.submit(buyer.cookie, q.id);
      expect(res.status, JSON.stringify(res.json)).toBe(201);
      const order = res.json['order'] as OrderJson;
      expect(order).toMatchObject({ status: 'COMPLETED', outcomeReason: null, quantity: '1000', totalIrr: q.totalIrr });
      expect(order.humanCode).toMatch(/^SG-[0-9A-F]{12}$/);

      expect(await f.balance(buyer.id, 'available', 'IRR')).toBe(irrBefore - BigInt(q.totalIrr));
      expect(await f.balance(buyer.id, 'reserved_order', 'IRR')).toBe(0n);
      expect(await f.balance(buyer.id, 'available', 'XAU750_MG')).toBe(1000n);
      expect((await f.companyBalance('fee_revenue', 'IRR')) - feeBefore).toBe(BigInt(q.feeIrr));
      expect((await f.companyBalance('trading_position_irr', 'IRR')) - tpIrrBefore).toBe(BigInt(q.notionalIrr));
      expect((await f.companyBalance('trading_position_xau', 'XAU750_MG')) - tpXauBefore).toBe(-1000n);

      const row = await f.orderRow(order.id);
      expect(row).toMatchObject({ state: 'COMPLETED', auto_approved: true, quote_id: q.id, version: 3 });
      const journal = await ctx!.db.selectFrom('ledger_journals').selectAll().where('id', '=', row.journal_id!).executeTakeFirstOrThrow();
      expect(journal).toMatchObject({ type: 'ORDER_BUY_COMPLETED', causation_type: 'order', causation_id: order.id });
      const quoteRow = await ctx!.db.selectFrom('quotes').select('consumed_order_id').where('id', '=', q.id).executeTakeFirstOrThrow();
      expect(quoteRow.consumed_order_id).toBe(order.id);
      const kinds = (await ctx!.db.selectFrom('order_events').select('kind').where('order_id', '=', order.id).orderBy('created_at').orderBy('id').execute()).map((e) => e.kind);
      expect(kinds).toEqual(['quote_locked', 'reserved', 'autoApprove', 'complete']);
      await f.assertLedgerSound();
    });

    it('completes a small SELL: gold hold settles, net Rial credited (golden journal shape)', async () => {
      const q = await f.quote(buyer.cookie, GOLD_SELL('1000'));
      const [irrBefore, goldBefore, tpXauBefore, tpIrrBefore] = await Promise.all([
        f.balance(buyer.id, 'available', 'IRR'),
        f.balance(buyer.id, 'available', 'XAU750_MG'),
        f.companyBalance('trading_position_xau', 'XAU750_MG'),
        f.companyBalance('trading_position_irr', 'IRR'),
      ]);
      const res = await f.submit(buyer.cookie, q.id);
      expect(res.status, JSON.stringify(res.json)).toBe(201);
      expect((res.json['order'] as OrderJson).status).toBe('COMPLETED');
      expect(await f.balance(buyer.id, 'available', 'IRR')).toBe(irrBefore + BigInt(q.totalIrr));
      expect(await f.balance(buyer.id, 'available', 'XAU750_MG')).toBe(goldBefore - 1000n);
      expect(await f.balance(buyer.id, 'reserved_order', 'XAU750_MG')).toBe(0n);
      expect((await f.companyBalance('trading_position_xau', 'XAU750_MG')) - tpXauBefore).toBe(1000n);
      expect((await f.companyBalance('trading_position_irr', 'IRR')) - tpIrrBefore).toBe(-BigInt(q.notionalIrr));
      await f.assertLedgerSound();
    });

    it('auto-approves one coin; two coins go to the desk', async () => {
      const one = await f.order(buyer.cookie, { instrument: 'EMAMI_COIN', side: 'BUY', inputMode: 'QUANTITY', quantity: '1' });
      expect(one.status).toBe('COMPLETED');
      expect(await f.balance(buyer.id, 'available', 'EMAMI_PC')).toBe(1n);
      const two = await f.order(buyer.cookie, { instrument: 'EMAMI_COIN', side: 'BUY', inputMode: 'QUANTITY', quantity: '2' });
      expect(two.status).toBe('PENDING');
      expect((await f.orderRow(two.id)).risk_flags).toMatchObject({ OVER_AUTO_CAP: true });
    });

    it('queues an order above the cap with its hold reserved; GET is scoped to the owner', async () => {
      const irrBefore = await f.balance(buyer.id, 'available', 'IRR');
      const reservedBefore = await f.balance(buyer.id, 'reserved_order', 'IRR');
      const order = await f.order(buyer.cookie, GOLD_BUY('6000'));
      expect(order.status).toBe('PENDING');
      const row = await f.orderRow(order.id);
      expect(row).toMatchObject({ state: 'PENDING_REVIEW', auto_approved: false, journal_id: null });
      expect(row.risk_flags).toMatchObject({ OVER_AUTO_CAP: true });
      expect(row.review_deadline.getTime() - row.created_at.getTime()).toBe(120_000);
      expect(await f.balance(buyer.id, 'available', 'IRR')).toBe(irrBefore - row.total_irr);
      expect(await f.balance(buyer.id, 'reserved_order', 'IRR')).toBe(reservedBefore + row.total_irr);

      const own = await t.request('GET', `/v1/orders/${order.id}`, { cookie: buyer.cookie });
      expect(own.status).toBe(200);
      expect(own.json['order']).toMatchObject({ status: 'PENDING', id: order.id });
      expect(Object.keys(own.json['order'] as object)).not.toContain('state');
      expect((await t.request('GET', `/v1/orders/${order.id}`, { cookie: other.cookie })).status).toBe(404);
      const list = await t.request('GET', '/v1/orders', { cookie: buyer.cookie });
      expect((list.json['orders'] as OrderJson[]).some((o) => o.id === order.id)).toBe(true);
      await f.assertLedgerSound();
    });

    it('sends a SELL to the desk when free company cash is below the floor', async () => {
      await f.fundMetal(other.id, 'XAU750_MG', 2000n);
      await f.setSetting('treasury.floors', JSON.stringify({ minCompanyGoldMg: 100000, freeLiquidityToman: 100000000000, profitToGoldPpm: 500000 }), 'json');
      const order = await f.order(other.cookie, GOLD_SELL('1000'));
      expect(order.status).toBe('PENDING');
      expect((await f.orderRow(order.id)).risk_flags).toMatchObject({ LIQUIDITY: true });
      expect(await f.balance(other.id, 'reserved_order', 'XAU750_MG')).toBe(1000n);
      await f.setSetting('treasury.floors', JSON.stringify({ minCompanyGoldMg: 100000, freeLiquidityToman: 1000000000, profitToGoldPpm: 500000 }), 'json');
    });
  });

  describe('refusals leave no order and no hold', () => {
    it('what the company cannot cover is refused at once, the same way for metal and for cash (P6-59)', async () => {
      const db = ctx!.db;
      const orders = t.app.get(OrderService);
      await f.fundMetal(other.id, 'XAU750_MG', 4000n);
      const goldBefore = await f.balance(other.id, 'available', 'XAU750_MG');
      // money customers paid for their purchases is still in the customer-funds account: it pays for a
      // sale even when the operating account is empty
      const before = await orders.freeLiquidityIrr(db);
      expect((await orders.saleCash(db)).customerFundsExcessIrr).toBeGreaterThan(300_000_000n);
      await f.drainCompany('operating_bank', 'IRR', before);
      const paidFromPurchases = await f.order(other.cookie, GOLD_SELL('1000'));
      expect(paidFromPurchases.status).toBe('PENDING'); // under the floor, so a person decides
      await f.fundCompany('operating_bank', 'IRR', before);

      await f.sweepExcess();
      const cash = await orders.freeLiquidityIrr(db);
      await f.drainCompany('operating_bank', 'IRR', cash - 1_000_000n);
      const sale = await f.quote(other.cookie, GOLD_SELL('1000'));
      const noCash = await f.submit(other.cookie, sale.id);
      expect(noCash.status).toBe(409);
      expect(await f.balance(other.id, 'available', 'XAU750_MG')).toBe(goldBefore - 1000n); // only the first sale is held
      expect(await db.selectFrom('orders').select('id').where('quote_id', '=', sale.id).executeTakeFirst()).toBeUndefined();
      await f.fundCompany('operating_bank', 'IRR', cash - 1_000_000n);
      // the same quote works once the company can pay
      expect((await f.submit(other.cookie, sale.id)).status).toBe(201);

      const c = await sellCapacity(db, 'GOLD_750');
      const spare = c.vault - c.customerLiabilities - 400n;
      await f.drainCompany('vault_gold', 'XAU750_MG', spare);
      const irrBefore = await f.balance(buyer.id, 'available', 'IRR');
      const noGold = await f.submit(buyer.cookie, (await f.quote(buyer.cookie, GOLD_BUY('500'))).id);
      expect(noGold.status).toBe(409);
      expect(noGold.json).toMatchObject({ code: 'INSUFFICIENT_CAPACITY', message: noCash.json['message'] });
      expect(await f.balance(buyer.id, 'available', 'IRR')).toBe(irrBefore);
      // enough metal but under the gold reserve: still a person's decision
      const small = await f.order(buyer.cookie, GOLD_BUY('400'));
      expect(small.status).toBe('PENDING');
      await f.fundCompany('vault_gold', 'XAU750_MG', spare);
      await f.assertLedgerSound();
    });

    it('insufficient funds: 422, quote still unused', async () => {
      const q = await f.quote(other.cookie, GOLD_BUY('1000'));
      const res = await f.submit(other.cookie, q.id);
      expect(res.status).toBe(422);
      expect(res.json['code']).toBe('INSUFFICIENT_FUNDS');
      const quoteRow = await ctx!.db.selectFrom('quotes').select('consumed_order_id').where('id', '=', q.id).executeTakeFirstOrThrow();
      expect(quoteRow.consumed_order_id).toBeNull();
      expect(await f.balance(other.id, 'reserved_order', 'IRR')).toBe(0n);
      const sellTooMuch = await f.quote(other.cookie, GOLD_SELL('5000'));
      expect((await f.submit(other.cookie, sellTooMuch.id)).json['code']).toBe('INSUFFICIENT_FUNDS');
    });

    it('stale quote: 409 QUOTE_EXPIRED by the database clock', async () => {
      await f.setSetting('trading.quote_validity_seconds', '1', 'integer');
      const q = await f.quote(buyer.cookie, GOLD_BUY('500'));
      await f.setSetting('trading.quote_validity_seconds', '30', 'integer');
      const reservedBefore = await f.balance(buyer.id, 'reserved_order', 'IRR');
      await new Promise((r) => setTimeout(r, 1_100));
      const res = await f.submit(buyer.cookie, q.id);
      expect(res.status).toBe(409);
      expect(res.json['code']).toBe('QUOTE_EXPIRED');
      expect(await f.balance(buyer.id, 'reserved_order', 'IRR')).toBe(reservedBefore);
      expect(await ctx!.db.selectFrom('orders').select('id').where('quote_id', '=', q.id).executeTakeFirst()).toBeUndefined();
    });

    it("another customer's quote is not found", async () => {
      const q = await f.quote(buyer.cookie, GOLD_BUY('500'));
      const res = await f.submit(other.cookie, q.id);
      expect(res.status).toBe(404);
    });

    it('restricted account, unverified level, KYC size and daily-buy limits', async () => {
      const q1 = await f.quote(buyer.cookie, GOLD_BUY('500'));
      await sql`UPDATE customers SET status = 'RESTRICTED' WHERE id = ${buyer.id}`.execute(ctx!.db);
      expect((await f.submit(buyer.cookie, q1.id)).json['code']).toBe('CUSTOMER_RESTRICTED');
      await sql`UPDATE customers SET status = 'ACTIVE' WHERE id = ${buyer.id}`.execute(ctx!.db);

      await sql`UPDATE customer_profiles SET kyc_level = 'L0' WHERE customer_id = ${buyer.id}`.execute(ctx!.db);
      expect((await f.submit(buyer.cookie, q1.id)).json['code']).toBe('KYC_LEVEL_REQUIRED');

      // L1: max 10 g per order, 200,000,000 Toman bought per Tehran day (seed)
      await sql`UPDATE customer_profiles SET kyc_level = 'L1' WHERE customer_id = ${buyer.id}`.execute(ctx!.db);
      const big = await f.quote(buyer.cookie, GOLD_BUY('11000'));
      expect((await f.submit(buyer.cookie, big.id)).json['code']).toBe('LIMIT_EXCEEDED');
      const fits = await f.quote(buyer.cookie, GOLD_BUY('9000'));
      const res = await f.submit(buyer.cookie, fits.id);
      // today's earlier BUYs (≈ 7 g + 3 coins) plus 9 g exceed 200 M Toman
      expect(res.status).toBe(422);
      expect(res.json['code']).toBe('LIMIT_EXCEEDED');
      await sql`UPDATE customer_profiles SET kyc_level = 'L3' WHERE customer_id = ${buyer.id}`.execute(ctx!.db);
      expect((await f.submit(buyer.cookie, fits.id)).status).toBe(201);
    });

    it('a side killed after quoting refuses the submit', async () => {
      const q = await f.quote(buyer.cookie, GOLD_BUY('500'));
      const kill = (enabled: boolean) =>
        t.request('PATCH', '/v1/staff/market', { cookie: desk.cookie, body: { kill: { scope: 'INSTRUMENT_SIDE', instrument: 'GOLD_750', side: 'BUY', enabled } } });
      expect((await kill(true)).status).toBe(200);
      const res = await f.submit(buyer.cookie, q.id);
      expect(res.status).toBe(409);
      expect(res.json['code']).toBe('SIDE_DISABLED');
      await kill(false);
      expect((await f.submit(buyer.cookie, q.id)).status).toBe(201);
    });
  });

  describe('double tap', () => {
    it('same Idempotency-Key replays; a new key cannot reuse the quote; a different body is 422', async () => {
      const q = await f.quote(buyer.cookie, GOLD_BUY('6000'));
      const key = uuidv7();
      const first = await f.submit(buyer.cookie, q.id, key);
      expect(first.status).toBe(201);
      const again = await f.submit(buyer.cookie, q.id, key);
      expect(again.status).toBe(201);
      expect(again.headers['idempotency-replayed']).toBe('true');
      expect(again.json).toEqual(first.json);
      const orderId = (first.json['order'] as OrderJson).id;
      expect(await holdJournals(orderId)).toBe(1);

      const newKey = await f.submit(buyer.cookie, q.id);
      expect(newKey.status).toBe(409);
      expect(newKey.json['code']).toBe('QUOTE_CONSUMED');
      const other = await f.quote(buyer.cookie, GOLD_BUY('500'));
      const reused = await f.submit(buyer.cookie, other.id, key);
      expect(reused.status).toBe(422);
      expect(reused.json['code']).toBe('IDEMPOTENCY_KEY_REUSE');
      expect(await ctx!.db.selectFrom('orders').select('id').where('quote_id', '=', q.id).execute()).toHaveLength(1);
    });

    it('two concurrent taps with different keys: exactly one order, one hold', async () => {
      const q = await f.quote(buyer.cookie, GOLD_BUY('6000'));
      const results = await Promise.all([f.submit(buyer.cookie, q.id), f.submit(buyer.cookie, q.id)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      const rows = await ctx!.db.selectFrom('orders').select('id').where('quote_id', '=', q.id).execute();
      expect(rows).toHaveLength(1);
      expect(await holdJournals(rows[0]!.id)).toBe(1);
      await f.assertLedgerSound();
    });
  });

  it('order figures are immutable in the database', async () => {
    const order = await f.order(buyer.cookie, GOLD_BUY('6000'));
    await expect(sql`UPDATE orders SET total_irr = total_irr + 1, version = version + 1 WHERE id = ${order.id}`.execute(ctx!.db)).rejects.toThrow(/immutable/);
    await expect(sql`UPDATE orders SET review_deadline = review_deadline + interval '1 hour', version = version + 1 WHERE id = ${order.id}`.execute(ctx!.db)).rejects.toThrow(/immutable/);
    await expect(sql`DELETE FROM orders WHERE id = ${order.id}`.execute(ctx!.db)).rejects.toThrow();
    await expect(sql`DELETE FROM order_events WHERE order_id = ${order.id}`.execute(ctx!.db)).rejects.toThrow();
  });

  it('completed orders notify the customer with no internal reason', async () => {
    await t.app.get(OutboxDispatcher).dispatchOnce(1000); // the worker delivers notifications
    const res = await t.request('GET', '/v1/notifications', { cookie: buyer.cookie });
    expect(res.status).toBe(200);
    const kinds = (res.json['notifications'] as Array<{ kind: string }>).map((n) => n.kind);
    expect(kinds).toContain('ORDER_COMPLETED');
  });
});
