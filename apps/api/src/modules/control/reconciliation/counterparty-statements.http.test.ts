/**
 * Phase 5 slice 4c (P5-14, P5-26) against real PostgreSQL: each counterparty's balance at the
 * cutoff is derived from the journals of its hedge trades and compared with the balance it states;
 * the counterparties together must add up to the company counterparty accounts.
 */
import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import { LedgerService } from '../../money-core/ledger/application/ledger.service.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[counterparty-statements.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const D1 = '2025-03-10';
const D2 = '2025-03-11';
const D3 = '2025-03-12';
const TERMS = { mode: 'PREPAY', settlementDays: 1, feePpm: 1000 };
// 25 g × 24,640,000 Toman = 6,160,000,000 IRR + 0.1% fee: what we owe; the 25 g is owed to us
const OWED_IRR = '-6166160000';

type Case = { id: string; kind: string; refKey: string; amount: string; state: string; resolution: string | null };
type Detail = { cases: Case[] };
type Position = { counterpartyId: string; unit: string; derivedNet: string; statedNet: string | null; revision: number | null; differenceNet: string | null };

describe.skipIf(ctx === null)('counterparty statements against the ledger (P5-26)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let treasury: { cookie: string; id: string };
  let fin: { cookie: string; id: string };
  let gm: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let amin: string;
  const cut: Date[] = [];

  const post = (cookie: string, url: string, body: Record<string, unknown> = {}) => t.request('POST', url, { cookie, body });
  const dbNow = async (): Promise<Date> => (await sql<{ now: Date }>`SELECT clock_timestamp() AS now`.execute(ctx!.db)).rows[0]!.now;
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const counterpartyCases = (d: Detail) => d.cases.filter((c) => c.kind.startsWith('COUNTERPARTY_'));
  const live = (cases: Case[]) => cases.filter((c) => c.state !== 'RESOLVED');

  async function day(date: string, from: Date, to: Date): Promise<void> {
    await sql`INSERT INTO business_days (business_date, cutoff_from, cutoff_to) VALUES (${date}::date, ${from}, ${to})`.execute(ctx!.db);
  }

  async function run(date: string): Promise<Detail> {
    const res = await post(fin.cookie, `/v1/staff/reconciliation/days/${date}/run`);
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return res.json as unknown as Detail;
  }

  async function state(date: string, unit: string, statedNet: string): Promise<{ status: number; json: Record<string, unknown> }> {
    return post(fin.cookie, '/v1/staff/counterparty-statements', { counterpartyId: amin, businessDate: date, unit, statedNet });
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    treasury = await f.staff('cs.treasury', 'TREASURY');
    fin = await f.staff('cs.fin', 'FINANCE');
    gm = await f.staff('cs.gm', 'GENERAL_MANAGER');
    desk = await f.staff('cs.desk', 'DESK');
    await f.setSetting('reconciliation.cutoff_settle_seconds', '0', 'integer');
    const res = await post(treasury.cookie, '/v1/staff/counterparties', {
      name: 'زرگری امین',
      type: 'WHOLESALE',
      settlementTerms: TERMS,
      minLot: '1000',
      maxLot: '50000',
      weightToleranceMgPer100g: '50',
      creditLimitIrr: '7000000000',
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    expect((await post(fin.cookie, `/v1/staff/approvals/${(res.json['approval'] as { id: string }).id}/approve`)).status).toBe(200);
    amin = (res.json['counterparty'] as { id: string }).id;

    await pause(20);
    cut.push(await dbNow());
    const trade = await post(treasury.cookie, '/v1/staff/hedging/trades', {
      side: 'BUY',
      instrument: 'GOLD_750',
      priceToman: '24640000',
      counterpartyId: amin,
      quantity: '25000',
      purposeCode: 'BAND_REBALANCE',
    });
    expect(trade.status, JSON.stringify(trade.json)).toBe(201);
    await pause(20);
    cut.push(await dbNow());
  }, 120_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('derives what each counterparty owes and is owed at the cutoff; a statement is due for each', async () => {
    await day(D1, cut[0]!, cut[1]!);
    const d = await run(D1);
    expect(live(counterpartyCases(d)).map((c) => [c.kind, c.refKey]).sort()).toEqual([
      ['COUNTERPARTY_STATEMENT_MISSING', `${amin}:IRR`],
      ['COUNTERPARTY_STATEMENT_MISSING', `${amin}:XAU750_MG`],
    ]);
    const res = await t.request('GET', `/v1/staff/reconciliation/days/${D1}/counterparties`, { cookie: desk.cookie });
    expect(res.status).toBe(200);
    expect((res.json['counterparties'] as Position[]).map((p) => [p.unit, p.derivedNet, p.statedNet])).toEqual([
      ['IRR', OWED_IRR, null],
      ['XAU750_MG', '25000', null],
    ]);
  });

  it('a stated balance that differs opens a difference; a revision replaces its figure', async () => {
    expect((await post(desk.cookie, '/v1/staff/counterparty-statements', { counterpartyId: amin, businessDate: D1, unit: 'IRR', statedNet: OWED_IRR })).status).toBe(403);
    expect((await state(D1, 'EMAMI_PC', '0')).status).toBe(422);
    expect((await state('2999-01-01', 'IRR', '0')).status).toBe(422);
    expect((await state(D1, 'IRR', OWED_IRR)).status).toBe(201);
    const first = await state(D1, 'XAU750_MG', '24880');
    expect(first.status, JSON.stringify(first.json)).toBe(201);
    expect(first.json['statement']).toMatchObject({ revision: 1, statedNet: '24880' });

    const d = await run(D1);
    expect(live(counterpartyCases(d)).map((c) => [c.kind, c.amount])).toEqual([['COUNTERPARTY_DIFF', '-120']]);

    const second = await state(D1, 'XAU750_MG', '24900');
    expect(second.json['statement']).toMatchObject({ revision: 2 });
    const revised = await run(D1);
    const cases = counterpartyCases(revised);
    expect(cases.find((c) => c.amount === '-120')).toMatchObject({ state: 'RESOLVED', resolution: 'NO_LONGER_FOUND' });
    expect(live(cases).map((c) => [c.kind, c.amount])).toEqual([['COUNTERPARTY_DIFF', '-100']]);
    const listed = await t.request('GET', `/v1/staff/counterparty-statements?counterpartyId=${amin}&from=${D1}&to=${D1}`, { cookie: desk.cookie });
    expect((listed.json['statements'] as Array<{ unit: string; revision: number }>).map((s) => [s.unit, s.revision])).toEqual([
      ['IRR', 1],
      ['XAU750_MG', 2],
      ['XAU750_MG', 1],
    ]);
  });

  it('a difference carried forward clears when a later day agrees', async () => {
    const diff = live(counterpartyCases(await run(D1)))[0]!;
    const req = await post(fin.cookie, `/v1/staff/reconciliation/cases/${diff.id}/carry-forward`, { expectedBy: D2, note: 'تحویل در راه' });
    expect(req.status, JSON.stringify(req.json)).toBe(202);
    expect((await post(gm.cookie, `/v1/staff/approvals/${(req.json['approval'] as { id: string }).id}/approve`)).status).toBe(200);

    await pause(20);
    cut.push(await dbNow());
    await day(D2, cut[1]!, cut[2]!);
    expect((await state(D2, 'IRR', OWED_IRR)).status).toBe(201);
    expect((await state(D2, 'XAU750_MG', '25000')).status).toBe(201);
    const d2 = await run(D2);
    expect(counterpartyCases(d2)).toEqual([]);
    const d1 = (await t.request('GET', `/v1/staff/reconciliation/days/${D1}`, { cookie: fin.cookie })).json as unknown as Detail;
    expect(d1.cases.find((c) => c.id === diff.id)).toMatchObject({ state: 'RESOLVED', resolution: 'NO_LONGER_FOUND' });
  });

  it('company counterparty balances no hedge trade explains are a difference that is never carried', async () => {
    const ledger = t.app.get(LedgerService);
    const [receivable, position] = await Promise.all([
      ledger.getCompanyAccountId('counterparty_gold_receivable', 'XAU750_MG'),
      ledger.getCompanyAccountId('trading_position_xau', 'XAU750_MG'),
    ]);
    await ledger.postJournal({
      idempotencyKey: uuidv7(),
      type: 'TEST_UNATTRIBUTED',
      actor: { type: 'system' },
      lines: [
        { accountId: receivable, unit: 'XAU750_MG', side: 'debit', amount: 10n },
        { accountId: position, unit: 'XAU750_MG', side: 'credit', amount: 10n },
      ],
    });
    await pause(20);
    cut.push(await dbNow());
    await day(D3, cut[2]!, cut[3]!);
    const d = await run(D3);
    const unattributed = d.cases.find((c) => c.refKey === 'unattributed:XAU750_MG')!;
    expect(unattributed).toMatchObject({ kind: 'COUNTERPARTY_DIFF', amount: '10', state: 'OPEN' });
    const refused = await post(fin.cookie, `/v1/staff/reconciliation/cases/${unattributed.id}/carry-forward`, { expectedBy: '2025-03-13', note: 'x' });
    expect(refused.status).toBe(409);
    expect(refused.json['code']).toBe('CASE_NOT_RESOLVABLE');
  });

  it('statements are evidence: never changed or deleted', async () => {
    await expect(sql`UPDATE counterparty_statements SET stated_net = 0`.execute(ctx!.db)).rejects.toThrow();
    await expect(sql`DELETE FROM counterparty_statements`.execute(ctx!.db)).rejects.toThrow();
  });
});
