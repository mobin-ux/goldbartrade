/**
 * Phase 5 slice 4b (ADR 0011, P5-7, P5-8, P5-22…P5-25) against real PostgreSQL: cases resolved by a
 * person with evidence (correcting journal, covering transfer, manual match), timing items carried
 * forward, and business days closed in order through second approval.
 */
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[day-close.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const CUSTOMER_FUNDS = 'IR760170000000000000000001';
const OPERATING = 'IR760170000000000000000002';
const HEADER = 'tracking_number,direction,amount_irr,occurred_at,counterparty_ref,company_iban';
const PAYEE = 'IR550560000000000000000123';
const D1 = '2025-02-01';
const D2 = '2025-02-02';
const D3 = '2025-02-03';
const D4 = '2025-02-04';
const EXP2 = 2_000_000n;
const EXP4 = 3_000_000n;

type Case = {
  id: string;
  kind: string;
  refKey: string;
  amount: string;
  state: string;
  resolution: string | null;
  resolvedBy: string | null;
  resolvedRef: { type: string; id: string } | null;
  carriedUntil: string | null;
  subject: { trackingNumber: string | null };
};
type Detail = {
  day: { businessDate: string; state: string; closedBy: string | null; closeApprovalRequestId: string | null };
  cases: Case[];
  blocking: { openCases: number; overdueCarried: number; total: number };
};
type Res = { status: number; json: Record<string, unknown> };

describe.skipIf(ctx === null)('resolving cases and closing business days (ADR 0011)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let fin: { cookie: string; id: string };
  let gm: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  const cut: Date[] = [];
  let op0: bigint;
  let cf0: bigint;

  const post = (cookie: string, url: string, body: Record<string, unknown> = {}) => t.request('POST', url, { cookie, body });
  const dbNow = async (): Promise<Date> => (await sql<{ now: Date }>`SELECT clock_timestamp() AS now`.execute(ctx!.db)).rows[0]!.now;
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const plus = (d: Date, ms: number) => new Date(d.getTime() + ms).toISOString();
  const live = (d: Detail) => d.cases.filter((c) => c.state !== 'RESOLVED');
  const byAmount = (d: Detail, kind: string, amount: bigint) => d.cases.find((c) => c.kind === kind && c.amount === amount.toString())!;

  async function approve(res: Res): Promise<Res> {
    expect(res.status, JSON.stringify(res.json)).toBe(202);
    const ok = await post(gm.cookie, `/v1/staff/approvals/${(res.json['approval'] as { id: string }).id}/approve`);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    return ok;
  }

  async function statement(iban: string, from: Date, to: Date, opening: bigint, lines: Array<[string, 'CREDIT' | 'DEBIT', bigint, string]>): Promise<bigint> {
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
    return closing;
  }

  async function day(date: string, from: Date, to: Date): Promise<void> {
    await sql`INSERT INTO business_days (business_date, cutoff_from, cutoff_to) VALUES (${date}::date, ${from}, ${to})`.execute(ctx!.db);
    // no vault count is due on these days; the count rule is covered by the slice 4a suite
    await sql`INSERT INTO market_special_days (day, kind, created_by) VALUES (${date}::date, 'HOLIDAY', ${gm.id})`.execute(ctx!.db);
  }

  async function run(date: string): Promise<Detail> {
    const res = await post(fin.cookie, `/v1/staff/reconciliation/days/${date}/run`);
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return res.json as unknown as Detail;
  }

  async function detail(date: string): Promise<Detail> {
    const res = await t.request('GET', `/v1/staff/reconciliation/days/${date}`, { cookie: fin.cookie });
    expect(res.status).toBe(200);
    return res.json as unknown as Detail;
  }

  async function close(date: string): Promise<void> {
    await approve(await post(fin.cookie, `/v1/staff/reconciliation/days/${date}/close`));
  }

  async function expense(trackingNumber: string, amount: bigint): Promise<{ id: string; journalId: string }> {
    await approve(
      await post(fin.cookie, '/v1/staff/expenses', { category: 'OTHER', amountIrr: amount.toString(), trackingNumber, paidAt: (await dbNow()).toISOString(), description: 'هزینه' }),
    );
    const row = await ctx!.db.selectFrom('expenses').select(['id', 'journal_id']).where('tracking_number', '=', trackingNumber).executeTakeFirstOrThrow();
    return { id: row.id, journalId: row.journal_id };
  }

  let exp2: { id: string; journalId: string };
  let exp4: { id: string; journalId: string };
  let opClose: bigint;
  let cfClose: bigint;

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    fin = await f.staff('dc.fin', 'FINANCE');
    gm = await f.staff('dc.gm', 'GENERAL_MANAGER');
    desk = await f.staff('dc.desk', 'DESK');
    const customer = await f.customer('+989127770005');
    await f.setSetting('reconciliation.cutoff_settle_seconds', '0', 'integer');
    // history before the first day: customer money in the customer-funds account
    await f.fundIrr(customer.id, 50_000_000n);
    op0 = await f.companyBalance('operating_bank', 'IRR');
    cf0 = await f.companyBalance('customer_funds_bank', 'IRR');

    await pause(20);
    cut.push(await dbNow());
    await pause(20);
    await approve(await post(fin.cookie, '/v1/staff/capital-movements', { direction: 'INJECTION', amountIrr: '1000000000', trackingNumber: 'DC-CAP-1', note: 'سرمایه' }));
    await pause(20);
    cut.push(await dbNow());
  }, 120_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('refuses a day that does not exist as bad input, not as a server error', async () => {
    for (const path of ['/v1/staff/reconciliation/days/2026-02-31', '/v1/staff/finance?from=2026-02-31&to=2026-03-01']) {
      const res = await t.request('GET', path, { cookie: fin.cookie });
      expect(res.status, path).toBe(400);
      expect(res.json['code']).toBe('VALIDATION');
    }
  });

  it('bank fees and an unknown credit are corrected through second approval; the day then reconciles', async () => {
    opClose = await statement(OPERATING, cut[0]!, cut[1]!, op0, [
      ['DC-CAP-1', 'CREDIT', 1_000_000_000n, plus(cut[0]!, 1)],
      ['DC-FEE-1', 'DEBIT', 50_000n, plus(cut[0]!, 2)],
      ['DC-IN-1', 'CREDIT', 7_000n, plus(cut[0]!, 3)],
    ]);
    cfClose = await statement(CUSTOMER_FUNDS, cut[0]!, cut[1]!, cf0, [['DC-CFFEE-1', 'DEBIT', 10_000n, plus(cut[0]!, 4)]]);
    await day(D1, cut[0]!, cut[1]!);

    const d = await run(D1);
    expect(d.day.state).toBe('OPEN');
    expect(live(d).map((c) => [c.kind, c.amount]).sort()).toEqual([
      ['BANK_UNMATCHED_LINE', '-10000'],
      ['BANK_UNMATCHED_LINE', '-50000'],
      ['BANK_UNMATCHED_LINE', '7000'],
    ]);
    const fee = byAmount(d, 'BANK_UNMATCHED_LINE', -50_000n);
    const unknownIn = byAmount(d, 'BANK_UNMATCHED_LINE', 7_000n);
    const cfFee = byAmount(d, 'BANK_UNMATCHED_LINE', -10_000n);

    // money in is booked against suspense only; only finance or the GM may ask
    const wrong = await post(fin.cookie, `/v1/staff/reconciliation/cases/${unknownIn.id}/correct`, { counterAccount: 'expenses', note: 'x' });
    expect(wrong.status).toBe(409);
    expect(wrong.json['code']).toBe('CASE_NOT_RESOLVABLE');
    expect((await post(desk.cookie, `/v1/staff/reconciliation/cases/${fee.id}/correct`, { counterAccount: 'expenses', note: 'x' })).status).toBe(403);

    const expensesBefore = await f.companyBalance('expenses', 'IRR');
    const suspenseBefore = await f.companyBalance('suspense', 'IRR');
    await approve(await post(fin.cookie, `/v1/staff/reconciliation/cases/${fee.id}/correct`, { counterAccount: 'expenses', note: 'کارمزد بانک' }));
    await approve(await post(fin.cookie, `/v1/staff/reconciliation/cases/${unknownIn.id}/correct`, { counterAccount: 'suspense', note: 'واریز نامشخص' }));
    await approve(await post(fin.cookie, `/v1/staff/reconciliation/cases/${cfFee.id}/correct`, { counterAccount: 'expenses', note: 'کارمزد بانک حساب مشتریان' }));
    expect(await f.companyBalance('expenses', 'IRR')).toBe(expensesBefore + 60_000n);
    expect(await f.companyBalance('suspense', 'IRR')).toBe(suspenseBefore + 7_000n);
    expect(await f.companyBalance('operating_bank', 'IRR')).toBe(opClose);
    expect(await f.companyBalance('customer_funds_bank', 'IRR')).toBe(cfClose);

    const after = await detail(D1);
    for (const c of [fee, unknownIn, cfFee]) {
      expect(after.cases.find((x) => x.id === c.id)).toMatchObject({ state: 'RESOLVED', resolution: 'CORRECTED', resolvedBy: gm.id, resolvedRef: { type: 'correcting_journal' } });
    }
    // the corrected line is matched to its correction, so every later day's bank proof stays exact
    const line = await ctx!.db.selectFrom('bank_statement_rows').select(['matched_kind', 'matched_by']).where('tracking_number', '=', 'DC-FEE-1').executeTakeFirstOrThrow();
    expect(line).toEqual({ matched_kind: 'correcting_journal', matched_by: gm.id });

    const again = await run(D1);
    expect(again.day.state).toBe('RECONCILED');
    expect(again.cases).toHaveLength(3);
  });

  it('a day closes through a second approver, and a closed day is final', async () => {
    const req = await post(fin.cookie, `/v1/staff/reconciliation/days/${D1}/close`);
    expect(req.status, JSON.stringify(req.json)).toBe(202);
    expect((await detail(D1)).day.state).toBe('CLOSE_REQUESTED');
    const twice = await post(fin.cookie, `/v1/staff/reconciliation/days/${D1}/close`);
    expect(twice.status).toBe(409);
    expect(twice.json['code']).toBe('ILLEGAL_STATE');
    // the maker cannot approve their own close
    const self = await post(fin.cookie, `/v1/staff/approvals/${(req.json['approval'] as { id: string }).id}/approve`);
    expect(self.status).toBe(403);
    await approve(req);

    const d = await detail(D1);
    expect(d.day).toMatchObject({ state: 'CLOSED', closedBy: gm.id });
    const rerun = await post(fin.cookie, `/v1/staff/reconciliation/days/${D1}/run`);
    expect(rerun.status).toBe(409);
    expect(rerun.json['code']).toBe('ILLEGAL_STATE');
  });

  it('a carried timing item does not block its day; a shortfall is settled by a later top-up', async () => {
    exp2 = await expense('DC-EXP-2', EXP2);
    await pause(20);
    cut.push(await dbNow());
    // the customer-funds fee corrected on this day leaves a 10,000 shortfall at its cutoff (P5-25)
    await statement(OPERATING, cut[1]!, cut[2]!, opClose, []);
    await statement(CUSTOMER_FUNDS, cut[1]!, cut[2]!, cfClose, []);
    await day(D2, cut[1]!, cut[2]!);

    const d = await run(D2);
    expect(d.day.state).toBe('OPEN');
    expect(live(d).map((c) => [c.kind, c.amount]).sort()).toEqual([
      ['BANK_UNMATCHED_JOURNAL', (-EXP2).toString()],
      ['SEGREGATION_SHORTFALL', '-10000'],
    ]);
    const timing = byAmount(d, 'BANK_UNMATCHED_JOURNAL', -EXP2);
    expect(timing.refKey).toBe(`${exp2.journalId}:operating_bank`);
    const shortfall = byAmount(d, 'SEGREGATION_SHORTFALL', -10_000n);

    const tooLate = await post(fin.cookie, `/v1/staff/reconciliation/cases/${timing.id}/carry-forward`, { expectedBy: '2025-02-06', note: 'پایا' });
    expect(tooLate.status).toBe(409);
    await approve(await post(fin.cookie, `/v1/staff/reconciliation/cases/${timing.id}/carry-forward`, { expectedBy: D3, note: 'پایا، چرخه بعد' }));

    // the top-up, executed after the cutoff, covers the shortfall of that day
    const req = await post(fin.cookie, '/v1/staff/treasury/transfers', { direction: 'TOP_UP_CUSTOMER_FUNDS', amountIrr: '10000' });
    await approve(req);
    const transfer = await ctx!.db
      .selectFrom('treasury_transfers')
      .select('id')
      .where('approval_request_id', '=', (req.json['approval'] as { id: string }).id)
      .executeTakeFirstOrThrow();
    const notYet = await post(fin.cookie, `/v1/staff/reconciliation/cases/${shortfall.id}/transfer`, { transferId: transfer.id });
    expect(notYet.status).toBe(409); // approved, not executed
    const done = await post(fin.cookie, `/v1/staff/treasury/transfers/${transfer.id}/execute`, { trackingNumber: 'DC-TOP-1' });
    expect(done.status, JSON.stringify(done.json)).toBe(200);
    const settled = await post(fin.cookie, `/v1/staff/reconciliation/cases/${shortfall.id}/transfer`, { transferId: transfer.id });
    expect(settled.status, JSON.stringify(settled.json)).toBe(200);

    const again = await run(D2);
    // the shortfall at the cutoff is still found, but a person settled that very figure: not reopened
    expect(again.cases).toHaveLength(2);
    expect(again.cases.find((c) => c.id === shortfall.id)).toMatchObject({ state: 'RESOLVED', resolution: 'CORRECTED', resolvedRef: { type: 'treasury_transfer', id: transfer.id } });
    expect(again.cases.find((c) => c.id === timing.id)).toMatchObject({ state: 'CARRIED_FORWARD', carriedUntil: D3 });
    expect(again.day.state).toBe('RECONCILED');
    await close(D2);
  });

  it('an overdue carried item blocks the next day until it arrives, and is resolved after its own day closed', async () => {
    await pause(20);
    cut.push(await dbNow());
    await day(D3, cut[2]!, cut[3]!);
    const blocked = await run(D3);
    expect(blocked.day.state).toBe('OPEN');
    expect(blocked.blocking.overdueCarried).toBe(1);
    const refused = await post(fin.cookie, `/v1/staff/reconciliation/days/${D3}/close`);
    expect(refused.status).toBe(409);
    expect(refused.json['code']).toBe('RECONCILIATION_BLOCKED');

    // the statements arrive: the late expense line and both sides of the top-up
    opClose = await statement(OPERATING, cut[2]!, cut[3]!, opClose, [
      ['DC-EXP-2', 'DEBIT', EXP2, plus(cut[2]!, 1)],
      ['DC-TOP-1', 'DEBIT', 10_000n, plus(cut[2]!, 2)],
    ]);
    cfClose = await statement(CUSTOMER_FUNDS, cut[2]!, cut[3]!, cfClose, [['DC-TOP-1', 'CREDIT', 10_000n, plus(cut[2]!, 2)]]);
    const d = await run(D3);
    expect(live(d)).toEqual([]);
    expect(d.blocking.total).toBe(0);
    expect(d.day.state).toBe('RECONCILED');
    expect((await detail(D2)).cases.find((c) => c.kind === 'BANK_UNMATCHED_JOURNAL')).toMatchObject({ state: 'RESOLVED', resolution: 'NO_LONGER_FOUND', carriedUntil: null });
    await close(D3);
  });

  it('a line the bank reported under its own reference is matched by hand, only to a movement that fits', async () => {
    exp4 = await expense('DC-EXP-4', EXP4);
    await pause(20);
    cut.push(await dbNow());
    await statement(OPERATING, cut[3]!, cut[4]!, opClose, [['BANKREF-9', 'DEBIT', EXP4, plus(cut[3]!, 1)]]);
    await statement(CUSTOMER_FUNDS, cut[3]!, cut[4]!, cfClose, []);
    await day(D4, cut[3]!, cut[4]!);
    const d = await run(D4);
    expect(live(d).map((c) => c.kind).sort()).toEqual(['BANK_UNMATCHED_JOURNAL', 'BANK_UNMATCHED_LINE']);
    const lineCase = live(d).find((c) => c.kind === 'BANK_UNMATCHED_LINE')!;
    expect(lineCase.subject.trackingNumber).toBe('BANKREF-9');
    // the picker offers only the movement that fits on every rule but the tracking number
    const cands = await t.request('GET', `/v1/staff/reconciliation/cases/${lineCase.id}/match-candidates`, { cookie: desk.cookie });
    expect(cands.status, JSON.stringify(cands.json)).toBe(200);
    expect((cands.json['candidates'] as Array<{ kind: string; id: string }>).map((c) => [c.kind, c.id])).toEqual([['expense', exp4.id]]);

    const wrongMovement = await post(fin.cookie, `/v1/staff/reconciliation/cases/${lineCase.id}/match`, { lineId: lineCase.refKey, movement: { kind: 'expense', id: exp2.id } });
    expect(wrongMovement.status).toBe(409);
    expect(wrongMovement.json['code']).toBe('CASE_NOT_RESOLVABLE');

    const ok = await post(fin.cookie, `/v1/staff/reconciliation/cases/${lineCase.id}/match`, { lineId: lineCase.refKey, movement: { kind: 'expense', id: exp4.id } });
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    const matched = ok.json as unknown as Detail;
    for (const c of matched.cases) expect(c).toMatchObject({ state: 'RESOLVED', resolution: 'MATCHED', resolvedBy: fin.id, resolvedRef: { type: 'bank_statement_row', id: lineCase.refKey } });
    const line = await ctx!.db.selectFrom('bank_statement_rows').select(['matched_kind', 'matched_id', 'matched_by']).where('id', '=', lineCase.refKey).executeTakeFirstOrThrow();
    expect(line).toEqual({ matched_kind: 'expense', matched_id: exp4.id, matched_by: fin.id });
    expect((await run(D4)).day.state).toBe('RECONCILED');
    // the past-days table counts the day's matched lines as resolved, not open
    const listed = (
      await t.request('GET', `/v1/staff/reconciliation/days?from=${D4}&to=${D4}`, {
        cookie: desk.cookie,
      })
    ).json['days'] as Array<Record<string, unknown>>;
    expect(listed[0]).toMatchObject({
      openBySource: { bank: 0 },
      resolvedBySource: { bank: matched.cases.length, vault: 0, counterparties: 0 },
    });
  });

  it('a day cannot close before an earlier one, even directly in the database; corrections never change', async () => {
    await sql`INSERT INTO business_days (business_date, cutoff_from, cutoff_to) VALUES ('2025-03-01'::date, '2030-01-01T00:00:00Z', '2030-01-02T00:00:00Z')`.execute(ctx!.db);
    await expect(
      sql`UPDATE business_days
             SET state = 'CLOSED', closed_by = ${gm.id}, closed_at = now(),
                 close_approval_request_id = (SELECT id FROM approval_requests LIMIT 1), version = version + 1
           WHERE business_date = '2025-03-01'::date`.execute(ctx!.db),
    ).rejects.toThrow(/cannot close before an earlier day/);
    await expect(sql`UPDATE correcting_journals SET note = 'x'`.execute(ctx!.db)).rejects.toThrow();
    await expect(sql`DELETE FROM correcting_journals`.execute(ctx!.db)).rejects.toThrow();
    await close(D4);
    expect((await t.request('GET', `/v1/staff/reconciliation/days?from=${D1}&to=${D4}`, { cookie: desk.cookie })).json['days']).toEqual(
      expect.arrayContaining([D1, D2, D3, D4].map((businessDate) => expect.objectContaining({ businessDate, state: 'CLOSED', closedByName: 'dc.gm' }))),
    );
  });
});
