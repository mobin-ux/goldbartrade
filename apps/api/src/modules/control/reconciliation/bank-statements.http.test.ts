/**
 * Phase 5 slice 3 (P5-20) against real PostgreSQL: full statements of both company accounts, with
 * debits, matched line by line to the movement that recorded the same real payment, and nothing
 * matched on amount or date alone. Statement rows and headers are evidence: immutable, each link
 * set once.
 */
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[bank-statements.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const CUSTOMER_FUNDS = 'IR760170000000000000000001';
const OPERATING = 'IR760170000000000000000002';
const HEADER = 'tracking_number,direction,amount_irr,occurred_at,counterparty_ref,company_iban';
const PAYEE = 'IR550560000000000000000123';

type Line = { trackingNumber: string; direction: 'CREDIT' | 'DEBIT'; amountIrr: string; match: { kind: string; id: string; journalId: string } | null; unmatchedReason: string | null };
type Detail = { statement: { id: string; lineCount: number; matchedCount: number; ledgerKind: string }; lines: Line[]; unmatchedJournals: Array<{ journalId: string }> };

describe.skipIf(ctx === null)('bank statements v2 and matching (P5-20)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let fin: { cookie: string; id: string };
  let gm: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let start: Date;
  let operatingStatement: Detail;
  const journals: Record<string, string> = {};

  const post = (cookie: string, url: string, body: Record<string, unknown> = {}) => t.request('POST', url, { cookie, body });
  const at = (offsetSeconds: number) => new Date(start.getTime() + offsetSeconds * 1000).toISOString();
  const csv = (rows: Array<[string, 'CREDIT' | 'DEBIT', bigint, string, string]>) =>
    [HEADER, ...rows.map(([tracking, dir, amount, when, iban]) => `${tracking},${dir},${amount},${when},${PAYEE},${iban}`)].join('\n');
  const total = (rows: Array<[string, 'CREDIT' | 'DEBIT', bigint, string, string]>) => rows.reduce((s, [, d, a]) => (d === 'CREDIT' ? s + a : s - a), 0n);

  async function approve(res: { status: number; json: Record<string, unknown> }): Promise<string> {
    expect(res.status, JSON.stringify(res.json)).toBe(202);
    const approvalId = (res.json['approval'] as { id: string }).id;
    const ok = await post(gm.cookie, `/v1/staff/approvals/${approvalId}/approve`);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    const j = await ctx!.db.selectFrom('ledger_journals').select('id').where('causation_id', '=', approvalId).executeTakeFirstOrThrow();
    return j.id;
  }

  const expense = (trackingNumber: string, amountIrr: bigint) =>
    post(fin.cookie, '/v1/staff/expenses', { category: 'RENT', amountIrr: amountIrr.toString(), trackingNumber, paidAt: at(1), description: 'اجاره' });

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    fin = await f.staff('bs.fin', 'FINANCE');
    gm = await f.staff('bs.gm', 'GENERAL_MANAGER');
    desk = await f.staff('bs.desk', 'DESK');
    const { rows } = await sql<{ now: Date }>`SELECT now() - interval '1 second' AS now`.execute(ctx!.db);
    start = rows[0]!.now;

    journals['capital'] = await approve(
      await post(fin.cookie, '/v1/staff/capital-movements', { direction: 'INJECTION', amountIrr: '5000000000', trackingNumber: 'BS-CAP-1', note: 'سرمایه' }),
    );
    journals['rent'] = await approve(await expense('BS-EXP-1', 182_000_000n));
    journals['sms'] = await approve(await expense('BS-EXP-2', 1_000_000n));

    const req = await post(fin.cookie, '/v1/staff/treasury/transfers', { direction: 'TOP_UP_CUSTOMER_FUNDS', amountIrr: '300000000' });
    expect(req.status, JSON.stringify(req.json)).toBe(202);
    const approvalId = (req.json['approval'] as { id: string }).id;
    expect((await post(gm.cookie, `/v1/staff/approvals/${approvalId}/approve`)).status).toBe(200);
    const transfer = await ctx!.db.selectFrom('treasury_transfers').select('id').where('approval_request_id', '=', approvalId).executeTakeFirstOrThrow();
    const done = await post(fin.cookie, `/v1/staff/treasury/transfers/${transfer.id}/execute`, { trackingNumber: 'BS-TRF-1' });
    expect(done.status, JSON.stringify(done.json)).toBe(200);
    const executed = await ctx!.db.selectFrom('treasury_transfers').select('journal_id').where('id', '=', transfer.id).executeTakeFirstOrThrow();
    journals['transfer'] = executed.journal_id!;
  }, 120_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  const operatingRows: Array<[string, 'CREDIT' | 'DEBIT', bigint, string, string]> = [];

  it('matches each operating line to the one movement with its tracking number, account, direction and amount', async () => {
    operatingRows.push(
      ['BS-CAP-1', 'CREDIT', 5_000_000_000n, at(2), OPERATING],
      ['BS-EXP-1', 'DEBIT', 182_000_000n, at(3), OPERATING],
      ['BS-EXP-2', 'DEBIT', 1_000_001n, at(4), OPERATING],
      ['BS-TRF-1', 'DEBIT', 300_000_000n, at(5), OPERATING],
      ['BS-ODD-1', 'DEBIT', 777n, at(6), OPERATING],
      ['BS-LATE-1', 'DEBIT', 2_000_000n, at(7), OPERATING],
    );
    const opening = 10_000_000_000n;
    const res = await post(fin.cookie, '/v1/staff/bank-statements', {
      companyIban: OPERATING,
      periodFrom: start.toISOString(),
      periodTo: new Date(Date.now() + 60_000).toISOString(),
      openingBalanceIrr: opening.toString(),
      closingBalanceIrr: (opening + total(operatingRows)).toString(),
      csv: csv(operatingRows),
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    operatingStatement = res.json as unknown as Detail;
    expect(operatingStatement.statement).toMatchObject({ ledgerKind: 'operating_bank', lineCount: 6, matchedCount: 3 });
    const byTracking = Object.fromEntries(operatingStatement.lines.map((l) => [l.trackingNumber, l]));
    expect(byTracking['BS-CAP-1']!.match).toMatchObject({ kind: 'capital_movement', journalId: journals['capital'] });
    expect(byTracking['BS-EXP-1']!.match).toMatchObject({ kind: 'expense', journalId: journals['rent'] });
    expect(byTracking['BS-TRF-1']!.match).toMatchObject({ kind: 'treasury_transfer', journalId: journals['transfer'] });
    expect(byTracking['BS-EXP-2']).toMatchObject({ match: null, unmatchedReason: 'AMOUNT_MISMATCH' });
    expect(byTracking['BS-ODD-1']).toMatchObject({ match: null, unmatchedReason: 'NO_MOVEMENT' });
    expect(byTracking['BS-LATE-1']).toMatchObject({ match: null, unmatchedReason: 'NO_MOVEMENT' });

    // the mismatched expense's journal stays open on the ledger side; the matched ones do not
    const open = operatingStatement.unmatchedJournals.map((j) => j.journalId);
    expect(open).toContain(journals['sms']);
    for (const k of ['capital', 'rent', 'transfer']) expect(open).not.toContain(journals[k]);
  });

  it('matches the other side of the transfer on the customer-funds statement, with the same tracking number', async () => {
    const rows: Array<[string, 'CREDIT' | 'DEBIT', bigint, string, string]> = [['BS-TRF-1', 'CREDIT', 300_000_000n, at(5), CUSTOMER_FUNDS]];
    const res = await post(fin.cookie, '/v1/staff/bank-statements', {
      companyIban: CUSTOMER_FUNDS,
      periodFrom: start.toISOString(),
      periodTo: new Date(Date.now() + 60_000).toISOString(),
      openingBalanceIrr: '0',
      closingBalanceIrr: '300000000',
      csv: csv(rows),
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const detail = res.json as unknown as Detail;
    expect(detail.lines[0]!.match).toMatchObject({ kind: 'treasury_transfer', journalId: journals['transfer'] });
    const sides = await ctx!.db.selectFrom('bank_statement_rows').select(['company_iban', 'direction']).where('matched_journal_id', '=', journals['transfer']!).orderBy('direction').execute();
    expect(sides).toEqual([
      { company_iban: CUSTOMER_FUNDS, direction: 'CREDIT' },
      { company_iban: OPERATING, direction: 'DEBIT' },
    ]);
  });

  it('a movement recorded after the import matches when matching is re-run', async () => {
    journals['late'] = await approve(await expense('BS-LATE-1', 2_000_000n));
    const before = await t.request('GET', `/v1/staff/bank-statements/${operatingStatement.statement.id}`, { cookie: desk.cookie });
    expect(before.status).toBe(200);
    expect((before.json as unknown as Detail).lines.find((l) => l.trackingNumber === 'BS-LATE-1')!.unmatchedReason).toBe('PENDING_REMATCH');

    const again = await post(fin.cookie, `/v1/staff/bank-statements/${operatingStatement.statement.id}/match`);
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    const detail = again.json as unknown as Detail;
    expect(detail.lines.find((l) => l.trackingNumber === 'BS-LATE-1')!.match).toMatchObject({ kind: 'expense', journalId: journals['late'] });
    expect(detail.statement.matchedCount).toBe(4);
    // already matched lines keep their match; re-running changes nothing else
    expect(detail.lines.find((l) => l.trackingNumber === 'BS-EXP-2')!.unmatchedReason).toBe('AMOUNT_MISMATCH');
    expect((await post(desk.cookie, `/v1/staff/bank-statements/${operatingStatement.statement.id}/match`)).status).toBe(403);
  });

  it('refuses overlapping periods, a re-sent file, inconsistent balances and lines outside the account', async () => {
    const base = { companyIban: OPERATING, openingBalanceIrr: '0', closingBalanceIrr: '0', csv: HEADER };
    const overlap = await post(fin.cookie, '/v1/staff/bank-statements', { ...base, periodFrom: at(3), periodTo: at(30) });
    expect(overlap.status).toBe(409);
    expect(overlap.json['code']).toBe('STATEMENT_PERIOD_OVERLAP');

    const later = { periodFrom: new Date(Date.now() - 3_600_000 * 48).toISOString(), periodTo: new Date(Date.now() - 3_600_000 * 47).toISOString() };
    const wrongSum = await post(fin.cookie, '/v1/staff/bank-statements', { ...base, ...later, closingBalanceIrr: '1' });
    expect(wrongSum.status).toBe(400);
    expect(wrongSum.json['code']).toBe('STATEMENT_INVALID');
    const otherAccount = await post(fin.cookie, '/v1/staff/bank-statements', {
      ...base,
      ...later,
      closingBalanceIrr: '5',
      csv: csv([['BS-X-1', 'CREDIT', 5n, new Date(Date.now() - 3_600_000 * 47.5).toISOString(), CUSTOMER_FUNDS]]),
    });
    expect(otherAccount.json['code']).toBe('STATEMENT_INVALID');
    const notCompany = await post(fin.cookie, '/v1/staff/bank-statements', { ...base, ...later, companyIban: PAYEE });
    expect(notCompany.json['code']).toBe('STATEMENT_INVALID');
    const future = await post(fin.cookie, '/v1/staff/bank-statements', { ...base, periodFrom: new Date(Date.now() + 3_600_000).toISOString(), periodTo: new Date(Date.now() + 7_200_000).toISOString() });
    expect(future.json['code']).toBe('STATEMENT_INVALID');
    expect((await post(desk.cookie, '/v1/staff/bank-statements', { ...base, ...later })).status).toBe(403);
    // nothing above was stored
    expect(await ctx!.db.selectFrom('bank_statements').select('id').where('company_iban', '=', OPERATING).execute()).toHaveLength(1);
  });

  it('statements and their lines are evidence: figures never change and a match is set once', async () => {
    const row = await ctx!.db.selectFrom('bank_statement_rows').select(['id']).where('tracking_number', '=', 'BS-EXP-1').executeTakeFirstOrThrow();
    await expect(sql`UPDATE bank_statement_rows SET amount_irr = 1 WHERE id = ${row.id}`.execute(ctx!.db)).rejects.toThrow(/immutable/);
    await expect(sql`UPDATE bank_statement_rows SET matched_journal_id = ${journals['sms']!} WHERE id = ${row.id}`.execute(ctx!.db)).rejects.toThrow(/already set/);
    await expect(sql`DELETE FROM bank_statement_rows WHERE id = ${row.id}`.execute(ctx!.db)).rejects.toThrow();
    await expect(sql`UPDATE bank_statements SET closing_balance_irr = 0`.execute(ctx!.db)).rejects.toThrow();
    await expect(sql`DELETE FROM bank_statements`.execute(ctx!.db)).rejects.toThrow();
    // a direct insert overlapping an existing period is refused by the database itself
    await expect(
      sql`INSERT INTO bank_statements (company_iban, bank_code, ledger_kind, period_from, period_to, opening_balance_irr,
            closing_balance_irr, credit_total_irr, debit_total_irr, line_count, file_sha256, imported_by)
          VALUES (${OPERATING}, '017', 'operating_bank', ${start}, ${new Date(start.getTime() + 1000)}, 0, 0, 0, 0, 0, ${'0'.repeat(64)}, ${fin.id})`.execute(ctx!.db),
    ).rejects.toThrow(/bank_statements_overlap/);
  });

  it('lists statements for dashboard viewers', async () => {
    const res = await t.request('GET', `/v1/staff/bank-statements?companyIban=${OPERATING}`, { cookie: desk.cookie });
    expect(res.status).toBe(200);
    expect(res.json['statements']).toEqual([expect.objectContaining({ id: operatingStatement.statement.id, matchedCount: 4, lineCount: 6 })]);
  });
});
