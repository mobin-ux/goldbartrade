/**
 * Phase 5 slice 5a (P5-11, P5-28) against real PostgreSQL: the finance read model of a period from
 * completed orders, hedge trades, the fee and expense accounts, and the latest journals.
 */
import { customerSpreadRial } from '@sharghi/money';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[finance.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const MID = 24_717_000n;
const TERMS = { mode: 'PREPAY', settlementDays: 1, feePpm: 1000 };

type Finance = {
  period: { from: string; to: string };
  income: { spreadIrr: string; commissionIrr: string; deliveryFeesIrr: string; counterpartyImprovementIrr: string; ordersCounted: number; hedgesCounted: number; hedgesWithoutMid: number };
  counterpartyFeesIrr: string;
  expenses: { totalIrr: string; byGroup: Array<{ group: string; amountIrr: string }> };
  netBeforeTaxIrr: string;
  goldEquivalent: { mg: string; midToman: string } | null;
  goldAcquiredMg: string;
  companyGoldMg: { start: string; end: string };
};

describe.skipIf(ctx === null)('finance read model (P5-11, P5-28)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let gm: { cookie: string; id: string };
  let fin: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let trader: { cookie: string; id: string };
  let today: string;
  let hedgeFee: bigint;

  const post = (cookie: string, url: string, body: Record<string, unknown> = {}) => t.request('POST', url, { cookie, body });
  const finance = async (from: string, to: string): Promise<Finance> => {
    const res = await t.request('GET', `/v1/staff/finance?from=${from}&to=${to}`, { cookie: desk.cookie });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return res.json['finance'] as Finance;
  };
  async function approve(res: { status: number; json: Record<string, unknown> }, checker = gm): Promise<void> {
    expect(res.status, JSON.stringify(res.json)).toBe(202);
    expect((await post(checker.cookie, `/v1/staff/approvals/${(res.json['approval'] as { id: string }).id}/approve`)).status).toBe(200);
  }
  async function complete(orderId: string): Promise<void> {
    if ((await f.orderRow(orderId)).state === 'COMPLETED') return;
    expect((await f.desk(gm.cookie, orderId, 'claim')).status).toBe(200);
    const res = await f.desk(gm.cookie, orderId, 'approve');
    expect(res.status, JSON.stringify(res.json)).toBe(200);
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    gm = await f.staff('fn.gm', 'GENERAL_MANAGER');
    fin = await f.staff('fn.fin', 'FINANCE');
    desk = await f.staff('fn.desk', 'DESK');
    const treasury = await f.staff('fn.treasury', 'TREASURY');
    trader = await f.customer('+989127770009');
    await f.fundIrr(trader.id, 5_000_000_000n);
    await f.fundMetal(trader.id, 'XAU750_MG', 5_000n);
    await f.publish('GOLD_750', MID);
    today = (await sql<{ d: string }>`SELECT ((now() AT TIME ZONE 'Asia/Tehran')::date)::text AS d`.execute(ctx!.db)).rows[0]!.d;

    await complete((await f.order(trader.cookie, { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '1000' })).id);
    await complete((await f.order(trader.cookie, { instrument: 'GOLD_750', side: 'SELL', inputMode: 'QUANTITY', quantity: '2000' })).id);

    await approve(await post(fin.cookie, '/v1/staff/capital-movements', { direction: 'INJECTION', amountIrr: '100000000', trackingNumber: 'FN-CAP-1', note: 'سرمایه' }));
    const paidAt = (await sql<{ now: Date }>`SELECT now() AS now`.execute(ctx!.db)).rows[0]!.now.toISOString();
    await approve(await post(fin.cookie, '/v1/staff/expenses', { category: 'RENT', amountIrr: '1000000', trackingNumber: 'FN-EXP-1', paidAt, description: 'اجاره' }));

    const cp = await post(treasury.cookie, '/v1/staff/counterparties', {
      name: 'طلای بازار مرکزی',
      type: 'WHOLESALE',
      settlementTerms: TERMS,
      minLot: '1000',
      maxLot: '50000',
      weightToleranceMgPer100g: '50',
      creditLimitIrr: '7000000000',
    });
    expect(cp.status, JSON.stringify(cp.json)).toBe(201);
    expect((await post(fin.cookie, `/v1/staff/approvals/${(cp.json['approval'] as { id: string }).id}/approve`)).status).toBe(200);
    // 25 g bought 1,000 Toman/g under the mid: 250,000 IRR better than the market
    const hedge = await post(treasury.cookie, '/v1/staff/hedging/trades', {
      side: 'BUY',
      instrument: 'GOLD_750',
      priceToman: (MID - 1_000n).toString(),
      counterpartyId: (cp.json['counterparty'] as { id: string }).id,
      quantity: '25000',
      purposeCode: 'BAND_REBALANCE',
    });
    expect(hedge.status, JSON.stringify(hedge.json)).toBe(201);
    const row = await ctx!.db.selectFrom('hedge_trades').select(['reference_mid_toman', 'fee_irr']).executeTakeFirstOrThrow();
    expect(row.reference_mid_toman).toBe(MID);
    hedgeFee = row.fee_irr;
  }, 180_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('reports the period: spread, commission, improvement, expenses, net and its gold equivalent', async () => {
    const orders = await sql<{ side: 'BUY' | 'SELL'; quantity: bigint; notional_irr: bigint; reference_mid_toman: bigint; fee_irr: bigint }>`
      SELECT side, quantity, notional_irr, reference_mid_toman, fee_irr FROM orders WHERE state = 'COMPLETED'`.execute(ctx!.db);
    expect(orders.rows).toHaveLength(2);
    const spread = orders.rows.reduce((s, o) => s + customerSpreadRial(o.side, o.notional_irr, o.quantity, o.reference_mid_toman, 'GOLD'), 0n);
    const fees = orders.rows.reduce((s, o) => s + o.fee_irr, 0n);

    const v = await finance(today, today);
    expect(v.income).toEqual({
      spreadIrr: spread.toString(),
      commissionIrr: fees.toString(),
      deliveryFeesIrr: '0',
      counterpartyImprovementIrr: '250000',
      ordersCounted: 2,
      hedgesCounted: 1,
      hedgesWithoutMid: 0,
    });
    expect(v.counterpartyFeesIrr).toBe(hedgeFee.toString());
    expect(v.expenses.totalIrr).toBe('1000000');
    expect(v.expenses.byGroup.find((g) => g.group === 'RENT')).toEqual({ group: 'RENT', amountIrr: '1000000' });
    const net = spread + fees + 250_000n - 1_000_000n;
    expect(v.netBeforeTaxIrr).toBe(net.toString());
    expect(v.goldEquivalent).toMatchObject({ midToman: MID.toString(), mg: ((net * 1000n) / (MID * 10n)).toString() });
    // the hedge's gold has not been delivered yet
    expect(v.goldAcquiredMg).toBe('0');
  });

  it('a period without activity is empty; a reversed period is refused', async () => {
    const v = await finance('2025-01-01', '2025-01-31');
    expect(v.income).toMatchObject({ spreadIrr: '0', commissionIrr: '0', ordersCounted: 0, hedgesCounted: 0 });
    expect(v.expenses.totalIrr).toBe('0');
    expect((await t.request('GET', '/v1/staff/finance?from=2025-02-01&to=2025-01-01', { cookie: desk.cookie })).status).toBe(400);
    expect((await t.request('GET', `/v1/staff/finance?from=${today}&to=${today}`, { cookie: trader.cookie })).status).toBe(401);
  });

  it('lists the latest journals newest first, naming staff only, and pages back', async () => {
    const first = await t.request('GET', '/v1/staff/ledger/journals?limit=3', { cookie: desk.cookie });
    expect(first.status).toBe(200);
    const page = first.json['journals'] as Array<{ number: string; type: string; actorType: string; actorName: string | null; debits: Array<{ unit: string; amount: string }> }>;
    expect(page).toHaveLength(3);
    const numbers = page.map((j) => BigInt(j.number));
    expect([...numbers].sort((a, b) => (a > b ? -1 : 1))).toEqual(numbers);
    const opened = page.find((j) => j.type === 'HEDGE_TRADE_OPEN')!;
    expect(opened.actorName).toBe('fn.treasury');
    expect(opened.debits.map((d) => d.unit).sort()).toEqual(['IRR', 'XAU750_MG']);
    const next = await t.request('GET', `/v1/staff/ledger/journals?limit=3&before=${page[2]!.number}`, { cookie: desk.cookie });
    const older = next.json['journals'] as Array<{ number: string; actorType: string; actorName: string | null }>;
    expect(older.every((j) => BigInt(j.number) < numbers[2]!)).toBe(true);
    const all = (await t.request('GET', '/v1/staff/ledger/journals?limit=100', { cookie: desk.cookie })).json['journals'] as Array<{ actorType: string; actorName: string | null }>;
    expect(all.filter((j) => j.actorType === 'customer').every((j) => j.actorName === null)).toBe(true);
  });

  it('exports every ledger line of the period as CSV with a BOM, customers summed and unnamed, and audits it', async () => {
    const res = await t.app.inject({ method: 'GET', url: `/v1/staff/finance/export?from=${today}&to=${today}`, headers: { cookie: desk.cookie } });
    expect(res.statusCode).toBe(200);
    expect(String(res.headers['content-type'])).toContain('text/csv');
    const body = res.body;
    expect(body.charCodeAt(0)).toBe(0xfeff);
    const lines = body.slice(1).trimEnd().split('\r\n');
    expect(lines[0]).toBe('journal_number,posted_at_tehran,journal_type,causation_type,causation_id,account_owner,account_kind,unit,debit,credit');
    const rows = lines.slice(1).map((l) => l.split(','));
    // debits equal credits per unit, as in the ledger
    for (const unit of ['IRR', 'XAU750_MG']) {
      const mine = rows.filter((r) => r[7] === unit);
      expect(mine.reduce((s, r) => s + BigInt(r[8]!), 0n)).toBe(mine.reduce((s, r) => s + BigInt(r[9]!), 0n));
    }
    expect(rows.some((r) => r[2] === 'HEDGE_TRADE_OPEN')).toBe(true);
    expect(body).not.toContain(trader.id);
    const audited = await ctx!.db.selectFrom('audit_events').select(['actor_id', 'after_json']).where('action', '=', 'finance.exported').execute();
    expect(audited).toHaveLength(1);
    expect(audited[0]!.actor_id).toBe(desk.id);
    expect((await t.request('GET', `/v1/staff/finance/export?from=${today}&to=${today}`, { cookie: trader.cookie })).status).toBe(401);
  });
});
