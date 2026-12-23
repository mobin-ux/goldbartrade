/**
 * A day recorded by hand from mobile banking (P6-63), against real PostgreSQL: the balance staff
 * read must be explained to the Rial by movements we recorded and movements only the bank knows;
 * then the day reconciles and closes exactly as with a bank file, through a second approver.
 */
import type { BankStatementDetail, HandStatementDraft } from '@sharghi/contracts';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { card, nationalId } from '../../../test-support/test-identifiers.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import type { FakeSmsAdapter } from '../../platform/adapters/fakes.js';
import { SMS_PORT } from '../../platform/adapters/ports.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[hand-statement.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const CUSTOMER_FUNDS = 'IR760170000000000000000001';
const OPERATING = 'IR760170000000000000000002';
const URL = '/v1/staff/bank-statements/by-hand';
const D1 = '2025-02-01';
const D2 = '2025-02-02';
const D3 = '2025-02-03';
const D4 = '2025-02-04';

type Res = { status: number; json: Record<string, unknown> };
type DayDetail = { day: { state: string }; cases: Array<{ id: string; kind: string; amount: string; state: string }> };
type Other = { direction: 'CREDIT' | 'DEBIT'; amountIrr: string; trackingNumber: string | null };

describe.skipIf(ctx === null)('a business day without a bank file (P6-63)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let fin: { cookie: string; id: string };
  let gm: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  const cut: Date[] = [];
  let op: bigint;
  let cf: bigint;

  const post = (cookie: string, url: string, body: Record<string, unknown> = {}, key?: string) => t.request('POST', url, { cookie, body, ...(key ? { key } : {}) });
  const dbNow = async (): Promise<Date> => (await sql<{ now: Date }>`SELECT clock_timestamp() AS now`.execute(ctx!.db)).rows[0]!.now;
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  /** The end of one test day and the start of the next. */
  async function cutoff(): Promise<void> {
    await pause(20);
    cut.push(await dbNow());
    await pause(20);
  }
  async function approve(res: Res): Promise<void> {
    expect(res.status, JSON.stringify(res.json)).toBe(202);
    const ok = await post(gm.cookie, `/v1/staff/approvals/${(res.json['approval'] as { id: string }).id}/approve`);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
  }
  const expense = async (trackingNumber: string, amount: bigint): Promise<void> =>
    approve(await post(fin.cookie, '/v1/staff/expenses', { category: 'OTHER', amountIrr: amount.toString(), trackingNumber, paidAt: (await dbNow()).toISOString(), description: 'هزینه' }));
  async function draft(companyIban: string, date: string): Promise<HandStatementDraft> {
    const res = await t.request('GET', `${URL}?companyIban=${companyIban}&date=${date}`, { cookie: fin.cookie });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return res.json['draft'] as unknown as HandStatementDraft;
  }
  const record = (companyIban: string, date: string, closing: bigint, lines: string[], over: { opening?: bigint; other?: Other[]; key?: string; cookie?: string } = {}) =>
    post(over.cookie ?? fin.cookie, URL, { companyIban, date, openingBalanceIrr: over.opening?.toString() ?? null, closingBalanceIrr: closing.toString(), lines, otherLines: over.other ?? [] }, over.key);
  async function run(date: string): Promise<DayDetail> {
    const res = await post(fin.cookie, `/v1/staff/reconciliation/days/${date}/run`);
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return res.json as unknown as DayDetail;
  }
  const live = (d: DayDetail) => d.cases.filter((c) => c.state !== 'RESOLVED').map((c) => [c.kind, c.amount]);
  const statements = async () => Number((await ctx!.db.selectFrom('bank_statements').select(sql<string>`count(*)`.as('n')).executeTakeFirstOrThrow()).n);

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    fin = await f.staff('hs.fin', 'FINANCE');
    gm = await f.staff('hs.gm', 'GENERAL_MANAGER');
    desk = await f.staff('hs.desk', 'DESK');
    const customer = await f.customer('+989127770009');
    await f.setSetting('reconciliation.cutoff_settle_seconds', '0', 'integer');
    await f.setSetting('treasury.segregation_max_excess_toman', '1000000', 'integer');
    await f.fundIrr(customer.id, 50_000_000n);
    op = await f.companyBalance('operating_bank', 'IRR');
    cf = await f.companyBalance('customer_funds_bank', 'IRR');

    await cutoff();
    // day 1: rent, and a top-up of the customer-funds account
    await expense('HS-RENT-1', 2_000_000n);
    const req = await post(fin.cookie, '/v1/staff/treasury/transfers', { direction: 'TOP_UP_CUSTOMER_FUNDS', amountIrr: '3000000' });
    await approve(req);
    const transfer = await ctx!.db.selectFrom('treasury_transfers').select('id').executeTakeFirstOrThrow();
    expect((await post(fin.cookie, `/v1/staff/treasury/transfers/${transfer.id}/execute`, { trackingNumber: 'HS-TOP-1' })).status).toBe(200);
    await cutoff();
    // day 2 is recorded together with day 3
    await expense('HS-EXP-2', 700_000n);
    await cutoff();
    await expense('HS-EXP-3', 900_000n);
    await cutoff();
    // paid on day 3 by the bank, noted after midnight
    await expense('HS-LATE-3', 400_000n);
    await cutoff();
    for (const [i, d] of [D1, D2, D3, D4].entries()) {
      await sql`INSERT INTO business_days (business_date, cutoff_from, cutoff_to) VALUES (${d}::date, ${cut[i]!}, ${cut[i + 1]!})`.execute(ctx!.db);
      await sql`INSERT INTO market_special_days (day, kind, created_by) VALUES (${d}::date, 'HOLIDAY', ${gm.id})`.execute(ctx!.db);
    }
  }, 120_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('lists what the bank should show; a first statement needs its opening balance', async () => {
    const d = await draft(OPERATING, D1);
    expect(d.openingBalanceIrr).toBeNull();
    expect(d.lines.filter((l) => !l.later).map((l) => [l.kind, l.direction, l.amountIrr, l.trackingNumber])).toEqual([
      ['expense', 'DEBIT', '2000000', 'HS-RENT-1'],
      ['treasury_transfer', 'DEBIT', '3000000', 'HS-TOP-1'],
    ]);
    expect(d.lines.filter((l) => l.later).map((l) => l.trackingNumber)).toEqual(['HS-EXP-2', 'HS-EXP-3', 'HS-LATE-3']);
    // the other side of the transfer, on the customer-funds account
    expect((await draft(CUSTOMER_FUNDS, D1)).lines.map((l) => [l.kind, l.direction, l.amountIrr])).toEqual([['treasury_transfer', 'CREDIT', '3000000']]);
    const none = await record(OPERATING, D1, op - 5_000_000n, d.lines.filter((l) => !l.later).map((l) => l.ref));
    expect(none.status).toBe(400);
    expect(none.json['code']).toBe('STATEMENT_INVALID');
  });

  it('stores nothing while the balance is not explained to the Rial, or for a day that is not over', async () => {
    const refs = (await draft(OPERATING, D1)).lines.filter((l) => !l.later).map((l) => l.ref);
    for (const closing of [op - 5_000_001n, op, op - 2_000_000n]) {
      const res = await record(OPERATING, D1, closing, refs, { opening: op });
      expect(res.status).toBe(400);
      expect(res.json['code']).toBe('STATEMENT_INVALID');
    }
    expect((await record(OPERATING, D1, op - 5_000_000n, [...refs, 'expense:0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0001'], { opening: op })).status).toBe(409);
    expect((await record(OPERATING, D1, op - 5_000_000n, refs, { opening: op, cookie: desk.cookie })).status).toBe(403);
    expect((await record('IR760170000000000000000009', D1, 0n, [], { opening: 0n })).status).toBe(400);
    const { rows } = await sql<{ d: string }>`SELECT (now() AT TIME ZONE 'Asia/Tehran')::date::text AS d`.execute(ctx!.db);
    expect((await record(OPERATING, rows[0]!.d, op, [], { opening: op })).json['code']).toBe('RECONCILIATION_TOO_EARLY');
    expect((await record(OPERATING, '2025-02-31', op, [], { opening: op })).status).toBe(400);
    expect(await statements()).toBe(0);
  });

  it('a fee only the bank knows blocks the day until a second person approves its correction; then it closes', async () => {
    const refs = (await draft(OPERATING, D1)).lines.filter((l) => !l.later).map((l) => l.ref);
    const fee: Other = { direction: 'DEBIT', amountIrr: '5000', trackingNumber: null };
    op -= 5_005_000n;
    const key = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0777';
    const res = await record(OPERATING, D1, op, refs, { opening: op + 5_005_000n, other: [fee], key });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const detail = res.json as unknown as BankStatementDetail;
    expect(detail.statement).toMatchObject({ source: 'MANUAL', lineCount: 3, matchedCount: 2, importedBy: fin.id });
    expect(detail.lines.find((l) => l.match === null)).toMatchObject({ amountIrr: '5000', direction: 'DEBIT', unmatchedReason: 'NO_MOVEMENT' });
    // pressed again: the same answer, one statement
    expect((await record(OPERATING, D1, op, refs, { opening: op + 5_005_000n, other: [fee], key })).status).toBe(201);
    expect(await statements()).toBe(1);
    expect((await record(OPERATING, D1, op, [], { opening: op })).json['code']).toBe('STATEMENT_PERIOD_OVERLAP');

    expect(live(await run(D1)).map(([k]) => k).sort()).toEqual(['BANK_STATEMENT_MISSING', 'BANK_UNMATCHED_LINE']);
    const cfRefs = (await draft(CUSTOMER_FUNDS, D1)).lines.map((l) => l.ref);
    cf += 3_000_000n;
    expect((await record(CUSTOMER_FUNDS, D1, cf, cfRefs, { opening: cf - 3_000_000n })).status).toBe(201);
    const open = await run(D1);
    expect(live(open)).toEqual([['BANK_UNMATCHED_LINE', '-5000']]);
    const id = open.cases.find((c) => c.kind === 'BANK_UNMATCHED_LINE')!.id;
    await approve(await post(fin.cookie, `/v1/staff/reconciliation/cases/${id}/correct`, { counterAccount: 'expenses', note: 'کارمزد' }));
    expect((await run(D1)).day.state).toBe('RECONCILED');
    const close = await post(fin.cookie, `/v1/staff/reconciliation/days/${D1}/close`);
    const self = await post(fin.cookie, `/v1/staff/approvals/${(close.json['approval'] as { id: string }).id}/approve`);
    expect(self.status).toBe(403);
    await approve(close);
  });

  it('a skipped day is covered by the next one; what the bank does not show stays open until it does', async () => {
    const d = await draft(OPERATING, D3);
    expect(d).toMatchObject({ openingBalanceIrr: op.toString(), periodFrom: cut[1]!.toISOString(), periodTo: cut[3]!.toISOString() });
    const byNumber = Object.fromEntries(d.lines.map((l) => [l.trackingNumber, l]));
    expect(byNumber['HS-LATE-3']!.later).toBe(true);
    // the bank shows the day-2 expense and the one noted after midnight, not the day-3 one
    op -= 1_100_000n;
    const res = await record(OPERATING, D3, op, [byNumber['HS-EXP-2']!.ref, byNumber['HS-LATE-3']!.ref]);
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    expect((await record(CUSTOMER_FUNDS, D3, cf, [])).status).toBe(201);
    expect(live(await run(D2))).toEqual([]);
    expect(live(await run(D3))).toEqual([['BANK_UNMATCHED_JOURNAL', '-900000']]);
    // the late one is matched, so only the missing expense is offered on day 4
    expect((await draft(OPERATING, D4)).lines.map((l) => l.trackingNumber)).toEqual(['HS-EXP-3']);
    const lines = (await draft(OPERATING, D4)).lines.map((l) => l.ref);
    op -= 900_000n;
    expect((await record(OPERATING, D4, op, lines)).status).toBe(201);
    expect((await record(CUSTOMER_FUNDS, D4, cf, [])).status).toBe(201);
    expect(live(await run(D3))).toEqual([]);
    expect(live(await run(D4))).toEqual([]);
    expect(await f.companyBalance('operating_bank', 'IRR')).toBe(op);
  });

  it('a payment recorded without a tracking number is matched to the very movement staff ticked', async () => {
    const treasury = await f.staff('hs.treasury', 'TREASURY');
    const res = await post(treasury.cookie, '/v1/staff/counterparties', {
      name: 'زرگری امین',
      type: 'WHOLESALE',
      settlementTerms: { mode: 'PREPAY', settlementDays: 1, feePpm: 1000 },
      minLot: '1000',
      maxLot: '50000',
      weightToleranceMgPer100g: '50',
      creditLimitIrr: '7000000000',
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    expect((await post(fin.cookie, `/v1/staff/approvals/${(res.json['approval'] as { id: string }).id}/approve`)).status).toBe(200);
    const trade = await post(treasury.cookie, '/v1/staff/hedging/trades', {
      side: 'BUY',
      instrument: 'GOLD_750',
      priceToman: '24640000',
      counterpartyId: (res.json['counterparty'] as { id: string }).id,
      quantity: '1000',
      purposeCode: 'BAND_REBALANCE',
    });
    expect(trade.status, JSON.stringify(trade.json)).toBe(201);
    const paid = await post(treasury.cookie, `/v1/staff/hedging/trades/${(trade.json['trade'] as { id: string }).id}/cash/pay`, { bankReference: 'چک' });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    await cutoff();
    await sql`INSERT INTO business_days (business_date, cutoff_from, cutoff_to) VALUES ('2025-02-05'::date, ${cut[4]!}, ${cut[5]!})`.execute(ctx!.db);

    const d = await draft(OPERATING, '2025-02-05');
    expect(d.lines).toMatchObject([{ kind: 'hedge_cash_leg', direction: 'DEBIT', trackingNumber: null }]);
    op -= BigInt(d.lines[0]!.amountIrr);
    const stored = await record(OPERATING, '2025-02-05', op, [d.lines[0]!.ref]);
    expect(stored.status, JSON.stringify(stored.json)).toBe(201);
    const detail = stored.json as unknown as BankStatementDetail;
    expect(detail.lines[0]).toMatchObject({ match: { kind: 'hedge_cash_leg' } });
    expect(detail.lines[0]!.trackingNumber).toMatch(/^HAND-/);
    expect(await f.companyBalance('operating_bank', 'IRR')).toBe(op);
  });

  it('receipts: one the bank does not show blocks its day until it does, and a recorded day takes no new line', async () => {
    const DAY6 = '2025-02-06';
    const DAY7 = '2025-02-07';
    const mobile = '+989128119001';
    await t.request('POST', '/v1/auth/otp/request', { body: { mobile } });
    const code = t.app.get<FakeSmsAdapter>(SMS_PORT).sent.findLast((m) => m.mobileE164 === mobile)!.code;
    const cookie = (await t.request('POST', '/v1/auth/otp/verify', { body: { mobile, code } })).cookie!;
    expect((await t.request('POST', '/v1/kyc/l1', { cookie, body: { nationalId: nationalId(7_777), birthDate: '1370/01/15' } })).status).toBe(201);
    const added = await t.request('POST', '/v1/bank-accounts', { cookie, body: { kind: 'CARD', number: card(901) } });
    const sourceCardId = (added.json['instrument'] as { id: string }).id;
    const receivingAccountId = (await ctx!.db.selectFrom('company_receiving_accounts').select('id').executeTakeFirstOrThrow()).id;
    async function receipt(amountToman: string, trackingNumber: string): Promise<string> {
      const res = await t.request('POST', '/v1/deposits', { cookie, body: { amountToman, sourceCardId, receivingAccountId, trackingNumber, paidAt: new Date().toISOString() } });
      expect(res.status, JSON.stringify(res.json)).toBe(201);
      return (res.json['deposit'] as { id: string }).id;
    }
    const check = (id: string, body: Record<string, unknown>) => post(fin.cookie, `/v1/staff/deposits/${id}/bank-line`, body);
    const typed = (trackingNumber: string, amountIrr: string) => ({ kind: 'TYPED', trackingNumber, amountIrr, occurredAt: new Date(cut[5]!.getTime() + 5).toISOString() });
    async function credit(id: string, body: Record<string, unknown>): Promise<void> {
      const res = await check(id, body);
      expect(res.status, JSON.stringify(res.json)).toBe(200);
      const ok = await post(fin.cookie, `/v1/staff/deposits/${id}/approve`);
      expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    }
    await credit(await receipt('1000000', 'HS-DEP-A'), typed('HS-DEP-A', '10000000'));
    await credit(await receipt('2000000', 'HS-DEP-B'), typed('HS-DEP-B', '20000000'));
    const late = await receipt('3000000', 'HS-DEP-C');
    await cutoff();
    await sql`INSERT INTO business_days (business_date, cutoff_from, cutoff_to) VALUES (${DAY6}::date, ${cut[5]!}, ${cut[6]!})`.execute(ctx!.db);

    // day 5 of this account was not recorded: day 6 reaches back over it
    const d = await draft(CUSTOMER_FUNDS, DAY6);
    const ref = Object.fromEntries(d.lines.map((l) => [l.trackingNumber, l.ref]));
    expect(d.lines.map((l) => [l.kind, l.trackingNumber])).toEqual([['deposit', 'HS-DEP-A'], ['deposit', 'HS-DEP-B']]);
    // B was approved, but the balance does not hold it; the bank also has 3,000,000 Toman nobody named
    const wrong = await record(CUSTOMER_FUNDS, DAY6, cf + 40_000_000n, [ref['HS-DEP-A']!, ref['HS-DEP-B']!]);
    expect(wrong.json['code']).toBe('STATEMENT_INVALID');
    cf += 40_000_000n;
    expect((await record(CUSTOMER_FUNDS, DAY6, cf, [ref['HS-DEP-A']!], { other: [{ direction: 'CREDIT', amountIrr: '30000000', trackingNumber: null }] })).status).toBe(201);
    expect((await record(OPERATING, DAY6, op, [])).status).toBe(201);
    const bank = async (date: string) => live(await run(date)).filter(([k]) => k!.startsWith('BANK_')).sort();
    expect(await bank(DAY6)).toEqual([['BANK_UNMATCHED_JOURNAL', '20000000'], ['BANK_UNMATCHED_LINE', '30000000']]);

    // the late receipt cannot add a second copy of that money: it takes the line that is there
    expect((await check(late, typed('HS-DEP-C', '30000000'))).json['code']).toBe('BANK_DAY_RECORDED');
    const found = await t.request('GET', `/v1/staff/deposits/${late}/bank-lines`, { cookie: fin.cookie });
    const lines = (found.json as { lines: Array<{ id: string; amountIrr: string }> }).lines;
    expect(lines.map((l) => l.amountIrr)).toEqual(['30000000']);
    await credit(late, { kind: 'EXISTING', lineId: lines[0]!.id });
    await cutoff();
    await sql`INSERT INTO business_days (business_date, cutoff_from, cutoff_to) VALUES (${DAY7}::date, ${cut[6]!}, ${cut[7]!})`.execute(ctx!.db);

    // B arrives a day later: offered again, and both days then agree
    const next = await draft(CUSTOMER_FUNDS, DAY7);
    expect(next.lines.map((l) => l.trackingNumber)).toEqual(['HS-DEP-B']);
    cf += 20_000_000n;
    expect((await record(CUSTOMER_FUNDS, DAY7, cf, next.lines.map((l) => l.ref))).status).toBe(201);
    expect((await record(OPERATING, DAY7, op, [])).status).toBe(201);
    expect(await bank(DAY6)).toEqual([]);
    expect(await bank(DAY7)).toEqual([]);
    expect(await f.companyBalance('customer_funds_bank', 'IRR')).toBe(cf);
    // our own statement is not the bank's file: the typed lines stay "seen by a person"
    const confirmed = await ctx!.db.selectFrom('bank_statement_rows').select('id').where('confirmed_at', 'is not', null).execute();
    expect(confirmed).toEqual([]);
  });

  it('a statement recorded by hand is evidence: it cannot change, and it is audited', async () => {
    await expect(sql`UPDATE bank_statements SET source = 'FILE'`.execute(ctx!.db)).rejects.toThrow();
    const audits = await sql<{ n: string }>`SELECT count(*)::text AS n FROM audit_events WHERE action = 'bank_statement.recorded_by_hand'`.execute(ctx!.db);
    expect(audits.rows[0]!.n).toBe('11');
  });
});
