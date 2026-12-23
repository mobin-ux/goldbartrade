import { asPpm, asRial, feeCeilRial } from '@sharghi/money';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../../db/kysely.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { TradingFixture, type OrderJson } from '../../../test-support/trading-fixture.js';
import { OrderService } from '../oms/application/order.service.js';
import { OrderExpiryService } from './application/order-expiry.service.js';

/**
 * Phase 3 slice 4: desk claim / release / handover / approve / reject, the review-deadline
 * sweeper and the approve-versus-expire race, on real PostgreSQL (skips without one).
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[desk.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

describe.skipIf(ctx === null)('Phase 3 slice 4: desk and sweeper on real PostgreSQL', () => {
  let t: TestApp;
  let f: TradingFixture;
  let desk1: { cookie: string; id: string };
  let desk2: { cookie: string; id: string };
  let gm: { cookie: string; id: string };
  let trader: { cookie: string; id: string };
  let sweeper: OrderExpiryService;

  const BIG_BUY = { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '6000' };
  const BIG_SELL = { ...BIG_BUY, side: 'SELL' };
  /** Leaves the company exactly `free` Rial of free cash, and none in the customer-funds account; the answer puts it back. */
  async function cashTo(free: bigint): Promise<() => Promise<void>> {
    await f.sweepExcess();
    const extra = (await t.app.get(OrderService).freeLiquidityIrr(ctx!.db)) - free;
    if (extra > 0n) await f.drainCompany('operating_bank', 'IRR', extra);
    else if (extra < 0n) await f.fundCompany('operating_bank', 'IRR', -extra);
    return async () => {
      if (extra > 0n) await f.fundCompany('operating_bank', 'IRR', extra);
      else if (extra < 0n) await f.drainCompany('operating_bank', 'IRR', -extra);
    };
  }
  const view = async (id: string) => (await t.request('GET', `/v1/orders/${id}`, { cookie: trader.cookie })).json['order'] as OrderJson;

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    desk1 = await f.staff('desk.one', 'DESK');
    desk2 = await f.staff('desk.two', 'DESK');
    gm = await f.staff('desk.gm', 'GENERAL_MANAGER');
    trader = await f.customer('+989127440001', 'نیما احمدی');
    await f.fundIrr(trader.id, 50_000_000_000n);
    sweeper = t.app.get(OrderExpiryService);
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('lists the queue by deadline with the strip figures', async () => {
    const a = await f.order(trader.cookie, BIG_BUY);
    const b = await f.order(trader.cookie, BIG_BUY);
    const res = await t.request('GET', '/v1/staff/desk', { cookie: desk1.cookie });
    expect(res.status).toBe(200);
    const queue = res.json['desk'] as { orders: Array<{ id: string; customerName: string; kycLevel: string; riskFlags: object; withinTolerance: boolean }>; strip: { capacity: unknown[]; priceTolerancePpm: string } };
    const ids = queue.orders.map((o) => o.id);
    expect(ids.indexOf(a.id)).toBeLessThan(ids.indexOf(b.id));
    expect(queue.orders[0]).toMatchObject({ customerName: 'نیما احمدی 1', kycLevel: 'L3', riskFlags: { OVER_AUTO_CAP: true }, withinTolerance: true });
    expect(queue.strip.capacity).toHaveLength(2);
    expect(queue.strip.priceTolerancePpm).toBe('5500');
    // AdminDesk board: the customer card, the mid with its source, the open position and the supervisory line
    const first = res.json['desk'] as {
      orders: Array<{ customerTrades: number; customerSince: string; decidedByName: string | null; decidedAt: string | null }>;
      strip: { goldMid: { midToman: string; source: string } | null; goldOpen: { open: string | null }; supervisoryEnabled: boolean };
    };
    expect(first.orders[0]).toMatchObject({ customerTrades: 0, decidedByName: null, decidedAt: null });
    expect(Number.isNaN(Date.parse(first.orders[0]!.customerSince))).toBe(false);
    expect(first.strip.goldMid).toMatchObject({ source: 'PRIMARY' });
    expect(BigInt(first.strip.goldMid!.midToman)).toBeGreaterThan(0n);
    expect(first.strip.goldOpen).toHaveProperty('open');
    expect(first.strip.supervisoryEnabled).toBe(false);
    expect((await t.request('GET', '/v1/staff/desk', { cookie: trader.cookie })).status).toBe(401);
  });

  describe('claims', () => {
    it('two managers on one order: exactly one claim wins and only the claimant decides', async () => {
      const order = await f.order(trader.cookie, BIG_BUY);
      const deadline = (await f.orderRow(order.id)).review_deadline;
      const claims = await Promise.all([f.desk(desk1.cookie, order.id, 'claim'), f.desk(desk2.cookie, order.id, 'claim')]);
      expect(claims.map((c) => c.status).sort()).toEqual([200, 409]);
      const winner = claims[0]!.status === 200 ? desk1 : desk2;
      const loser = winner === desk1 ? desk2 : desk1;
      const row = await f.orderRow(order.id);
      expect(row).toMatchObject({ state: 'CLAIMED', claimed_by: winner.id });
      expect(row.review_deadline.getTime()).toBe(deadline.getTime());

      expect((await f.desk(loser.cookie, order.id, 'approve')).json['code']).toBe('NOT_CLAIMANT');
      expect((await f.desk(loser.cookie, order.id, 'reject', { reason: 'OTHER' })).json['code']).toBe('NOT_CLAIMANT');
      expect((await f.desk(loser.cookie, order.id, 'release')).json['code']).toBe('NOT_CLAIMANT');

      // handover moves the claim; the deadline stays
      const handed = await f.desk(winner.cookie, order.id, 'handover', { toStaffId: loser.id });
      expect(handed.status, JSON.stringify(handed.json)).toBe(200);
      expect((await f.orderRow(order.id)).claimed_by).toBe(loser.id);
      expect((await f.desk(winner.cookie, order.id, 'approve')).json['code']).toBe('NOT_CLAIMANT');
      expect((await f.desk(loser.cookie, order.id, 'release')).status).toBe(200);
      const released = await f.orderRow(order.id);
      expect(released).toMatchObject({ state: 'PENDING_REVIEW', claimed_by: null });
      expect(released.review_deadline.getTime()).toBe(deadline.getTime());
      expect((await f.desk(desk1.cookie, order.id, 'approve')).json['code']).toBe('ILLEGAL_STATE');
    });

    it('a general manager may decide an order someone else claimed', async () => {
      const order = await f.order(trader.cookie, BIG_BUY);
      expect((await f.desk(desk1.cookie, order.id, 'claim')).status).toBe(200);
      const approved = await f.desk(gm.cookie, order.id, 'approve');
      expect(approved.status, JSON.stringify(approved.json)).toBe(200);
      expect((await f.orderRow(order.id)).decided_by).toBe(gm.id);
      expect((await view(order.id)).status).toBe('COMPLETED');
    });
  });

  describe('decisions', () => {
    it('approve settles the hold to a BUY journal; replay with the same key does not settle twice', async () => {
      const order = await f.order(trader.cookie, BIG_BUY);
      const row = await f.orderRow(order.id);
      const [irrBefore, goldBefore, reservedBefore] = await Promise.all([
        f.balance(trader.id, 'available', 'IRR'),
        f.balance(trader.id, 'available', 'XAU750_MG'),
        f.balance(trader.id, 'reserved_order', 'IRR'),
      ]);
      await f.desk(desk1.cookie, order.id, 'claim');
      const key = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
      const first = await f.desk(desk1.cookie, order.id, 'approve', {}, key);
      expect(first.status, JSON.stringify(first.json)).toBe(200);
      const replay = await f.desk(desk1.cookie, order.id, 'approve', {}, key);
      expect(replay.headers['idempotency-replayed']).toBe('true');
      expect(await f.balance(trader.id, 'available', 'IRR')).toBe(irrBefore);
      expect(await f.balance(trader.id, 'reserved_order', 'IRR')).toBe(reservedBefore - row.total_irr);
      expect(await f.balance(trader.id, 'available', 'XAU750_MG')).toBe(goldBefore + 6000n);
      const after = await f.orderRow(order.id);
      expect(after).toMatchObject({ state: 'COMPLETED', decided_by: desk1.id, auto_approved: false });
      const kinds = (await ctx!.db.selectFrom('order_events').select('kind').where('order_id', '=', order.id).orderBy('created_at').orderBy('id').execute()).map((e) => e.kind);
      expect(kinds).toEqual(['quote_locked', 'reserved', 'queued', 'claim', 'approve', 'complete']);
      await f.assertLedgerSound();
    });

    it('reject releases the hold; the customer never sees a fraud reason', async () => {
      const a = await f.order(trader.cookie, BIG_BUY);
      const irrBefore = await f.balance(trader.id, 'available', 'IRR');
      const total = (await f.orderRow(a.id)).total_irr;
      await f.desk(desk1.cookie, a.id, 'claim');
      const rejected = await f.desk(desk1.cookie, a.id, 'reject', { reason: 'PRICE_MOVE', note: 'بازار جهش داشت' });
      expect(rejected.status, JSON.stringify(rejected.json)).toBe(200);
      expect(await f.balance(trader.id, 'available', 'IRR')).toBe(irrBefore + total);
      expect(await view(a.id)).toMatchObject({ status: 'FAILED', outcomeReason: 'PRICE_MOVE' });

      const b = await f.order(trader.cookie, BIG_BUY);
      await f.desk(desk1.cookie, b.id, 'claim');
      expect((await f.desk(desk1.cookie, b.id, 'reject', { reason: 'SUSPECTED_FRAUD' })).status).toBe(200);
      expect(await view(b.id)).toMatchObject({ status: 'FAILED', outcomeReason: 'OTHER' });
      expect((await f.orderRow(b.id)).reject_reason_code).toBe('SUSPECTED_FRAUD');
      const payloads = await ctx!.db.selectFrom('outbox_events').select('payload_json').where('aggregate_id', '=', b.id).execute();
      expect(JSON.stringify(payloads)).not.toContain('SUSPECTED_FRAUD');
      expect((await f.desk(desk1.cookie, b.id, 'reject', { reason: 'OTHER' })).json['code']).toBe('ILLEGAL_STATE');
      expect((await f.desk(desk1.cookie, b.id, 'reject', { reason: 'NOPE' })).status).toBe(400);
      await f.assertLedgerSound();
    });

    it('beyond tolerance needs approve_out_of_tolerance', async () => {
      const order = await f.order(trader.cookie, BIG_BUY);
      await f.desk(desk1.cookie, order.id, 'claim');
      await f.tick('GOLD_750', 24_900_000n); // +0.81% against a customer BUY
      const refused = await f.desk(desk1.cookie, order.id, 'approve');
      expect(refused.status).toBe(403);
      expect(refused.json['code']).toBe('OUT_OF_TOLERANCE');
      expect((await f.orderRow(order.id)).state).toBe('CLAIMED');
      const gmApproved = await f.desk(gm.cookie, order.id, 'approve');
      expect(gmApproved.status, JSON.stringify(gmApproved.json)).toBe(200);
      const events = await ctx!.db.selectFrom('order_events').select(['kind', 'data_json']).where('order_id', '=', order.id).where('kind', '=', 'approve').execute();
      // the checks the desk saw are kept for AdminOrderDetail
      expect(events[0]!.data_json).toMatchObject({ outOfTolerance: true, tolerancePpm: expect.any(String), capacity: expect.any(String), freeLiquidityIrr: null });
      const detail = (await t.request('GET', `/v1/staff/orders/${order.id}`, { cookie: gm.cookie })).json as { approvalChecks: Record<string, unknown> | null };
      expect(detail.approvalChecks).toMatchObject({ outOfTolerance: true, freeLiquidityIrr: null });
      await f.tick('GOLD_750', 24_700_000n);
    });

    it('a sale below the cash floor needs the general manager; cash the company does not have, nobody spends (P6-60)', async () => {
      await f.fundMetal(trader.id, 'XAU750_MG', 12_000n);
      const first = await f.order(trader.cookie, BIG_SELL);
      const second = await f.order(trader.cookie, BIG_SELL);
      for (const o of [first, second]) await f.desk(desk1.cookie, o.id, 'claim');
      const total = (await f.orderRow(first.id)).total_irr;
      const restore = await cashTo(total + 1_000_000n);
      try {
        const strip = ((await t.request('GET', '/v1/staff/desk', { cookie: desk1.cookie })).json['desk'] as { strip: Record<string, unknown> }).strip;
        expect(strip).toMatchObject({ freeLiquidityIrr: String(total + 1_000_000n), liquidityFloorIrr: '10000000000' });
        const refused = await f.desk(desk1.cookie, first.id, 'approve');
        expect(refused.status).toBe(403);
        expect(refused.json['code']).toBe('BELOW_CASH_FLOOR');
        expect(await f.orderRow(first.id)).toMatchObject({ state: 'CLAIMED', journal_id: null });

        const byGm = await f.desk(gm.cookie, first.id, 'approve');
        expect(byGm.status, JSON.stringify(byGm.json)).toBe(200);
        const event = await ctx!.db.selectFrom('order_events').select('data_json').where('order_id', '=', first.id).where('kind', '=', 'approve').executeTakeFirstOrThrow();
        expect(event.data_json).toMatchObject({ belowCashFloor: true });

        // one million Rial is left: not even the general manager can settle the second one
        const short = await f.desk(gm.cookie, second.id, 'approve');
        expect(short.status).toBe(409);
        expect(short.json['code']).toBe('FREE_LIQUIDITY_INSUFFICIENT');
        expect((await f.desk(desk1.cookie, second.id, 'reject', { reason: 'CAPACITY_OR_LIQUIDITY' })).status).toBe(200);
        expect(await t.app.get(OrderService).freeLiquidityIrr(ctx!.db)).toBe(1_000_000n);
      } finally {
        await restore();
      }
      await f.assertLedgerSound();
    });

    it('golden sell 8.000 g @ 24,593,000 (order 48217) through the desk approve path', async () => {
      await f.publish('GOLD_750', 24_717_000n);
      await f.fundMetal(trader.id, 'XAU750_MG', 8000n);
      const q = await f.quote(trader.cookie, { instrument: 'GOLD_750', side: 'SELL', inputMode: 'QUANTITY', quantity: '8000' });
      expect(q.priceToman).toBe('24593000');
      const submitted = await f.submit(trader.cookie, q.id);
      const order = submitted.json['order'] as OrderJson;
      expect(order.status).toBe('PENDING');
      const irrBefore = await f.balance(trader.id, 'available', 'IRR');
      const [feeBefore, tpXauBefore, tpIrrBefore] = await Promise.all([
        f.companyBalance('fee_revenue', 'IRR'),
        f.companyBalance('trading_position_xau', 'XAU750_MG'),
        f.companyBalance('trading_position_irr', 'IRR'),
      ]);
      await f.desk(desk1.cookie, order.id, 'claim');
      expect((await f.desk(desk1.cookie, order.id, 'approve')).status).toBe(200);

      const valueIrr = 1_967_440_000n;
      const feeIrr = feeCeilRial(asRial(valueIrr), asPpm(5000n));
      expect(feeIrr).toBe(9_837_200n);
      expect(await f.balance(trader.id, 'available', 'IRR')).toBe(irrBefore + 1_957_602_800n);
      expect(await f.balance(trader.id, 'reserved_order', 'XAU750_MG')).toBe(0n);
      expect((await f.companyBalance('fee_revenue', 'IRR')) - feeBefore).toBe(9_837_200n);
      expect((await f.companyBalance('trading_position_xau', 'XAU750_MG')) - tpXauBefore).toBe(8000n);
      expect((await f.companyBalance('trading_position_irr', 'IRR')) - tpIrrBefore).toBe(-valueIrr);
      const row = await f.orderRow(order.id);
      const entries = await ctx!.db
        .selectFrom('ledger_entries as e')
        .innerJoin('ledger_accounts as a', 'a.id', 'e.account_id')
        .select(['a.kind', 'a.owner_type', 'e.unit', 'e.side', 'e.amount'])
        .where('e.journal_id', '=', row.journal_id!)
        .execute();
      const norm = entries.map((e) => `${e.owner_type}:${e.kind}|${e.unit}|${e.side}|${e.amount}`).sort();
      expect(norm).toEqual(
        [
          'customer:reserved_order|XAU750_MG|debit|8000',
          'company:trading_position_xau|XAU750_MG|credit|8000',
          'company:trading_position_irr|IRR|debit|1967440000',
          'customer:available|IRR|credit|1957602800',
          'company:fee_revenue|IRR|credit|9837200',
        ].sort(),
      );
      await f.publish('GOLD_750', 24_700_000n);
      await f.assertLedgerSound();
    });
  });

  describe('review deadline', () => {
    async function withWindow<T>(seconds: number, fn: () => Promise<T>): Promise<T> {
      await f.setSetting('trading.desk_review_window_seconds', String(seconds), 'integer');
      try {
        return await fn();
      } finally {
        await f.setSetting('trading.desk_review_window_seconds', '120', 'integer');
      }
    }

    it('the sweeper expires overdue orders and releases the hold; late claims are refused', async () => {
      const irrBefore = await f.balance(trader.id, 'available', 'IRR');
      const order = await withWindow(1, () => f.order(trader.cookie, BIG_BUY));
      await new Promise((r) => setTimeout(r, 1_100));
      expect((await f.desk(desk1.cookie, order.id, 'claim')).json['code']).toBe('DEADLINE_PASSED');
      const result = await sweeper.sweepOnce();
      expect(result.processed).toBeGreaterThanOrEqual(1);
      expect((await f.orderRow(order.id)).state).toBe('EXPIRED');
      expect(await f.balance(trader.id, 'available', 'IRR')).toBe(irrBefore);
      expect(await view(order.id)).toMatchObject({ status: 'FAILED', outcomeReason: 'EXPIRED' });
      await sweeper.sweepOnce();
      expect((await f.orderRow(order.id)).state).toBe('EXPIRED');
      await f.assertLedgerSound();
    });

    it('manual_review keeps the hold and lets any desk member decide without a claim', async () => {
      await f.setSetting('trading.expiry_action', '"manual_review"', 'string');
      const order = await withWindow(1, () => f.order(trader.cookie, BIG_BUY));
      await new Promise((r) => setTimeout(r, 1_100));
      await sweeper.sweepOnce();
      const row = await f.orderRow(order.id);
      expect(row.state).toBe('MANUAL_REVIEW');
      expect(await view(order.id)).toMatchObject({ status: 'UNDER_REVIEW' });
      expect((await f.desk(desk2.cookie, order.id, 'approve')).status).toBe(200);
      expect((await f.orderRow(order.id)).state).toBe('COMPLETED');
      await f.setSetting('trading.expiry_action', '"auto_reject"', 'string');
      await f.assertLedgerSound();
    });

    it('auto_approve_in_tolerance completes an overdue order at the locked price', async () => {
      await f.setSetting('trading.expiry_action', '"auto_approve_in_tolerance"', 'string');
      const order = await withWindow(1, () => f.order(trader.cookie, BIG_BUY));
      await new Promise((r) => setTimeout(r, 1_100));
      await sweeper.sweepOnce();
      expect(await f.orderRow(order.id)).toMatchObject({ state: 'COMPLETED', auto_approved: true, decided_by: null });
      await f.setSetting('trading.expiry_action', '"auto_reject"', 'string');
      await f.assertLedgerSound();
    });

    it('auto_approve_in_tolerance never takes company cash below its floor: the sale expires instead (P6-60)', async () => {
      await f.setSetting('trading.expiry_action', '"auto_approve_in_tolerance"', 'string');
      await f.fundMetal(trader.id, 'XAU750_MG', 6000n);
      const goldBefore = await f.balance(trader.id, 'available', 'XAU750_MG');
      const restore = await cashTo(10_500_000_000n); // 0.5 bn above the floor; the sale costs about 1.47 bn
      try {
        const order = await withWindow(1, () => f.order(trader.cookie, BIG_SELL));
        await new Promise((r) => setTimeout(r, 1_100));
        await sweeper.sweepOnce();
        expect((await f.orderRow(order.id)).state).toBe('EXPIRED');
        expect(await f.balance(trader.id, 'available', 'XAU750_MG')).toBe(goldBefore);
      } finally {
        await restore();
        await f.setSetting('trading.expiry_action', '"auto_reject"', 'string');
      }
      await f.assertLedgerSound();
    });

    it('approve vs expire: the approval holding the row lock wins; the sweeper skips it', async () => {
      const order = await withWindow(2, () => f.order(trader.cookie, BIG_BUY));
      await f.desk(desk1.cookie, order.id, 'claim');
      const orders = t.app.get(OrderService);
      const goldBefore = await f.balance(trader.id, 'available', 'XAU750_MG');
      await withTransaction(ctx!.db, async (trx) => {
        // the desk approval, mid-flight: it holds the row lock while the deadline passes
        const locked = (await orders.lock(trx, order.id))!;
        await new Promise((r) => setTimeout(r, 2_100));
        await sweeper.sweepOnce(); // SKIP LOCKED: must not touch this order
        expect((await ctx!.db.selectFrom('orders').select('state').where('id', '=', order.id).executeTakeFirstOrThrow()).state).toBe('CLAIMED');
        const approving = await orders.transition(trx, locked, 'approve', {}, { type: 'staff', id: desk1.id });
        await orders.completeTrade(trx, approving, { type: 'staff', id: desk1.id });
      });
      expect((await f.orderRow(order.id)).state).toBe('COMPLETED');
      await sweeper.sweepOnce();
      expect((await f.orderRow(order.id)).state).toBe('COMPLETED');
      expect(await f.balance(trader.id, 'available', 'XAU750_MG')).toBe(goldBefore + 6000n);
      await f.assertLedgerSound();
    });

    it('expire vs approve: when the sweeper locks first, the approval sees EXPIRED and moves nothing', async () => {
      const order = await withWindow(1, () => f.order(trader.cookie, BIG_BUY));
      await f.desk(desk1.cookie, order.id, 'claim');
      await new Promise((r) => setTimeout(r, 1_100));
      const orders = t.app.get(OrderService);
      const irrBefore = await f.balance(trader.id, 'available', 'IRR');
      const total = (await f.orderRow(order.id)).total_irr;
      let approve: Promise<{ status: number; json: Record<string, unknown> }> | undefined;
      await withTransaction(ctx!.db, async (trx) => {
        const locked = (await orders.lock(trx, order.id))!;
        approve = f.desk(desk1.cookie, order.id, 'approve'); // blocks on the row lock
        await new Promise((r) => setTimeout(r, 200));
        await orders.expireOrder(trx, locked);
      });
      const answer = await approve!;
      expect(answer.status).toBe(409);
      expect((await f.orderRow(order.id)).state).toBe('EXPIRED');
      expect(await f.balance(trader.id, 'available', 'IRR')).toBe(irrBefore + total);
      await f.assertLedgerSound();
    });

    it('concurrent approve and sweep after the deadline: exactly one terminal outcome', async () => {
      const order = await withWindow(1, () => f.order(trader.cookie, BIG_BUY));
      await f.desk(desk1.cookie, order.id, 'claim');
      await new Promise((r) => setTimeout(r, 1_050));
      const [approve] = await Promise.all([f.desk(desk1.cookie, order.id, 'approve'), sweeper.sweepOnce()]);
      await sweeper.sweepOnce(); // in case the first sweep skipped the row while the approval held it
      const row = await f.orderRow(order.id);
      expect(['COMPLETED', 'EXPIRED']).toContain(row.state);
      expect(approve.status === 200).toBe(row.state === 'COMPLETED');
      const settled = await ctx!.db
        .selectFrom('ledger_journals')
        .select('type')
        .where('causation_type', '=', 'order')
        .where('causation_id', '=', order.id)
        .where('type', 'in', ['ORDER_BUY_COMPLETED', 'RELEASE_ORDER'])
        .execute();
      expect(settled).toHaveLength(1);
      await f.assertLedgerSound();
    });
  });

  it('desk endpoints need decide_orders and an Idempotency-Key', async () => {
    const order = await f.order(trader.cookie, BIG_BUY);
    const noKey = await t.request('POST', `/v1/staff/desk/${order.id}/claim`, { cookie: desk1.cookie, body: {}, key: null });
    expect(noKey.status).toBe(400);
    expect(noKey.json['code']).toBe('IDEMPOTENCY_KEY_REQUIRED');
    await expect(sql`UPDATE order_events SET kind = 'x' WHERE order_id = ${order.id}`.execute(ctx!.db)).rejects.toThrow();
  });
});
