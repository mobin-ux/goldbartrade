/**
 * Phase 5 slice 7a (P5-33) against real PostgreSQL: the complete AdminDashboard read model — queues
 * with their totals, company positions, today at a glance, the gold price today and the alerts — from
 * orders that went through the real desk and from the records each alert reads.
 */
import type { DashboardAlert, StaffDashboard } from '@sharghi/contracts';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import { FinanceService } from '../accounting-reporting/application/finance.service.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[dashboard.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

describe.skipIf(ctx === null)('complete dashboard (P5-33)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let gm: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let buyer: { cookie: string; id: string };
  let seller: { cookie: string; id: string };
  let today: string;

  const dashboard = async (cookie = desk.cookie): Promise<StaffDashboard> => {
    const res = await t.request('GET', '/v1/staff/dashboard', { cookie });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return res.json['dashboard'] as unknown as StaffDashboard;
  };
  async function complete(orderId: string): Promise<void> {
    if ((await f.orderRow(orderId)).state === 'COMPLETED') return;
    expect((await f.desk(gm.cookie, orderId, 'claim')).status).toBe(200);
    const res = await f.desk(gm.cookie, orderId, 'approve');
    expect(res.status, JSON.stringify(res.json)).toBe(200);
  }
  const gold = (side: string, quantity: string) => ({ instrument: 'GOLD_750', side, inputMode: 'QUANTITY', quantity });

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    gm = await f.staff('db.gm', 'GENERAL_MANAGER');
    desk = await f.staff('db.desk', 'DESK');
    buyer = await f.customer('+989127770301', 'نرگس جعفری');
    seller = await f.customer('+989127770302', 'امیر صادقی');
    await f.fundIrr(buyer.id, 50_000_000_000n);
    await f.fundMetal(buyer.id, 'XAU750_MG', 20_000n);
    await f.fundMetal(seller.id, 'XAU750_MG', 40_000n);
    today = (await sql<{ d: string }>`SELECT ((now() AT TIME ZONE 'Asia/Tehran')::date)::text AS d`.execute(ctx!.db)).rows[0]!.d;

    await complete((await f.order(buyer.cookie, gold('BUY', '6000'))).id);
    await complete((await f.order(buyer.cookie, gold('SELL', '2000'))).id);
    await complete((await f.order(buyer.cookie, { instrument: 'EMAMI_COIN', side: 'BUY', inputMode: 'QUANTITY', quantity: '1' })).id);
    // a person decides this one: it counts in the desk decision time and as rejected
    const rejected = await f.order(buyer.cookie, gold('BUY', '6000'));
    expect((await f.desk(desk.cookie, rejected.id, 'claim')).status).toBe(200);
    expect((await f.desk(desk.cookie, rejected.id, 'reject', { reason: 'PRICE_MOVE' })).status).toBe(200);
  }, 180_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('counts today, the queues and the positions, and shows the gold price', async () => {
    const d = await dashboard();
    expect(d.today).toMatchObject({
      date: today,
      orders: 4,
      buys: 3,
      sells: 1,
      rejected: 1,
      expired: 0,
      completed: 3,
      customerBuyMg: '6000',
      customerSellMg: '2000',
      coinBuys: '1',
      coinSells: '0',
    });
    expect(d.today.avgDeskDecisionSeconds).not.toBeNull();
    expect(d.today.autoApproved).toBeLessThanOrEqual(3);
    // income is counted exactly as AdminFinance counts it (P5-11)
    const income = await t.app.get(FinanceService).income(today, today);
    expect(d.today.spreadIrr).toBe(income.spreadIrr.toString());
    expect(d.today.commissionIrr).toBe(income.commissionIrr.toString());
    expect(BigInt(d.today.commissionIrr)).toBeGreaterThan(0n);
    const value = await sql<{ v: string }>`SELECT COALESCE(SUM(total_irr), 0)::text AS v FROM orders WHERE state = 'COMPLETED'`.execute(ctx!.db);
    expect(d.today.completedValueIrr).toBe(value.rows[0]!.v);

    // company-owned metal is the vault less what customers hold (P5-28 g)
    const goldCap = d.capacity.find((c) => c.instrument === 'GOLD_750')!;
    expect(d.positions.gold.companyOwned).toBe((BigInt(goldCap.vault) - BigInt(goldCap.customerLiabilities)).toString());
    expect(d.positions.gold).toMatchObject({ target: '10000000', band: '10000000', inBand: true });
    const coinCap = d.capacity.find((c) => c.instrument === 'EMAMI_COIN')!;
    expect(d.positions.coins.companyOwned).toBe((BigInt(coinCap.vault) - BigInt(coinCap.customerLiabilities)).toString());

    expect(d.queues).toMatchObject({ deskOpen: 0, depositsPending: 0, depositsPendingIrr: '0', withdrawalsPendingIrr: '0', kycOldestAt: null });
    expect(d.goldPrice.hourly.length).toBeGreaterThanOrEqual(1);
    expect(d.goldPrice.latest).toMatchObject({ midToman: '24700000', source: 'PRIMARY' });
    expect(d.alerts.map((a) => a.code)).not.toContain('SEGREGATION_SHORTFALL');
    expect(d.alerts.map((a) => a.code)).not.toContain('PRICE_SOURCE_FALLBACK');
  });

  it('raises each alert from its record, most serious first', async () => {
    // a deposit whose card owner could not be confirmed waits for a person
    const card = await sql<{ id: string }>`
      INSERT INTO bank_instruments (customer_id, kind, number_enc, number_index, masked, status)
      VALUES (${buyer.id}, 'CARD', 'enc:test', 'idx-dashboard', '6037-****-****-0001', 'UNKNOWN') RETURNING id`.execute(ctx!.db);
    const account = await ctx!.db.selectFrom('company_receiving_accounts').select('id').orderBy('created_at').executeTakeFirstOrThrow();
    await sql`
      INSERT INTO deposits (customer_id, amount_irr, source_instrument_id, receiving_account_id, bank_code, tracking_number, paid_at, state, card_check)
      VALUES (${buyer.id}, 450000000, ${card.rows[0]!.id}, ${account.id}, '017', 'TRK-77209', now(), 'UNDER_REVIEW', 'UNKNOWN')`.execute(ctx!.db);
    // a business day three days ago that nobody closed (P5-16); today's open day is not late yet
    const old = (await sql<{ d: string }>`SELECT (${today}::date - 3)::text AS d`.execute(ctx!.db)).rows[0]!.d;
    for (const day of [old, today]) {
      await sql`
        INSERT INTO business_days (business_date, cutoff_from, cutoff_to)
        VALUES (${day}::date, (${day}::date)::timestamp AT TIME ZONE 'Asia/Tehran', (${day}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran')`.execute(ctx!.db);
    }
    // a price published from the backup feed
    await sql`
      INSERT INTO published_prices (instrument_code, mid_toman, buy_spread_ppm, sell_spread_ppm, fee_ppm, customer_buy_toman, customer_sell_toman, source_code)
      SELECT instrument_code, mid_toman, buy_spread_ppm, sell_spread_ppm, fee_ppm, customer_buy_toman, customer_sell_toman, 'BACKUP'
        FROM published_prices WHERE instrument_code = 'GOLD_750' ORDER BY published_at DESC LIMIT 1`.execute(ctx!.db);
    // customers sell more gold than they paid in: the customer-funds account falls short (P5-1)
    await complete((await f.order(seller.cookie, gold('SELL', '40000'))).id);

    const d = await dashboard();
    const codes = d.alerts.map((a) => a.code);
    expect(codes[0]).toBe('SEGREGATION_SHORTFALL');
    const shortfall = d.alerts[0] as Extract<DashboardAlert, { code: 'SEGREGATION_SHORTFALL' }>;
    expect(BigInt(shortfall.shortfallIrr)).toBeGreaterThan(0n);
    expect(d.alerts).toEqual(
      expect.arrayContaining([
        { code: 'DAY_NOT_CLOSED', businessDate: old, days: 1 },
        { code: 'DEPOSIT_CARD_UNVERIFIED', depositId: expect.any(String) as unknown as string, trackingNumber: 'TRK-77209', customerName: expect.stringContaining('نرگس جعفری') as unknown as string, amountIrr: '450000000' },
        expect.objectContaining({ code: 'PRICE_SOURCE_FALLBACK', source: 'BACKUP', count: 1 }),
      ]),
    );
    expect(codes.indexOf('DAY_NOT_CLOSED')).toBeLessThan(codes.indexOf('DEPOSIT_CARD_UNVERIFIED'));
    expect(codes.indexOf('DEPOSIT_CARD_UNVERIFIED')).toBeLessThan(codes.indexOf('PRICE_SOURCE_FALLBACK'));
    expect(d.goldPrice.latest?.source).toBe('BACKUP');
    expect(d.queues).toMatchObject({ depositsPending: 1, depositsPendingIrr: '450000000' });

    // the vault count reminder follows the reconciliation rule: every non-holiday day
    const holiday = await sql<{ h: boolean }>`SELECT EXISTS (SELECT 1 FROM market_special_days WHERE day = ${today}::date AND kind = 'HOLIDAY') AS h`.execute(ctx!.db);
    expect(codes.includes('VAULT_COUNT_PENDING')).toBe(!holiday.rows[0]!.h);
  });

  it('is for staff who may view reports only', async () => {
    expect((await t.request('GET', '/v1/staff/dashboard', { cookie: buyer.cookie })).status).toBe(401);
  });
});
