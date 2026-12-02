/**
 * Phase 5 slice 1 (P5-1) against real PostgreSQL: segregation of customer funds. Customer trades
 * open a gap between the customer-funds bank and customer Rial liabilities; only real treasury
 * transfers (maker-checker, then executed with a bank tracking number) close it. A sweep can
 * never take customer money, free liquidity accounts for a shortfall, and the database refuses
 * any other journal type on the customer-funds account.
 */
import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import { LedgerService } from '../../money-core/ledger/application/ledger.service.js';
import { OrderService } from '../../trading/oms/application/order.service.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[treasury.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

interface Segregation {
  customerFundsBankIrr: string;
  operatingBankIrr: string;
  customerLiabilitiesIrr: string;
  gapIrr: string;
  shortfallIrr: string;
  excessIrr: string;
  sweepableIrr: string;
  counterpartyCashPayableIrr: string;
  freeLiquidityIrr: string;
  accounts: { customerFunds: Array<{ id: string }>; operating: Array<{ id: string }> };
  transfers: Array<{ id: string; state: string }>;
}

describe.skipIf(ctx === null)('treasury: segregation of customer funds (P5-1)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let ledger: LedgerService;
  let fin: { cookie: string; id: string };
  let gm: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let customer: { id: string };

  const post = (cookie: string, url: string, body: Record<string, unknown> = {}, key?: string) =>
    t.request('POST', url, { cookie, body, ...(key ? { key } : {}) });
  const view = async (): Promise<Segregation> => {
    const res = await t.request('GET', '/v1/staff/treasury/segregation', { cookie: desk.cookie });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return res.json['segregation'] as Segregation;
  };
  const big = (s: string) => BigInt(s);

  /** A completed customer trade as the ledger sees it: Rial moves customer ↔ trading position only. */
  async function trade(side: 'BUY' | 'SELL', amount: bigint): Promise<void> {
    const [available, position] = await Promise.all([
      ledger.getCustomerAccountId(customer.id, 'available', 'IRR'),
      ledger.getCompanyAccountId('trading_position_irr', 'IRR'),
    ]);
    const [debit, credit] = side === 'BUY' ? [available, position] : [position, available];
    await ledger.postJournal({
      idempotencyKey: uuidv7(),
      type: 'TEST_TRADE',
      actor: { type: 'system' },
      lines: [
        { accountId: debit, unit: 'IRR', side: 'debit', amount },
        { accountId: credit, unit: 'IRR', side: 'credit', amount },
      ],
    });
  }

  /** Request (fin) + approve (gm); returns the APPROVED transfer id. */
  async function approvedTransfer(direction: 'SWEEP_TO_OPERATING' | 'TOP_UP_CUSTOMER_FUNDS', amountIrr: bigint): Promise<string> {
    const req = await post(fin.cookie, '/v1/staff/treasury/transfers', { direction, amountIrr: amountIrr.toString() });
    expect(req.status, JSON.stringify(req.json)).toBe(202);
    const approvalId = (req.json['approval'] as { id: string }).id;
    const ok = await post(gm.cookie, `/v1/staff/approvals/${approvalId}/approve`);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    const row = await ctx!.db.selectFrom('treasury_transfers').select(['id', 'state']).where('approval_request_id', '=', approvalId).executeTakeFirstOrThrow();
    expect(row.state).toBe('APPROVED');
    return row.id;
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    ledger = t.app.get(LedgerService);
    fin = await f.staff('tr.fin', 'FINANCE');
    gm = await f.staff('tr.gm', 'GENERAL_MANAGER');
    desk = await f.staff('tr.desk', 'DESK');
    customer = await f.customer('+989127770001');
    await f.fundIrr(customer.id, 1_000_000_000n);
  }, 120_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('starts balanced: deposits move the bank and the liabilities together', async () => {
    const s = await view();
    expect(big(s.gapIrr)).toBe(0n);
    expect(s.shortfallIrr).toBe('0');
    expect(s.customerFundsBankIrr).toBe(s.customerLiabilitiesIrr);
    expect(s.freeLiquidityIrr).toBe(s.operatingBankIrr);
    expect(s.accounts.customerFunds.length).toBeGreaterThanOrEqual(1);
    expect(s.accounts.operating.length).toBeGreaterThanOrEqual(1);
  });

  it('a customer BUY leaves an excess; a sweep is limited to it at request and at approval', async () => {
    await trade('BUY', 300_000_000n);
    let s = await view();
    expect(s.gapIrr).toBe('300000000');
    expect(s.sweepableIrr).toBe('300000000');

    const tooMuch = await post(fin.cookie, '/v1/staff/treasury/transfers', { direction: 'SWEEP_TO_OPERATING', amountIrr: '300000001' });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.json['code']).toBe('SWEEP_EXCEEDS_EXCESS');

    // a desk manager cannot request a transfer
    expect((await post(desk.cookie, '/v1/staff/treasury/transfers', { direction: 'SWEEP_TO_OPERATING', amountIrr: '1000' })).status).toBe(403);

    const req = await post(fin.cookie, '/v1/staff/treasury/transfers', { direction: 'SWEEP_TO_OPERATING', amountIrr: '200000000' });
    expect(req.status, JSON.stringify(req.json)).toBe(202);
    const approvalId = (req.json['approval'] as { id: string }).id;
    // the pending request is already a promise: only 100,000,000 is left to request
    s = await view();
    expect(s.sweepableIrr).toBe('100000000');
    const second = await post(fin.cookie, '/v1/staff/treasury/transfers', { direction: 'SWEEP_TO_OPERATING', amountIrr: '100000001' });
    expect(second.json['code']).toBe('SWEEP_EXCEEDS_EXCESS');

    // the maker cannot approve their own request
    const self = await post(fin.cookie, `/v1/staff/approvals/${approvalId}/approve`);
    expect(self.status).toBe(403);
    expect(self.json['code']).toBe('MAKER_CHECKER_VIOLATION');

    // customers sell before the approval: the excess shrinks below the request -> refused, stays PENDING
    await trade('SELL', 250_000_000n);
    const late = await post(gm.cookie, `/v1/staff/approvals/${approvalId}/approve`);
    expect(late.status, JSON.stringify(late.json)).toBe(409);
    expect(late.json['code']).toBe('SWEEP_EXCEEDS_EXCESS');
    const pending = await ctx!.db.selectFrom('approval_requests').select('state').where('id', '=', approvalId).executeTakeFirstOrThrow();
    expect(pending.state).toBe('PENDING');
    expect(await ctx!.db.selectFrom('treasury_transfers').select('id').where('approval_request_id', '=', approvalId).execute()).toEqual([]);
    expect((await post(gm.cookie, `/v1/staff/approvals/${approvalId}/reject`, { reason: 'excess gone' })).status).toBe(200);
  });

  it('an approved sweep executes once with the bank tracking number and moves the real money', async () => {
    const before = await view();
    expect(before.gapIrr).toBe('50000000');
    const id = await approvedTransfer('SWEEP_TO_OPERATING', 50_000_000n);

    const key = uuidv7();
    const done = await post(fin.cookie, `/v1/staff/treasury/transfers/${id}/execute`, { trackingNumber: 'TRF-0001' }, key);
    expect(done.status, JSON.stringify(done.json)).toBe(200);
    expect((done.json['transfer'] as { state: string; trackingNumber: string }).trackingNumber).toBe('TRF-0001');
    const replay = await post(fin.cookie, `/v1/staff/treasury/transfers/${id}/execute`, { trackingNumber: 'TRF-0001' }, key);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    const again = await post(fin.cookie, `/v1/staff/treasury/transfers/${id}/execute`, { trackingNumber: 'TRF-0002' });
    expect(again.status).toBe(409);
    expect(again.json['code']).toBe('ILLEGAL_STATE');

    const journals = await ctx!.db.selectFrom('ledger_journals').select('type').where('causation_id', '=', id).execute();
    expect(journals).toEqual([{ type: 'TREASURY_TRANSFER' }]);
    const after = await view();
    expect(after.gapIrr).toBe('0');
    expect(big(after.operatingBankIrr) - big(before.operatingBankIrr)).toBe(50_000_000n);
    expect(big(before.customerFundsBankIrr) - big(after.customerFundsBankIrr)).toBe(50_000_000n);
    expect(await ledger.verifyBalances()).toEqual([]);
  });

  it('a duplicate tracking number from the same bank is refused; cancel is final', async () => {
    await trade('BUY', 10_000_000n);
    const id = await approvedTransfer('SWEEP_TO_OPERATING', 10_000_000n);
    const dup = await post(fin.cookie, `/v1/staff/treasury/transfers/${id}/execute`, { trackingNumber: 'TRF-0001' });
    expect(dup.status).toBe(409);
    expect(dup.json['code']).toBe('DUPLICATE_TRACKING_NUMBER');

    const cancelled = await post(fin.cookie, `/v1/staff/treasury/transfers/${id}/cancel`, { reason: 'bank transfer not made' });
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    expect((cancelled.json['transfer'] as { state: string }).state).toBe('CANCELLED');
    const late = await post(fin.cookie, `/v1/staff/treasury/transfers/${id}/execute`, { trackingNumber: 'TRF-0003' });
    expect(late.json['code']).toBe('ILLEGAL_STATE');
    // a cancelled sweep no longer holds the excess
    expect((await view()).sweepableIrr).toBe('10000000');
    await trade('SELL', 10_000_000n); // back to balanced
  });

  it('a shortfall lowers free liquidity until a top-up is executed', async () => {
    const orders = t.app.get(OrderService);
    const before = await view();
    expect(before.gapIrr).toBe('0');
    await trade('SELL', 400_000_000n);
    const s = await view();
    expect(s.shortfallIrr).toBe('400000000');
    expect(s.sweepableIrr).toBe('0');
    expect(big(s.freeLiquidityIrr)).toBe(big(s.operatingBankIrr) - 400_000_000n - big(s.counterpartyCashPayableIrr));
    expect(await orders.freeLiquidityIrr(ctx!.db)).toBe(big(s.freeLiquidityIrr));

    const id = await approvedTransfer('TOP_UP_CUSTOMER_FUNDS', 400_000_000n);
    const done = await post(fin.cookie, `/v1/staff/treasury/transfers/${id}/execute`, { trackingNumber: 'TRF-TOP-1' });
    expect(done.status, JSON.stringify(done.json)).toBe(200);
    const after = await view();
    expect(after.gapIrr).toBe('0');
    expect(after.freeLiquidityIrr).toBe((big(after.operatingBankIrr) - big(after.counterpartyCashPayableIrr)).toString());
  });

  it('recording an executed sweep is never refused on the gap; the shortfall is audited', async () => {
    await trade('BUY', 20_000_000n);
    const id = await approvedTransfer('SWEEP_TO_OPERATING', 20_000_000n);
    await trade('SELL', 5_000_000n); // customers sold after the approval
    const done = await post(fin.cookie, `/v1/staff/treasury/transfers/${id}/execute`, { trackingNumber: 'TRF-0004' });
    expect(done.status, JSON.stringify(done.json)).toBe(200);
    expect((await view()).shortfallIrr).toBe('5000000');
    const audit = await ctx!.db.selectFrom('audit_events').select('action').where('entity_id', '=', id).execute();
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['treasury.transfer.executed', 'treasury.segregation.shortfall']));
  });

  it('the database refuses any other journal type on the customer-funds account, for every role', async () => {
    const [bank, position] = await Promise.all([
      ledger.getCompanyAccountId('customer_funds_bank', 'IRR'),
      ledger.getCompanyAccountId('trading_position_irr', 'IRR'),
    ]);
    await expect(
      ledger.postJournal({
        idempotencyKey: uuidv7(),
        type: 'EXPENSE',
        actor: { type: 'system' },
        lines: [
          { accountId: position, unit: 'IRR', side: 'debit', amount: 1_000n },
          { accountId: bank, unit: 'IRR', side: 'credit', amount: 1_000n },
        ],
      }),
    ).rejects.toThrow(/customer_funds_guard/);
  });

  it('approved figures are immutable and terminal transfers are frozen', async () => {
    const executed = await ctx!.db.selectFrom('treasury_transfers').select('id').where('state', '=', 'EXECUTED').executeTakeFirstOrThrow();
    await expect(sql`UPDATE treasury_transfers SET note = 'x' WHERE id = ${executed.id}`.execute(ctx!.db)).rejects.toThrow(/final/);
    await expect(sql`DELETE FROM treasury_transfers WHERE id = ${executed.id}`.execute(ctx!.db)).rejects.toThrow(/cannot be deleted/);
    const id = await approvedTransfer('TOP_UP_CUSTOMER_FUNDS', 1_000_000n);
    await expect(sql`UPDATE treasury_transfers SET amount_irr = 2 WHERE id = ${id}`.execute(ctx!.db)).rejects.toThrow(/immutable/);
  });
});
