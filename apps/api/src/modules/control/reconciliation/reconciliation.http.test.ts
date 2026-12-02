/**
 * Phase 5 slice 4a (P5-4…P5-6, ADR 0010) against real PostgreSQL: business days with captured
 * cutoffs, balances snapshotted at the cutoff, and the nightly run proving banks, segregation and
 * the vault count. Every problem is a case of its day, opened once and resolved by evidence.
 */
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import { LedgerService } from '../../money-core/ledger/application/ledger.service.js';
import { ReconciliationRunService } from './application/reconciliation-run.service.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[reconciliation.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const CUSTOMER_FUNDS = 'IR760170000000000000000001';
const OPERATING = 'IR760170000000000000000002';
const HEADER = 'tracking_number,direction,amount_irr,occurred_at,counterparty_ref,company_iban';
const PAYEE = 'IR550560000000000000000123';
// Business dates far from today, so the scheduled catch-up (last 31 days) never touches them.
const D1 = '2025-01-01';
const D2 = '2025-01-02';
const D3 = '2025-01-03';
const D4 = '2025-01-04';

type Case = { kind: string; refKey: string; amount: string; state: string; resolution: string | null };
type Detail = {
  day: { businessDate: string; state: string; openCases: number };
  snapshot: { customerFundsBankIrr: string; operatingBankIrr: string; customerLiabilitiesIrr: string; segregationGapIrr: string } | null;
  cases: Case[];
  runs: Array<{ outcome: string; casesOpened: number; casesResolved: number; blocking: number }>;
};

