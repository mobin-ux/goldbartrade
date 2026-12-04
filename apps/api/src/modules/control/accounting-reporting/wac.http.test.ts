/**
 * Phase 5 slice 5b (P5-12, P5-29) against real PostgreSQL: the weighted average cost replay of
 * company gold over a fixed history — owners' metal at the mid, a customer BUY realising against the
 * average, a customer SELL and a hedge BUY adding at cost, and a cancelled hedge left out.
 */
import { averageCostToman, proRataRial, valueAtMidRial } from '@sharghi/money';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[wac.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const MID = 24_717_000n;
const TERMS = { mode: 'PREPAY', settlementDays: 1, feePpm: 1000 };

type WacUnit = {
  unit: string;
  quantity: string;
  basisIrr: string;
  averageCostToman: string | null;
  realisedIrr: string;
  realisedToDateIrr: string;
  markIrr: string | null;
  unrealisedIrr: string | null;
  midToman: string | null;
  events: number;
  capitalWithoutMid: number;
};
type Wac = { units: WacUnit[]; unattributedJournals: number };

describe.skipIf(ctx === null)('weighted average cost replay (P5-12, P5-29)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let gm: { cookie: string; id: string };
  let fin: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let treasury: { cookie: string; id: string };
  let cpId: string;
  let today: string;

  const post = (cookie: string, url: string, body: Record<string, unknown> = {}) => t.request('POST', url, { cookie, body });
  const wac = async (from: string, to: string): Promise<Wac> => {
    const res = await t.request('GET', `/v1/staff/finance?from=${from}&to=${to}`, { cookie: desk.cookie });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return (res.json['finance'] as { wac: Wac }).wac;
  };
  const gold = (w: Wac): WacUnit => w.units.find((u) => u.unit === 'XAU750_MG')!;
  async function complete(orderId: string): Promise<void> {
    if ((await f.orderRow(orderId)).state === 'COMPLETED') return;
    expect((await f.desk(gm.cookie, orderId, 'claim')).status).toBe(200);
    const res = await f.desk(gm.cookie, orderId, 'approve');
    expect(res.status, JSON.stringify(res.json)).toBe(200);
  }
  const hedge = (quantity: string) =>
    post(treasury.cookie, '/v1/staff/hedging/trades', {
      side: 'BUY',
      instrument: 'GOLD_750',
      priceToman: (MID - 1_000n).toString(),
      counterpartyId: cpId,
      quantity,
      purposeCode: 'BAND_REBALANCE',
    });

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    // init brings 10 kg of owners' gold and 1,000 coins before any mid is published
    await f.init();
    gm = await f.staff('wac.gm', 'GENERAL_MANAGER');
    fin = await f.staff('wac.fin', 'FINANCE');
    desk = await f.staff('wac.desk', 'DESK');
    treasury = await f.staff('wac.treasury', 'TREASURY');
    today = (await sql<{ d: string }>`SELECT ((now() AT TIME ZONE 'Asia/Tehran')::date)::text AS d`.execute(ctx!.db)).rows[0]!.d;

    const cp = await post(treasury.cookie, '/v1/staff/counterparties', {
      name: 'طلای میانگین',
      type: 'WHOLESALE',
      settlementTerms: TERMS,
      minLot: '1000',
      maxLot: '50000',
      weightToleranceMgPer100g: '50',
      creditLimitIrr: '7000000000',
    });
    expect(cp.status, JSON.stringify(cp.json)).toBe(201);
    expect((await post(fin.cookie, `/v1/staff/approvals/${(cp.json['approval'] as { id: string }).id}/approve`)).status).toBe(200);
    cpId = (cp.json['counterparty'] as { id: string }).id;
  }, 180_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('replays the fixed history: owners’ gold at the mid, a sale realising against the average, buys adding at cost', async () => {
    // the unpriced 10 kg leave again; 100 g come in at the mid
    await f.drainCompany('vault_gold', 'XAU750_MG', 10_000_000n);
    await f.publish('GOLD_750', MID);
    await f.fundCompany('vault_gold', 'XAU750_MG', 100_000n);
    const intake = valueAtMidRial(100_000n, MID, 'GOLD');

    const trader = await f.customer('+989127770019');
    await f.fundIrr(trader.id, 5_000_000_000n);
    const buy = await f.order(trader.cookie, { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '5000' });
    await complete(buy.id);
    const sell = await f.order(trader.cookie, { instrument: 'GOLD_750', side: 'SELL', inputMode: 'QUANTITY', quantity: '2000' });
    await complete(sell.id);
    const h = await hedge('25000');
    expect(h.status, JSON.stringify(h.json)).toBe(201);

    const sold = await f.orderRow(buy.id);
    const bought = await f.orderRow(sell.id);
    const hedgeRow = await ctx!.db.selectFrom('hedge_trades').select(['total_irr']).executeTakeFirstOrThrow();
    // the customer BUY releases 5 % of the 100 g basis
    const released = proRataRial(intake, 5_000n, 100_000n);
    const realised = sold.notional_irr - released;
    const basis = intake - released + bought.notional_irr + hedgeRow.total_irr;
    const quantity = 100_000n - 5_000n + 2_000n + 25_000n;
    const mark = valueAtMidRial(quantity, MID, 'GOLD');

    const w = await wac(today, today);
    expect(gold(w)).toEqual({
      unit: 'XAU750_MG',
      quantity: quantity.toString(),
      basisIrr: basis.toString(),
      averageCostToman: averageCostToman(basis, quantity, 'GOLD')!.toString(),
      realisedIrr: realised.toString(),
      realisedToDateIrr: realised.toString(),
      markIrr: mark.toString(),
      unrealisedIrr: (mark - basis).toString(),
      midToman: MID.toString(),
      // init intake, drain, intake, two orders, one hedge
      events: 6,
      capitalWithoutMid: 1,
    });
    // coins: the 1,000 of init, never priced
    expect(w.units.find((u) => u.unit === 'EMAMI_PC')).toMatchObject({ quantity: '1000', basisIrr: '0', capitalWithoutMid: 1, realisedIrr: '0' });
    expect(w.unattributedJournals).toBe(0);
  });

  it('leaves a cancelled hedge out, and a period before any history is empty', async () => {
    const before = gold(await wac(today, today));
    const h = await hedge('3000');
    expect(h.status, JSON.stringify(h.json)).toBe(201);
    const id = (h.json['trade'] as { id: string }).id;
    const cancelled = await post(fin.cookie, `/v1/staff/hedging/trades/${id}/cancel`, { reason: 'لغو' });
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    expect(gold(await wac(today, today))).toEqual(before);

    const past = gold(await wac('2025-01-01', '2025-01-31'));
    expect(past).toMatchObject({ quantity: '0', basisIrr: '0', averageCostToman: null, realisedIrr: '0', events: 0, markIrr: null });
  });
});
