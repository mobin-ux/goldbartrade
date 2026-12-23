import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { TradingFixture, type OrderJson } from '../../../test-support/trading-fixture.js';
import { hasOpenCountDiff } from '../inventory/application/count-flag.js';

/**
 * Phase 4 slices 3–4: hedge trades with cash / gold legs and their journals, pieces from a gold
 * leg, discrepancy → ASSAY_DIFF, cancel by a second person, allocations (M:N) and the proposal.
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[hedging.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

interface TradeJson {
  id: string;
  humanCode: string;
  state: string;
  totalIrr: string;
  allocatedQty: string;
  cashLeg: { state: string; direction: string };
  goldLeg: { state: string; actualQty: string | null; discrepancyQty: string | null; toleranceQty: string | null; pieceIds: string[] };
  allocations: { id: string; orderId: string; quantity: string }[];
}
type Staff = { cookie: string; id: string };

const TERMS = { mode: 'PREPAY', settlementDays: 1, feePpm: 1000 };
const PRICE = '24640000';

describe.skipIf(ctx === null)('Phase 4 slices 3–4: hedging on real PostgreSQL', () => {
  let t: TestApp;
  let f: TradingFixture;
  let treasury: Staff;
  let finance: Staff;
  let gm: Staff;
  let desk: Staff;
  let amin: string;
  let central: string;
  let nikan: string;
  let buyOrders: OrderJson[];
  let sellOrder: OrderJson;

  const post = (cookie: string, url: string, body: unknown = {}, key?: string) => t.request('POST', url, { cookie, body, ...(key ? { key } : {}) });
  const trade = (r: { json: Record<string, unknown> }) => r.json['trade'] as TradeJson;

  async function counterparty(name: string, credit: string, extra: Record<string, unknown> = {}): Promise<string> {
    const res = await post(treasury.cookie, '/v1/staff/counterparties', { name, type: 'WHOLESALE', settlementTerms: TERMS, minLot: '1000', maxLot: '50000', weightToleranceMgPer100g: '50', creditLimitIrr: credit, ...extra });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    expect((await post(finance.cookie, `/v1/staff/approvals/${(res.json['approval'] as { id: string }).id}/approve`)).status).toBe(200);
    return (res.json['counterparty'] as { id: string }).id;
  }

  async function openSafe(purpose: 'INTAKE' | 'OUTBOUND'): Promise<string> {
    const req = await post(treasury.cookie, '/v1/staff/safe/open', { purpose });
    const id = (req.json['session'] as { id: string }).id;
    expect((await post(finance.cookie, `/v1/staff/safe/${id}/confirm`)).status).toBe(200);
    return id;
  }

  const create = (cookie: string, body: Record<string, unknown>, key?: string) =>
    post(cookie, '/v1/staff/hedging/trades', { side: 'BUY', instrument: 'GOLD_750', priceToman: PRICE, ...body }, key);

  const cpRow = (id: string) => ctx!.db.selectFrom('counterparties').selectAll().where('id', '=', id).executeTakeFirstOrThrow();

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    treasury = await f.staff('hd.treasury', 'TREASURY');
    finance = await f.staff('hd.finance', 'FINANCE');
    gm = await f.staff('hd.gm', 'GENERAL_MANAGER');
    desk = await f.staff('hd.desk', 'DESK');
    amin = await counterparty('زرگری امین', '7000000000');
    central = await counterparty('طلای بازار مرکزی', '30000000000', { settlementTerms: { ...TERMS, feePpm: 0 } });
    nikan = await counterparty('کارگاه آبشده نیکان', '30000000000', { settlementTerms: { ...TERMS, feePpm: 0, settlementDays: 2 }, maxLot: '200000' });
    const trader = await f.customer('+989127661001', 'مریم کاظمی');
    await f.fundIrr(trader.id, 50_000_000_000n);
    await f.fundMetal(trader.id, 'XAU750_MG', 5_000n);
    buyOrders = [
      await f.order(trader.cookie, { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '3000' }),
      await f.order(trader.cookie, { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '4000' }),
    ];
    sellOrder = await f.order(trader.cookie, { instrument: 'GOLD_750', side: 'SELL', inputMode: 'QUANTITY', quantity: '2000' });
  }, 90_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  describe('slice 3: trades, legs and journals', () => {
    let t1: TradeJson;

    it('refuses without purpose / allocation, outside lots, beyond credit; needs trade_counterparties', async () => {
      expect((await create(treasury.cookie, { counterpartyId: amin, quantity: '25000' })).status).toBe(400);
      expect((await create(treasury.cookie, { counterpartyId: amin, quantity: '60000', purposeCode: 'BAND_REBALANCE' })).json['code']).toBe('LOT_OUT_OF_RANGE');
      expect((await create(treasury.cookie, { counterpartyId: amin, quantity: '30000', purposeCode: 'BAND_REBALANCE' })).json['code']).toBe('CREDIT_LIMIT_EXCEEDED');
      expect((await create(finance.cookie, { counterpartyId: amin, quantity: '25000', purposeCode: 'BAND_REBALANCE' })).status).toBe(403);
      expect((await create(treasury.cookie, { counterpartyId: amin, instrument: 'EMAMI_COIN', quantity: '2', purposeCode: 'COIN_REBALANCE' })).json['code']).toBe('VALIDATION');
      expect(await ctx!.db.selectFrom('hedge_trades').select('id').execute()).toEqual([]);
    });

    it('BUY opens receivable / payable through the positions; replay creates nothing more', async () => {
      const key = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f7c01';
      const body = { counterpartyId: amin, quantity: '25000', purposeCode: 'BAND_REBALANCE' };
      const res = await create(treasury.cookie, body, key);
      expect(res.status, JSON.stringify(res.json)).toBe(201);
      t1 = trade(res);
      // 25 g × 24,640,000 Toman = 6,160,000,000 IRR + 0.1% fee
      expect(t1).toMatchObject({ humanCode: 'H-0001', state: 'OPEN', totalIrr: '6166160000', cashLeg: { state: 'PENDING', direction: 'PAY' }, goldLeg: { state: 'PENDING_DELIVERY' } });
      expect((await create(treasury.cookie, body, key)).headers['idempotency-replayed']).toBe('true');
      expect(await f.companyBalance('counterparty_gold_receivable', 'XAU750_MG')).toBe(25_000n);
      expect(await f.companyBalance('counterparty_cash_payable', 'IRR')).toBe(6_166_160_000n);
      expect((await cpRow(amin)).credit_used_irr).toBe(6_166_160_000n);
      // the next 5 g would take credit use to 7.4 bn > 7 bn
      expect((await create(treasury.cookie, { counterpartyId: amin, quantity: '5000', purposeCode: 'OTHER' })).json['code']).toBe('CREDIT_LIMIT_EXCEEDED');
      await f.assertLedgerSound();
    });

    it('pays the cash leg from the operating bank', async () => {
      expect((await post(treasury.cookie, `/v1/staff/hedging/trades/${t1.id}/cash/receive`)).json['code']).toBe('ILLEGAL_STATE');
      const bank = await f.companyBalance('operating_bank', 'IRR');
      const paid = await post(treasury.cookie, `/v1/staff/hedging/trades/${t1.id}/cash/pay`, { bankReference: 'PAYA-7781', trackingNumber: 'HDG-PAY-0001' });
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect(trade(paid)).toMatchObject({ state: 'OPEN', cashLeg: { state: 'PAID', trackingNumber: 'HDG-PAY-0001' } });
      // P5-19/P5-20: the payment's tracking number is registered for statement matching
      const ref = await ctx!.db.selectFrom('company_bank_references').select(['bank_code', 'source_type']).where('tracking_number', '=', 'HDG-PAY-0001').executeTakeFirstOrThrow();
      expect(ref).toEqual({ bank_code: '017', source_type: 'hedge_cash_leg' });
      expect(await f.companyBalance('operating_bank', 'IRR')).toBe(bank - 6_166_160_000n);
      expect(await f.companyBalance('counterparty_cash_payable', 'IRR')).toBe(0n);
      expect((await post(treasury.cookie, `/v1/staff/hedging/trades/${t1.id}/cash/pay`)).json['code']).toBe('ILLEGAL_STATE');
    });

    it('gold arrives within tolerance as FREE pieces in an INTAKE session; the trade settles', async () => {
      const pieces = [
        { kind: 'MELTED', scaleWeightMg: '12500', purityPpt: '750', assayCode: '90001', location: 'قفسه ۳' },
        { kind: 'MELTED', scaleWeightMg: '12495', purityPpt: '750', assayCode: '90002', location: 'قفسه ۳' },
      ];
      const pending = await post(treasury.cookie, '/v1/staff/safe/open', { purpose: 'INTAKE' });
      const pendingId = (pending.json['session'] as { id: string }).id;
      expect((await post(treasury.cookie, `/v1/staff/hedging/trades/${t1.id}/gold/receive`, { safeSessionId: pendingId, pieces })).json['code']).toBe('SAFE_SESSION_REQUIRED');
      expect((await post(desk.cookie, `/v1/staff/hedging/trades/${t1.id}/gold/receive`, { safeSessionId: pendingId, pieces })).status).toBe(403);
      const session = await openSafe('INTAKE');
      const vault = await f.companyBalance('vault_gold', 'XAU750_MG');
      const res = await post(treasury.cookie, `/v1/staff/hedging/trades/${t1.id}/gold/receive`, { safeSessionId: session, pieces });
      expect(res.status, JSON.stringify(res.json)).toBe(200);
      // 24,995 received vs 25,000: −5 mg within floor(25,000 × 50 / 100,000) = 12 mg
      expect(trade(res)).toMatchObject({ state: 'SETTLED', goldLeg: { state: 'DELIVERED', actualQty: '24995', discrepancyQty: '-5', toleranceQty: '12' } });
      expect(await f.companyBalance('vault_gold', 'XAU750_MG')).toBe(vault + 24_995n);
      expect(await f.companyBalance('counterparty_gold_receivable', 'XAU750_MG')).toBe(0n);
      const rows = await ctx!.db.selectFrom('inventory_pieces').selectAll().where('source_hedge_leg_id', 'is not', null).orderBy('code').execute();
      expect(rows.map((r) => [r.code, r.status, r.eq750_mg])).toEqual([
        ['P-0001', 'FREE', 12_500n],
        ['P-0002', 'FREE', 12_495n],
      ]);
      expect(rows.every((r) => r.intake_journal_id !== null)).toBe(true);
      // AdminTreasury names where H- gold came from
      const listed = await t.request('GET', '/v1/staff/inventory/pieces?q=P-000', {
        cookie: desk.cookie,
      });
      expect(
        (listed.json['pieces'] as Array<{ code: string; sourceName: string | null }>).map((p) => [
          p.code,
          p.sourceName,
        ]),
      ).toEqual([
        ['P-0002', 'زرگری امین'],
        ['P-0001', 'زرگری امین'],
      ]);
      expect((await cpRow(amin)).credit_used_irr).toBe(0n);
      const journals = await ctx!.db.selectFrom('ledger_journals').select('type').where('causation_type', '=', 'hedge_trade').where('causation_id', '=', t1.id).orderBy('human_number').execute();
      expect(journals.map((j) => j.type)).toEqual(['HEDGE_TRADE_OPEN', 'HEDGE_CASH_PAY', 'HEDGE_GOLD_RECEIVE']);
      await post(treasury.cookie, `/v1/staff/safe/${session}/close`);
      await f.assertLedgerSound();
    });

    it('SELL: pieces leave in an OUTBOUND session first, the cash arrives second', async () => {
      const res = await create(treasury.cookie, { counterpartyId: central, side: 'SELL', quantity: '12500', priceToman: '24671000', purposeCode: 'BAND_REBALANCE' });
      expect(res.status, JSON.stringify(res.json)).toBe(201);
      const t2 = trade(res);
      expect(t2).toMatchObject({ humanCode: 'H-0002', cashLeg: { direction: 'RECEIVE' } });
      expect(await f.companyBalance('counterparty_gold_payable', 'XAU750_MG')).toBe(12_500n);
      const piece = (await ctx!.db.selectFrom('inventory_pieces').select('id').where('code', '=', 'P-0001').executeTakeFirstOrThrow()).id;
      const intake = await openSafe('INTAKE');
      expect((await post(treasury.cookie, `/v1/staff/hedging/trades/${t2.id}/gold/deliver`, { safeSessionId: intake, pieceIds: [piece] })).json['code']).toBe('SAFE_SESSION_REQUIRED');
      expect((await post(treasury.cookie, `/v1/staff/hedging/trades/${t1.id}/gold/deliver`, { safeSessionId: intake, pieceIds: [piece] })).json['code']).toBe('ILLEGAL_STATE');
      const out = await openSafe('OUTBOUND');
      const vault = await f.companyBalance('vault_gold', 'XAU750_MG');
      const delivered = await post(treasury.cookie, `/v1/staff/hedging/trades/${t2.id}/gold/deliver`, { safeSessionId: out, pieceIds: [piece] });
      expect(delivered.status, JSON.stringify(delivered.json)).toBe(200);
      expect(trade(delivered)).toMatchObject({ state: 'OPEN', goldLeg: { state: 'DELIVERED', discrepancyQty: '0' } });
      expect(await f.companyBalance('vault_gold', 'XAU750_MG')).toBe(vault - 12_500n);
      const p = await ctx!.db.selectFrom('inventory_pieces').selectAll().where('id', '=', piece).executeTakeFirstOrThrow();
      expect([p.status, p.reserved_for_delivery_id]).toEqual(['DELIVERED', (await ctx!.db.selectFrom('hedge_gold_legs').select('id').where('hedge_trade_id', '=', t2.id).executeTakeFirstOrThrow()).id]);
      // a tracking number already recorded at this bank is refused and nothing is settled
      const reused = await post(treasury.cookie, `/v1/staff/hedging/trades/${t2.id}/cash/receive`, { trackingNumber: 'HDG-PAY-0001' });
      expect(reused.status).toBe(409);
      expect(reused.json['code']).toBe('DUPLICATE_TRACKING_NUMBER');
      // without a tracking number the leg still settles (the statement line then needs a manual match)
      const received = await post(treasury.cookie, `/v1/staff/hedging/trades/${t2.id}/cash/receive`);
      expect(trade(received)).toMatchObject({ state: 'SETTLED', cashLeg: { state: 'RECEIVED', trackingNumber: null } });
      expect(await f.companyBalance('counterparty_cash_receivable', 'IRR')).toBe(0n);
      await post(treasury.cookie, `/v1/staff/safe/${out}/close`);
      await post(treasury.cookie, `/v1/staff/safe/${intake}/close`);
      await f.assertLedgerSound();
    });

    it('a short delivery beyond tolerance → DISCREPANCY + ASSAY_DIFF (count flag unaffected)', async () => {
      const t3 = trade(await create(treasury.cookie, { counterpartyId: nikan, quantity: '10000', priceToman: '24630000', purposeCode: 'BAND_REBALANCE' }));
      const session = await openSafe('INTAKE');
      // the same bar entered twice in one receipt: nothing is taken in (P4-41)
      const bar = { kind: 'MELTED', scaleWeightMg: '5000', purityPpt: '750', assayCode: '90009', lab: 'آزمایشگاه الف', location: 'قفسه ۱' };
      const stock = await f.companyBalance('vault_gold', 'XAU750_MG');
      const twice = await post(treasury.cookie, `/v1/staff/hedging/trades/${t3.id}/gold/receive`, { safeSessionId: session, pieces: [bar, bar] });
      expect(twice.status, JSON.stringify(twice.json)).toBe(409);
      expect(twice.json['code']).toBe('PIECE_ALREADY_REGISTERED');
      expect(await f.companyBalance('vault_gold', 'XAU750_MG')).toBe(stock);
      const res = await post(treasury.cookie, `/v1/staff/hedging/trades/${t3.id}/gold/receive`, {
        safeSessionId: session,
        pieces: [{ kind: 'MELTED', scaleWeightMg: '9900', purityPpt: '740', assayCode: '90010', lab: 'آزمایشگاه الف', location: 'قفسه ۱' }],
      });
      expect(res.status, JSON.stringify(res.json)).toBe(200);
      // floor(9,900 × 740 / 750) = 9,768 → −232 mg, tolerance 5 mg
      expect(trade(res)).toMatchObject({ state: 'OPEN', goldLeg: { state: 'DISCREPANCY', actualQty: '9768', discrepancyQty: '-232', toleranceQty: '5' } });
      const paid = await post(treasury.cookie, `/v1/staff/hedging/trades/${t3.id}/cash/pay`);
      expect(trade(paid).state).toBe('DISCREPANCY');
      const items = await ctx!.db.selectFrom('reconciliation_items').selectAll().where('kind', '=', 'ASSAY_DIFF').execute();
      expect(items.map((i) => [i.state, i.unit, i.amount, i.ref_type])).toEqual([['OPEN', 'XAU750_MG', -232n, 'hedge_gold_leg']]);
      expect(await hasOpenCountDiff(ctx!.db)).toBe(false);
      expect((await cpRow(nikan)).credit_used_irr).toBe(0n);
      const score = await cpRow(nikan);
      expect(score.metrics_json).toMatchObject({ trades: 1, assayDiffRatePpm: 1_000_000 });
      await post(treasury.cookie, `/v1/staff/safe/${session}/close`);
      await f.assertLedgerSound();
    });

    it('cancel: only a second person with second-approval rights, before any leg moved', async () => {
      const t4 = trade(await create(treasury.cookie, { counterpartyId: amin, quantity: '5000', purposeCode: 'OTHER' }));
      expect((await post(treasury.cookie, `/v1/staff/hedging/trades/${t4.id}/cancel`, { reason: 'قیمت تغییر کرد' })).status).toBe(403);
      const own = trade(await create(gm.cookie, { counterpartyId: amin, quantity: '1000', purposeCode: 'OTHER' }));
      const used = (await cpRow(amin)).credit_used_irr;
      expect((await post(gm.cookie, `/v1/staff/hedging/trades/${own.id}/cancel`, { reason: 'x' })).json['code']).toBe('MAKER_CHECKER_VIOLATION');
      const cancelled = await post(finance.cookie, `/v1/staff/hedging/trades/${t4.id}/cancel`, { reason: 'قیمت تغییر کرد' });
      expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
      expect(trade(cancelled)).toMatchObject({ state: 'CANCELLED', cashLeg: { state: 'CANCELLED' }, goldLeg: { state: 'CANCELLED' } });
      expect((await cpRow(amin)).credit_used_irr).toBe(used - BigInt(t4.totalIrr));
      const journals = await ctx!.db.selectFrom('ledger_journals').select(['type', 'reverses_journal_id']).where('causation_id', '=', t4.id).orderBy('human_number').execute();
      expect(journals.map((j) => j.type)).toEqual(['HEDGE_TRADE_OPEN', 'REVERSAL:HEDGE_TRADE_OPEN']);
      const settled = (await ctx!.db.selectFrom('hedge_trades').select('id').where('human_code', '=', 'H-0001').executeTakeFirstOrThrow()).id;
      expect((await post(finance.cookie, `/v1/staff/hedging/trades/${settled}/cancel`, { reason: 'x' })).json['code']).toBe('ILLEGAL_STATE');
      expect((await post(gm.cookie, `/v1/staff/hedging/trades/${own.id}/cash/pay`)).status).toBe(200);
      expect((await post(finance.cookie, `/v1/staff/hedging/trades/${own.id}/cancel`, { reason: 'x' })).json['code']).toBe('ILLEGAL_STATE');
      await f.assertLedgerSound();
    });

    it('a suspended counterparty takes no new trades; the database freezes trade terms', async () => {
      const req = await post(treasury.cookie, `/v1/staff/counterparties/${amin}/suspend`, { reason: 'تعلیق' });
      expect((await post(gm.cookie, `/v1/staff/approvals/${(req.json['approval'] as { id: string }).id}/approve`)).status).toBe(200);
      expect((await create(treasury.cookie, { counterpartyId: amin, quantity: '1000', purposeCode: 'OTHER' })).json['code']).toBe('COUNTERPARTY_UNAVAILABLE');
      const open = (await ctx!.db.selectFrom('hedge_trades').select('id').where('state', '=', 'OPEN').executeTakeFirstOrThrow()).id;
      await expect(sql`UPDATE hedge_trades SET quantity = 1, version = version + 1 WHERE id = ${open}`.execute(ctx!.db)).rejects.toThrow(/immutable/);
      await expect(sql`DELETE FROM hedge_gold_legs WHERE hedge_trade_id = ${open}`.execute(ctx!.db)).rejects.toThrow();
      const list = await t.request('GET', '/v1/staff/hedging/trades?state=SETTLED', { cookie: desk.cookie });
      expect((list.json['trades'] as TradeJson[]).map((x) => x.humanCode).sort()).toEqual(['H-0001', 'H-0002']);
      const detail = await t.request('GET', `/v1/staff/counterparties/${central}`, { cookie: desk.cookie });
      expect((detail.json['counterparty'] as { recentTrades: unknown[] }).recentTrades).toHaveLength(1);
    });
  });

  describe('slice 4: allocations and the proposal', () => {
    let a: TradeJson;
    let b: TradeJson;

    it('allocates customer orders M:N within trade and order quantities', async () => {
      a = trade(await create(treasury.cookie, { counterpartyId: central, quantity: '5000', allocations: [{ orderId: buyOrders[0]!.id, quantity: '3000' }] }));
      expect(a).toMatchObject({ allocatedQty: '3000' });
      expect(a.allocations.map((x) => x.orderId)).toEqual([buyOrders[0]!.id]);
      b = trade(await create(treasury.cookie, { counterpartyId: nikan, quantity: '6000', priceToman: '24630000', purposeCode: 'B2B_FILL' }));
      const url = `/v1/staff/hedging/trades/${b.id}/allocations`;
      expect((await post(treasury.cookie, url, { allocations: [{ orderId: buyOrders[0]!.id, quantity: '1' }] })).json['code']).toBe('ALLOCATION_EXCEEDED'); // order fully hedged
      expect((await post(treasury.cookie, url, { allocations: [{ orderId: sellOrder.id, quantity: '1000' }] })).json['code']).toBe('VALIDATION'); // wrong side
      expect((await post(treasury.cookie, url, { allocations: [{ orderId: buyOrders[1]!.id, quantity: '7000' }] })).json['code']).toBe('ALLOCATION_EXCEEDED');
      const ok = await post(treasury.cookie, url, { allocations: [{ orderId: buyOrders[1]!.id, quantity: '4000' }] });
      expect(ok.status, JSON.stringify(ok.json)).toBe(200);
      expect((await post(treasury.cookie, `/v1/staff/hedging/trades/${a.id}/allocations`, { allocations: [{ orderId: buyOrders[1]!.id, quantity: '1' }] })).json['code']).toBe('ALLOCATION_EXCEEDED');
      // order 0 split across two trades (M:N)
      const release = await post(treasury.cookie, `/v1/staff/hedging/trades/${a.id}/allocations/${a.allocations[0]!.id}/release`, { reason: 'تقسیم' });
      expect(release.json['code']).toBe('PURPOSE_CODE_REQUIRED');
      const released = await post(treasury.cookie, `/v1/staff/hedging/trades/${a.id}/allocations/${a.allocations[0]!.id}/release`, { reason: 'تقسیم', purposeCode: 'B2B_FILL' });
      expect(trade(released)).toMatchObject({ allocatedQty: '0', allocations: [] });
      await post(treasury.cookie, `/v1/staff/hedging/trades/${a.id}/allocations`, { allocations: [{ orderId: buyOrders[0]!.id, quantity: '1000' }] });
      const both = await post(treasury.cookie, url, { allocations: [{ orderId: buyOrders[0]!.id, quantity: '2000' }] });
      expect(trade(both).allocatedQty).toBe('6000');
      const live = await ctx!.db.selectFrom('hedge_allocations').select(['hedge_trade_id', 'quantity']).where('order_id', '=', buyOrders[0]!.id).where('released_at', 'is', null).execute();
      expect(live.map((x) => x.quantity).sort()).toEqual([1000n, 2000n]);
      await expect(sql`DELETE FROM hedge_allocations WHERE order_id = ${buyOrders[0]!.id}`.execute(ctx!.db)).rejects.toThrow();
    });

    const quotes = () => [
      { counterpartyId: nikan, priceToman: '24630000', availableQty: '50000' },
      { counterpartyId: central, priceToman: '24655000', availableQty: '30000' },
      { counterpartyId: amin, priceToman: '24668000', availableQty: '12000' },
    ];

    it('ranks the quotes deterministically and suggests a split', async () => {
      const res = await post(desk.cookie, '/v1/staff/hedging/proposal', { instrument: 'GOLD_750', side: 'SELL', quantity: '20000', quotes: quotes() });
      expect(res.status, JSON.stringify(res.json)).toBe(200);
      const p = res.json['proposal'] as { policy: string; lines: { name: string; rank: number; eligible: boolean; ineligibleReason: string | null; suggestedQty: string }[]; unfilledQty: string };
      expect(p.policy).toBe('NET');
      // amin is suspended → ineligible; SELL takes the highest effective price first
      expect(p.lines.map((l) => [l.rank, l.name, l.ineligibleReason, l.suggestedQty])).toEqual([
        [1, 'طلای بازار مرکزی', null, '20000'],
        [2, 'کارگاه آبشده نیکان', null, '0'],
        [3, 'زرگری امین', 'NOT_ACTIVE', '0'],
      ]);
      const avg = res.json['proposal'] as {
        averageEffectivePriceToman: string | null;
        lines: { effectivePriceToman: string }[];
      };
      expect(avg.averageEffectivePriceToman).toBe(avg.lines[0]!.effectivePriceToman);
      const ov = await t.request('GET', '/v1/staff/hedging', { cookie: desk.cookie });
      const book = (
        ov.json['hedging'] as {
          book: {
            openLongMg: string;
            openShortMg: string;
            openExposureToman: string;
            oldestOpenAt: string | null;
          };
        }
      ).book;
      expect(book.openLongMg).toMatch(/^[0-9]+$/);
      expect(book.oldestOpenAt === null || !Number.isNaN(Date.parse(book.oldestOpenAt))).toBe(true);
      const again = await post(desk.cookie, '/v1/staff/hedging/proposal', {
        instrument: 'GOLD_750',
        side: 'SELL',
        quantity: '20000',
        quotes: quotes().reverse(),
      });
      expect(again.json['proposal']).toEqual(res.json['proposal']);
      expect((await post(finance.cookie, '/v1/staff/hedging/proposal', { instrument: 'GOLD_750', side: 'SELL', quantity: '20000', quotes: quotes() })).status).toBe(403);
    });

    it('accepting above the back-to-back threshold: NET needs a reason; trades link to the decision', async () => {
      const body = { instrument: 'GOLD_750', side: 'BUY', quantity: '70000', quotes: quotes(), purposeCode: 'B2B_FILL' };
      const preview = await post(desk.cookie, '/v1/staff/hedging/proposal', body);
      const p = preview.json['proposal'] as { policy: string; lines: { counterpartyId: string; suggestedQty: string }[] };
      expect(p.policy).toBe('BACK_TO_BACK');
      expect(p.lines.filter((l) => l.suggestedQty !== '0').map((l) => [l.counterpartyId, l.suggestedQty])).toEqual([
        [nikan, '50000'],
        [central, '20000'],
      ]);
      const lines = [
        { counterpartyId: nikan, quantity: '50000' },
        { counterpartyId: central, quantity: '20000' },
      ];
      expect((await post(desk.cookie, '/v1/staff/hedging/proposal/accept', { ...body, chosenPolicy: 'NET', lines })).json['code']).toBe('VALIDATION');
      expect((await post(desk.cookie, '/v1/staff/hedging/proposal/accept', { ...body, chosenPolicy: 'BACK_TO_BACK', lines: [{ counterpartyId: amin, quantity: '5000' }] })).json['code']).toBe('COUNTERPARTY_UNAVAILABLE');
      const before = await ctx!.db.selectFrom('hedge_trades').select('id').execute();
      const res = await post(desk.cookie, '/v1/staff/hedging/proposal/accept', { ...body, chosenPolicy: 'NET', reason: 'بازار آرام؛ نت در محدوده', lines });
      expect(res.status, JSON.stringify(res.json)).toBe(201);
      expect(res.json['decision']).toMatchObject({ suggestedPolicy: 'BACK_TO_BACK', chosenPolicy: 'NET', deviatesFromProposal: false });
      const trades = res.json['trades'] as TradeJson[];
      expect(trades.map((x) => x.state)).toEqual(['OPEN', 'OPEN']);
      const decisionId = (res.json['decision'] as { id: string }).id;
      const linked = await ctx!.db.selectFrom('hedge_trades').select('quantity').where('proposal_decision_id', '=', decisionId).orderBy('quantity').execute();
      expect(linked.map((x) => x.quantity)).toEqual([20_000n, 50_000n]);
      expect((await ctx!.db.selectFrom('hedge_trades').select('id').execute()).length).toBe(before.length + 2);
      const overview = await t.request('GET', '/v1/staff/hedging', { cookie: desk.cookie });
      expect(overview.status).toBe(200);
      expect(overview.json['hedging']).toMatchObject({ policy: { backToBackAboveMg: '50000' }, coins: { target: '1000', band: '1000' } });
      await f.assertLedgerSound();
    });
  });
});