describe.skipIf(ctx === null)('nightly reconciliation of a business day (P5-4…P5-6)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let fin: { cookie: string; id: string };
  let gm: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let customer: { id: string };
  const cut: Date[] = [];
  let opOpening: bigint;
  let cfOpening: bigint;
  let fundJournal: string;

  const post = (cookie: string, url: string, body: Record<string, unknown> = {}) => t.request('POST', url, { cookie, body });
  const dbNow = async (): Promise<Date> => (await sql<{ now: Date }>`SELECT clock_timestamp() AS now`.execute(ctx!.db)).rows[0]!.now;
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const plus = (d: Date, ms: number) => new Date(d.getTime() + ms).toISOString();
  const live = (d: Detail) => d.cases.filter((c) => c.state !== 'RESOLVED');

  async function approve(res: { status: number; json: Record<string, unknown> }): Promise<void> {
    expect(res.status, JSON.stringify(res.json)).toBe(202);
    const ok = await post(gm.cookie, `/v1/staff/approvals/${(res.json['approval'] as { id: string }).id}/approve`);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
  }

  async function statement(iban: string, from: Date, to: Date, opening: bigint, lines: Array<[string, 'CREDIT' | 'DEBIT', bigint, string]>): Promise<void> {
    const closing = lines.reduce((s, [, d, a]) => (d === 'CREDIT' ? s + a : s - a), opening);
    const res = await post(fin.cookie, '/v1/staff/bank-statements', {
      companyIban: iban,
      periodFrom: from.toISOString(),
      periodTo: to.toISOString(),
      openingBalanceIrr: opening.toString(),
      closingBalanceIrr: closing.toString(),
      csv: [HEADER, ...lines.map(([tr, d, a, at]) => `${tr},${d},${a},${at},${PAYEE},${iban}`)].join('\n'),
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
  }

  async function day(date: string, from: Date, to: Date): Promise<void> {
    await sql`INSERT INTO business_days (business_date, cutoff_from, cutoff_to) VALUES (${date}::date, ${from}, ${to})`.execute(ctx!.db);
  }

  async function holiday(date: string): Promise<void> {
    await sql`INSERT INTO market_special_days (day, kind, created_by) VALUES (${date}::date, 'HOLIDAY', ${gm.id})`.execute(ctx!.db);
  }

  async function run(date: string): Promise<Detail> {
    const res = await post(fin.cookie, `/v1/staff/reconciliation/days/${date}/run`);
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return res.json as unknown as Detail;
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    fin = await f.staff('rc.fin', 'FINANCE');
    gm = await f.staff('rc.gm', 'GENERAL_MANAGER');
    desk = await f.staff('rc.desk', 'DESK');
    customer = await f.customer('+989127770003');
    await f.setSetting('reconciliation.cutoff_settle_seconds', '0', 'integer');

    opOpening = await f.companyBalance('operating_bank', 'IRR');
    cfOpening = await f.companyBalance('customer_funds_bank', 'IRR');
    // precondition: segregation starts balanced, so only this suite's movements decide the cases
    expect(cfOpening).toBe((await t.app.get(LedgerService).cashPosition()).customerLiabilities);
    // The day starts after everything the fixture posted (its company funding is history,
    // explained by the statements' opening balances), so only this suite's movements are in it.
    await pause(20);
    cut.push(await dbNow());
    await pause(20);

    await approve(await post(fin.cookie, '/v1/staff/capital-movements', { direction: 'INJECTION', amountIrr: '1000000000', trackingNumber: 'RC-CAP-1', note: 'سرمایه' }));
    await approve(
      await post(fin.cookie, '/v1/staff/expenses', { category: 'RENT', amountIrr: '100000000', trackingNumber: 'RC-EXP-1', paidAt: plus(cut[0]!, 500), description: 'اجاره' }),
    );
    await f.fundIrr(customer.id, 50_000_000n); // a customer deposit journal with no bank line yet
    const j = await ctx!.db.selectFrom('ledger_journals').select('id').where('type', '=', 'DEPOSIT').where('created_at', '>=', cut[0]!).executeTakeFirstOrThrow();
    fundJournal = j.id;
    await pause(20);
    cut.push(await dbNow());
  }, 120_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('a day with timing items stays open; the bank proof is explained, recorded movements are matched', async () => {
    await statement(OPERATING, cut[0]!, cut[1]!, opOpening, [
      ['RC-CAP-1', 'CREDIT', 1_000_000_000n, plus(cut[0]!, 10)],
      ['RC-EXP-1', 'DEBIT', 100_000_000n, plus(cut[0]!, 20)],
    ]);
    await statement(CUSTOMER_FUNDS, cut[0]!, cut[1]!, cfOpening, []);
    await day(D1, cut[0]!, cut[1]!);

    const d = await run(D1);
    expect(d.day.state).toBe('OPEN');
    expect(live(d).map((c) => c.kind).sort()).toEqual(['BANK_UNMATCHED_JOURNAL', 'VAULT_COUNT_MISSING']);
    // the deposit journal is a timing item: on the ledger, not yet on a statement; nothing is unexplained
    expect(live(d).find((c) => c.kind === 'BANK_UNMATCHED_JOURNAL')).toMatchObject({ refKey: `${fundJournal}:customer_funds_bank`, amount: '50000000' });
    expect(d.snapshot).toMatchObject({ operatingBankIrr: (opOpening + 900_000_000n).toString(), segregationGapIrr: '0' });
    expect(d.runs[0]).toMatchObject({ outcome: 'OPEN', casesOpened: 2, casesResolved: 0, blocking: 2 });
  });

  it('a re-run never duplicates a case, and resolves what is no longer found', async () => {
    const again = await run(D1);
    expect(again.runs[0]).toMatchObject({ casesOpened: 0, casesResolved: 0 });
    expect(again.cases).toHaveLength(2);

    await holiday(D1); // no count is due on a market holiday
    const after = await run(D1);
    expect(after.cases.find((c) => c.kind === 'VAULT_COUNT_MISSING')).toMatchObject({ state: 'RESOLVED', resolution: 'NO_LONGER_FOUND' });
    expect(after.day.openCases).toBe(1);
  });

  it('a day with nothing blocking is reconciled, and the earlier timing item still explains the bank balance', async () => {
    cut.push(await dbNow());
    await statement(OPERATING, cut[1]!, cut[2]!, opOpening + 900_000_000n, []);
    await statement(CUSTOMER_FUNDS, cut[1]!, cut[2]!, cfOpening, []);
    await day(D2, cut[1]!, cut[2]!);
    await holiday(D2);
    const d = await run(D2);
    expect(d.cases).toEqual([]);
    expect(d.day.state).toBe('RECONCILED');
    // reading the same snapshot again gives the same answer
    expect((await run(D2)).day.state).toBe('RECONCILED');
  });

  it('a gap between statements is unexplained; an unmatched line is a case of its own', async () => {
    await pause(50);
    cut.push(await dbNow());
    // the bank's opening is 1,000 below the last closing: lines are missing between the statements
    await statement(OPERATING, cut[2]!, cut[3]!, opOpening + 900_000_000n - 1_000n, [['RC-ODD-1', 'DEBIT', 777n, plus(cut[2]!, 1)]]);
    await statement(CUSTOMER_FUNDS, cut[2]!, cut[3]!, cfOpening, []);
    await day(D3, cut[2]!, cut[3]!);
    await holiday(D3);
    const d = await run(D3);
    const byKind = Object.fromEntries(live(d).map((c) => [c.kind, c]));
    expect(Object.keys(byKind).sort()).toEqual(['BANK_BALANCE_DIFF', 'BANK_UNMATCHED_LINE']);
    expect(byKind['BANK_BALANCE_DIFF']).toMatchObject({ refKey: 'operating_bank', amount: '-1000' });
    expect(byKind['BANK_UNMATCHED_LINE']!.amount).toBe('-777');
    expect(d.day.state).toBe('OPEN');
  });

  it('every active account needs statements covering the whole day', async () => {
    await pause(20);
    cut.push(await dbNow());
    await day(D4, cut[3]!, cut[4]!);
    await holiday(D4);
    const d = await run(D4);
    expect(live(d).map((c) => [c.kind, c.refKey]).sort()).toEqual([
      ['BANK_STATEMENT_MISSING', CUSTOMER_FUNDS],
      ['BANK_STATEMENT_MISSING', OPERATING],
    ]);
  });

  it('refuses a day before its cutoff has settled, and only finance may run it', async () => {
    await f.setSetting('reconciliation.cutoff_settle_seconds', '3600', 'integer');
    const early = await post(fin.cookie, `/v1/staff/reconciliation/days/${D4}/run`);
    expect(early.status).toBe(409);
    expect(early.json['code']).toBe('RECONCILIATION_TOO_EARLY');
    await f.setSetting('reconciliation.cutoff_settle_seconds', '0', 'integer');
    expect((await post(desk.cookie, `/v1/staff/reconciliation/days/${D4}/run`)).status).toBe(403);
  });

  it('the nightly job reconciles the day just ended in Tehran time', async () => {
    const outcomes = await t.app.get(ReconciliationRunService).runScheduled();
    const { rows } = await sql<{ d: string }>`SELECT ((now() AT TIME ZONE 'Asia/Tehran')::date - 1)::text AS d`.execute(ctx!.db);
    expect(outcomes.map((o) => o.businessDate)).toContain(rows[0]!.d);
    const yesterday = await ctx!.db.selectFrom('business_days').select(['cutoff_from', 'cutoff_to']).where(sql<boolean>`business_date = ${rows[0]!.d}::date`).executeTakeFirstOrThrow();
    expect(yesterday.cutoff_to.getTime() - yesterday.cutoff_from.getTime()).toBe(24 * 3_600_000);
  });

  it('lists days for dashboard viewers', async () => {
    const res = await t.request('GET', `/v1/staff/reconciliation/days?from=${D1}&to=${D4}`, { cookie: desk.cookie });
    expect(res.status).toBe(200);
    expect((res.json['days'] as Array<{ businessDate: string; state: string }>).map((d) => [d.businessDate, d.state])).toEqual([
      [D4, 'OPEN'],
      [D3, 'OPEN'],
      [D2, 'RECONCILED'],
      [D1, 'OPEN'],
    ]);
  });

  it('days never overlap, snapshots and case figures never change', async () => {
    await expect(day('2025-01-09', cut[0]!, cut[1]!)).rejects.toThrow(/business_days_overlap/);
    await expect(sql`UPDATE ledger_daily_balances SET balance = balance + 1`.execute(ctx!.db)).rejects.toThrow();
    await expect(sql`UPDATE reconciliation_cases SET amount = 1 WHERE state = 'OPEN'`.execute(ctx!.db)).rejects.toThrow(/immutable/);
    await expect(sql`UPDATE business_days SET cutoff_to = now() WHERE business_date = ${D1}::date`.execute(ctx!.db)).rejects.toThrow(/immutable/);
    await expect(sql`DELETE FROM reconciliation_cases`.execute(ctx!.db)).rejects.toThrow();
  });
});
