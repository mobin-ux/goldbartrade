/**
 * Phase 5 slice 2 (P5-10, P5-17) against real PostgreSQL: operating expenses and capital
 * movements. Each posts only after a different person approves the stored command, posts once,
 * pays from the operating bank only, and carries a bank tracking number that no other company
 * movement at that bank may reuse. A capital withdrawal must fit inside free company cash.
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
  console.warn('[expenses.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

describe.skipIf(ctx === null)('treasury: expenses and capital movements (P5-10)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let ledger: LedgerService;
  let fin: { cookie: string; id: string };
  let gm: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let customer: { id: string };

  const post = (cookie: string, url: string, body: Record<string, unknown> = {}) => t.request('POST', url, { cookie, body });
  const approvalOf = (res: { json: Record<string, unknown> }) => (res.json['approval'] as { id: string }).id;
  const expense = (amountIrr: string, trackingNumber: string) => ({
    category: 'SMS',
    amountIrr,
    trackingNumber,
    paidAt: '2026-12-01T10:00:00+03:30',
    description: 'پیامک آذر',
  });

  async function freeLiquidity(): Promise<bigint> {
    const res = await t.request('GET', '/v1/staff/treasury/segregation', { cookie: desk.cookie });
    return BigInt((res.json['segregation'] as { freeLiquidityIrr: string }).freeLiquidityIrr);
  }

  /** A completed customer SELL as the ledger sees it: leaves a customer-funds shortfall. */
  async function customerSells(amount: bigint): Promise<void> {
    const [available, position] = await Promise.all([
      ledger.getCustomerAccountId(customer.id, 'available', 'IRR'),
      ledger.getCompanyAccountId('trading_position_irr', 'IRR'),
    ]);
    await ledger.postJournal({
      idempotencyKey: uuidv7(),
      type: 'TEST_TRADE',
      actor: { type: 'system' },
      lines: [
        { accountId: position, unit: 'IRR', side: 'debit', amount },
        { accountId: available, unit: 'IRR', side: 'credit', amount },
      ],
    });
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    ledger = t.app.get(LedgerService);
    fin = await f.staff('ex.fin', 'FINANCE');
    gm = await f.staff('ex.gm', 'GENERAL_MANAGER');
    desk = await f.staff('ex.desk', 'DESK');
    customer = await f.customer('+989127770002');
  }, 120_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('an expense posts once, after a different person approves it, from the operating bank only', async () => {
    const [operating, expenses, customerFunds] = await Promise.all([
      f.companyBalance('operating_bank', 'IRR'),
      f.companyBalance('expenses', 'IRR'),
      f.companyBalance('customer_funds_bank', 'IRR'),
    ]);
    expect((await post(desk.cookie, '/v1/staff/expenses', expense('1000', 'EXP-0000'))).status).toBe(403);

    const req = await post(fin.cookie, '/v1/staff/expenses', expense('182000000', 'EXP-0001'));
    expect(req.status, JSON.stringify(req.json)).toBe(202);
    const approvalId = approvalOf(req);
    // nothing moves while it waits
    expect(await f.companyBalance('expenses', 'IRR')).toBe(expenses);

    const self = await post(fin.cookie, `/v1/staff/approvals/${approvalId}/approve`);
    expect(self.json['code']).toBe('MAKER_CHECKER_VIOLATION');
    const ok = await post(gm.cookie, `/v1/staff/approvals/${approvalId}/approve`);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    expect((await post(gm.cookie, `/v1/staff/approvals/${approvalId}/approve`)).json['code']).toBe('APPROVAL_NOT_PENDING');

    expect(await f.companyBalance('operating_bank', 'IRR')).toBe(operating - 182_000_000n);
    expect(await f.companyBalance('expenses', 'IRR')).toBe(expenses + 182_000_000n);
    expect(await f.companyBalance('customer_funds_bank', 'IRR')).toBe(customerFunds);
    const journals = await ctx!.db.selectFrom('ledger_journals').select('type').where('causation_id', '=', approvalId).execute();
    expect(journals).toEqual([{ type: 'EXPENSE' }]);

    const list = await t.request('GET', '/v1/staff/expenses?category=SMS', { cookie: desk.cookie });
    expect(list.status).toBe(200);
    expect(list.json['expenses']).toEqual([
      expect.objectContaining({ category: 'SMS', amountIrr: '182000000', trackingNumber: 'EXP-0001', requestedBy: fin.id, approvedBy: gm.id }),
    ]);
    expect(await ledger.verifyBalances()).toEqual([]);
  });

  it('a bank tracking number is used once: pending, recorded, and across movement kinds', async () => {
    const first = await post(fin.cookie, '/v1/staff/expenses', expense('1000000', 'EXP-0002'));
    expect(first.status).toBe(202);
    const dupPending = await post(fin.cookie, '/v1/staff/expenses', expense('2000000', 'EXP-0002'));
    expect(dupPending.status).toBe(409);
    expect(dupPending.json['code']).toBe('DUPLICATE_TRACKING_NUMBER');
    const dupRecorded = await post(fin.cookie, '/v1/staff/capital-movements', { direction: 'INJECTION', amountIrr: '1000', trackingNumber: 'EXP-0001', note: 'x' });
    expect(dupRecorded.json['code']).toBe('DUPLICATE_TRACKING_NUMBER');
    expect((await post(gm.cookie, `/v1/staff/approvals/${approvalOf(first)}/reject`, { reason: 'test cleanup' })).status).toBe(200);
  });

  it('an expense larger than the operating ledger balance is refused at approval and stays pending', async () => {
    const operating = await f.companyBalance('operating_bank', 'IRR');
    const req = await post(fin.cookie, '/v1/staff/expenses', expense((operating + 1n).toString(), 'EXP-0003'));
    expect(req.status).toBe(202);
    const approvalId = approvalOf(req);
    const res = await post(gm.cookie, `/v1/staff/approvals/${approvalId}/approve`);
    expect(res.status).toBe(409);
    expect(res.json['code']).toBe('TREASURY_SOURCE_INSUFFICIENT');
    const row = await ctx!.db.selectFrom('approval_requests').select('state').where('id', '=', approvalId).executeTakeFirstOrThrow();
    expect(row.state).toBe('PENDING');
    expect(await ctx!.db.selectFrom('expenses').select('id').where('approval_request_id', '=', approvalId).execute()).toEqual([]);
    await post(gm.cookie, `/v1/staff/approvals/${approvalId}/reject`, { reason: 'test cleanup' });
  });

  it('a capital injection raises the operating bank against capital', async () => {
    const operating = await f.companyBalance('operating_bank', 'IRR');
    const req = await post(fin.cookie, '/v1/staff/capital-movements', { direction: 'INJECTION', amountIrr: '5000000000', trackingNumber: 'CAP-0001', note: 'افزایش سرمایه' });
    expect(req.status, JSON.stringify(req.json)).toBe(202);
    expect((await post(gm.cookie, `/v1/staff/approvals/${approvalOf(req)}/approve`)).status).toBe(200);
    expect(await f.companyBalance('operating_bank', 'IRR')).toBe(operating + 5_000_000_000n);
    const list = await t.request('GET', '/v1/staff/capital-movements', { cookie: desk.cookie });
    expect(list.json['capitalMovements']).toEqual([expect.objectContaining({ direction: 'INJECTION', amountIrr: '5000000000', trackingNumber: 'CAP-0001' })]);
  });

  it('a capital withdrawal must fit inside free company cash (P5-17), at request and at approval', async () => {
    const free = await freeLiquidity();
    const tooMuch = await post(fin.cookie, '/v1/staff/capital-movements', { direction: 'WITHDRAWAL', amountIrr: (free + 1n).toString(), trackingNumber: 'CAP-0002', note: 'برداشت' });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.json['code']).toBe('FREE_LIQUIDITY_INSUFFICIENT');

    // fits when requested, but customers then sell: the operating bank now owes the customer funds
    const req = await post(fin.cookie, '/v1/staff/capital-movements', { direction: 'WITHDRAWAL', amountIrr: free.toString(), trackingNumber: 'CAP-0003', note: 'برداشت' });
    expect(req.status, JSON.stringify(req.json)).toBe(202);
    await f.fundIrr(customer.id, 10_000_000n);
    await customerSells(10_000_000n);
    const late = await post(gm.cookie, `/v1/staff/approvals/${approvalOf(req)}/approve`);
    expect(late.status).toBe(409);
    expect(late.json['code']).toBe('FREE_LIQUIDITY_INSUFFICIENT');
    await post(gm.cookie, `/v1/staff/approvals/${approvalOf(req)}/reject`, { reason: 'test cleanup' });

    const small = await post(fin.cookie, '/v1/staff/capital-movements', { direction: 'WITHDRAWAL', amountIrr: '1000000', trackingNumber: 'CAP-0004', note: 'برداشت' });
    expect((await post(gm.cookie, `/v1/staff/approvals/${approvalOf(small)}/approve`)).status).toBe(200);
    expect(await freeLiquidity()).toBe(free - 10_000_000n - 1_000_000n);
    expect(await ledger.verifyBalances()).toEqual([]);
  });

  it('an expense paid in the future is refused (database clock)', async () => {
    const res = await post(fin.cookie, '/v1/staff/expenses', { ...expense('1000000', 'EXP-0009'), paidAt: '2099-01-01T00:00:00Z' });
    expect(res.status).toBe(422);
    expect(res.json['code']).toBe('VALIDATION');
  });

  it('every recorded movement is in the bank-reference register (P5-19), which nobody can edit', async () => {
    const refs = await ctx!.db.selectFrom('company_bank_references').select(['tracking_number', 'source_type']).orderBy('tracking_number').execute();
    expect(refs).toEqual([
      { tracking_number: 'CAP-0001', source_type: 'capital_movement' },
      { tracking_number: 'CAP-0004', source_type: 'capital_movement' },
      { tracking_number: 'EXP-0001', source_type: 'expense' },
    ]);
    await expect(sql`UPDATE company_bank_references SET tracking_number = 'EXP-9999'`.execute(ctx!.db)).rejects.toThrow();
    await expect(sql`DELETE FROM company_bank_references`.execute(ctx!.db)).rejects.toThrow();
  });

  it('recorded expenses and capital movements are immutable', async () => {
    const e = await ctx!.db.selectFrom('expenses').select('id').executeTakeFirstOrThrow();
    await expect(sql`UPDATE expenses SET description = 'x' WHERE id = ${e.id}`.execute(ctx!.db)).rejects.toThrow();
    await expect(sql`DELETE FROM capital_movements`.execute(ctx!.db)).rejects.toThrow();
  });
});
