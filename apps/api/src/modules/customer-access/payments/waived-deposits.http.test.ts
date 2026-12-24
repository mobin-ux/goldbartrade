/** Receipts approved without a bank record (P6-66), against real PostgreSQL. */
import { staffDepositListSchema, type HandStatementDraft, type StaffDepositRow } from '@sharghi/contracts';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { card, nationalId } from '../../../test-support/test-identifiers.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import { FakeSmsAdapter } from '../../platform/adapters/fakes.js';
import { SMS_PORT } from '../../platform/adapters/ports.js';

const ctx: TestDb | null = await setupTestDb();
const CUSTOMER_FUNDS = 'IR760170000000000000000001';
const DAY = '2025-03-01';
type Staff = { cookie: string; id: string; totp: () => string };
type Customer = { id: string; cookie: string; cardId: string };

describe.skipIf(ctx === null)('receipts approved without a bank record (PostgreSQL)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let gm: Staff;
  let fin: Staff;
  let treasury: Staff;
  let receivingAccountId: string;
  let a: Customer;
  let b: Customer;
  let seq = 0;
  const start = new Date();

  const post = (s: Staff, url: string, body: unknown = {}) => t.request('POST', url, { cookie: s.cookie, body });
  const waive = (s: Staff, id: string) => post(s, `/v1/staff/deposits/${id}/approve`, { withoutBankRecord: true });
  async function onboard(): Promise<Customer> {
    seq += 1;
    const mobile = `+98912822${String(seq).padStart(4, '0')}`;
    await t.request('POST', '/v1/auth/otp/request', { body: { mobile } });
    const code = t.app.get<FakeSmsAdapter>(SMS_PORT).sent.findLast((m) => m.mobileE164 === mobile)!.code;
    const verify = await t.request('POST', '/v1/auth/otp/verify', { body: { mobile, code } });
    const cookie = verify.cookie!;
    expect((await t.request('POST', '/v1/kyc/l1', { cookie, body: { nationalId: nationalId(8_000 + seq * 31), birthDate: '1370/01/15' } })).status).toBe(201);
    const added = await t.request('POST', '/v1/bank-accounts', { cookie, body: { kind: 'CARD', number: card(300 + seq) } });
    return { id: (verify.json['customer'] as { id: string }).id, cookie, cardId: (added.json['instrument'] as { id: string }).id };
  }
  async function deposit(c: Customer, amountToman: string, trackingNumber: string): Promise<string> {
    const res = await t.request('POST', '/v1/deposits', { cookie: c.cookie, body: { amountToman, sourceCardId: c.cardId, receivingAccountId, trackingNumber, paidAt: new Date().toISOString() } });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    return (res.json['deposit'] as { id: string }).id;
  }
  async function row(id: string): Promise<StaffDepositRow> {
    for (const group of ['pending', 'approved', 'rejected']) {
      const list = staffDepositListSchema.parse((await t.request('GET', `/v1/staff/deposits?group=${group}`, { cookie: fin.cookie })).json);
      const found = list.deposits.find((d) => d.id === id);
      if (found) return found;
    }
    throw new Error('deposit not listed');
  }
  const balance = (c: Customer) => f.balance(c.id, 'available', 'IRR');

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    await f.setSetting('payments.single_approver_cap_toman', '1000000', 'integer');
    await f.setSetting('reconciliation.cutoff_settle_seconds', '0', 'integer');
    gm = await f.staff('wv.gm', 'GENERAL_MANAGER');
    fin = await f.staff('wv.fin', 'FINANCE');
    treasury = await f.staff('wv.treasury', 'TREASURY');
    receivingAccountId = (await ctx!.db.selectFrom('company_receiving_accounts').select('id').where('iban', '=', CUSTOMER_FUNDS).executeTakeFirstOrThrow()).id;
    a = await onboard();
    b = await onboard();
  }, 120_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('needs it said in so many words; then the receipt amount is credited and the approver is named', async () => {
    const id = await deposit(a, '500000', 'WV-0001');
    const plain = await post(fin, `/v1/staff/deposits/${id}/approve`);
    expect([plain.status, plain.json['code']]).toEqual([422, 'CHECKS_NOT_PASSED']);
    expect((await waive(treasury, id)).status).toBe(403);
    const ok = await waive(fin, id);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    expect(await balance(a)).toBe(5_000_000n);
    expect(await row(id)).toMatchObject({ state: 'APPROVED', statementCheck: 'WAIVED', bankWaivedBy: fin.id, bankWaivedByName: 'wv.fin', statementRow: null });
    // the customer's app reads an ordinary confirmed deposit
    const mine = await t.request('GET', `/v1/deposits/${id}`, { cookie: a.cookie });
    expect(mine.json['deposit']).toMatchObject({ state: 'APPROVED', statementCheck: 'MATCHED' });
    expect((await waive(gm, id)).json['code']).toBe('ILLEGAL_STATE');
    const audit = await ctx!.db.selectFrom('audit_events').select('actor_id').where('action', '=', 'deposit.bank_waived').where('entity_id', '=', id).execute();
    expect(audit).toEqual([{ actor_id: fin.id }]);
  });

  it('above the cap two people must say it, unless the rule is off', async () => {
    const id = await deposit(a, '2000000', 'WV-0002');
    expect((await waive(fin, id)).json).toMatchObject({ secondApprovalRequired: true });
    expect(await balance(a)).toBe(5_000_000n);
    expect((await waive(fin, id)).json['code']).toBe('MAKER_CHECKER_VIOLATION');
    // the second person cannot do it by the ordinary button
    expect((await post(gm, `/v1/staff/deposits/${id}/approve`)).json['code']).toBe('CHECKS_NOT_PASSED');
    expect((await waive(gm, id)).status).toBe(200);
    expect(await balance(a)).toBe(25_000_000n);

    expect((await post(gm, '/v1/staff/settings/two-person', { required: false, totp: gm.totp() })).status).toBe(200);
    const one = await deposit(b, '3000000', 'WV-0003');
    expect((await waive(fin, one)).status).toBe(200);
    expect(await balance(b)).toBe(30_000_000n);
    expect((await post(gm, '/v1/staff/settings/two-person', { required: true })).status).toBe(200);
  });

  it('is refused when the bank shows that number as something else', async () => {
    const id = await deposit(b, '400000', 'WV-0004');
    await sql`INSERT INTO bank_statement_rows (import_id, bank_code, tracking_number, amount_irr, occurred_at, company_iban, imported_by)
              VALUES (uuidv7(), '017', 'WV-0004', 3999990, now(), ${CUSTOMER_FUNDS}, ${fin.id})`.execute(ctx!.db);
    expect((await waive(fin, id)).json['code']).toBe('BANK_LINE_MISMATCH');
    expect((await post(fin, `/v1/staff/deposits/${id}/recheck`)).status).toBe(200);
    expect(await row(id)).toMatchObject({ statementCheck: 'AMOUNT_MISMATCH' });
    expect((await waive(fin, id)).json['code']).toBe('BANK_LINE_MISMATCH');
    expect((await post(fin, `/v1/staff/deposits/${id}/reject`, { reason: 'AMOUNT_MISMATCH' })).status).toBe(200);
  });

  it('a second receipt that looks like the same payment is marked', async () => {
    const again = await deposit(a, '500000', 'WV-0005');
    expect((await row(again)).possibleDuplicate).toBe(true);
    expect((await post(fin, `/v1/staff/deposits/${again}/reject`, { reason: 'DUPLICATE_TRACKING' })).status).toBe(200);
  });

  it('the database keeps the rules by itself', async () => {
    const id = await deposit(b, '100000', 'WV-0006');
    await expect(sql`UPDATE deposits SET statement_check = 'WAIVED' WHERE id = ${id}`.execute(ctx!.db)).rejects.toThrow('deposits_waived_shape');
    await expect(sql`UPDATE deposits SET state = 'FIRST_APPROVED', first_approved_by = ${fin.id} WHERE id = ${id}`.execute(ctx!.db)).rejects.toThrow('no bank line');
    const done = (await ctx!.db.selectFrom('deposits').select('id').where('tracking_number', '=', 'WV-0001').executeTakeFirstOrThrow()).id;
    await expect(sql`UPDATE deposits SET bank_waived_by = ${gm.id} WHERE id = ${done}`.execute(ctx!.db)).rejects.toThrow('already set');
    const stray = (await ctx!.db.selectFrom('bank_statement_rows').select('id').where('tracking_number', '=', 'WV-0004').executeTakeFirstOrThrow()).id;
    await expect(sql`UPDATE deposits SET statement_row_id = ${stray} WHERE id = ${done}`.execute(ctx!.db)).rejects.toThrow('no bank line');
    expect((await post(fin, `/v1/staff/deposits/${id}/reject`, { reason: 'NOT_IN_STATEMENT' })).status).toBe(200);
  });

  it('when the day is recorded the bank line finds its receipt: by number, or the one staff ticked', async () => {
    // WV-0001's line is on file; WV-0002 and WV-0003 are ticked from the list
    await sql`INSERT INTO bank_statement_rows (import_id, bank_code, tracking_number, amount_irr, occurred_at, company_iban, imported_by, source)
              VALUES (uuidv7(), '017', 'WV-0001', 5000000, now(), ${CUSTOMER_FUNDS}, ${fin.id}, 'MANUAL')`.execute(ctx!.db);
    await new Promise((r) => setTimeout(r, 30));
    await sql`INSERT INTO business_days (business_date, cutoff_from, cutoff_to) VALUES (${DAY}::date, ${start}, clock_timestamp())`.execute(ctx!.db);
    await new Promise((r) => setTimeout(r, 30));
    const url = '/v1/staff/bank-statements/by-hand';
    const got = await t.request('GET', `${url}?companyIban=${CUSTOMER_FUNDS}&date=${DAY}`, { cookie: fin.cookie });
    expect(got.status, JSON.stringify(got.json)).toBe(200);
    const lines = (got.json['draft'] as unknown as HandStatementDraft).lines;
    const offered = lines.filter((l) => l.trackingNumber !== 'WV-0004');
    expect(offered.map((l) => [l.kind, l.trackingNumber, l.amountIrr]).sort()).toEqual([
      ['bank_line', 'WV-0001', '5000000'],
      ['deposit', 'WV-0002', '20000000'],
      ['deposit', 'WV-0003', '30000000'],
    ]);
    const res = await post(fin, url, { companyIban: CUSTOMER_FUNDS, date: DAY, openingBalanceIrr: '0', closingBalanceIrr: '55000000', lines: offered.map((l) => l.ref), otherLines: [] });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const rows = await ctx!.db
      .selectFrom('deposits as d')
      .innerJoin('bank_statement_rows as r', 'r.id', 'd.statement_row_id')
      .select(['d.tracking_number', 'd.statement_check', 'r.matched_kind', 'r.matched_id', 'd.id'])
      .orderBy('d.tracking_number')
      .execute();
    expect(rows.map((r) => [r.tracking_number, r.statement_check, r.matched_kind, r.matched_id === r.id])).toEqual([
      ['WV-0001', 'WAIVED', 'deposit', true],
      ['WV-0002', 'WAIVED', 'deposit', true],
      ['WV-0003', 'WAIVED', 'deposit', true],
    ]);
    await f.assertLedgerSound();
  });
});
