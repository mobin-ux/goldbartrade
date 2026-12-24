/**
 * The general manager's switch for the two-person rule (P1-15), against real PostgreSQL: who may use
 * it, what one person may then do alone, what they still may not, and that the database agrees.
 */
import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../../db/kysely.js';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';

const ctx: TestDb | null = await setupTestDb();
const RULE = '/v1/staff/settings/two-person';
type Staff = { cookie: string; id: string; totp: () => string };

describe.skipIf(ctx === null)('the two-person rule and its switch (PostgreSQL)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let gm: Staff;
  let fin: Staff;
  let fin2: Staff;
  let desk: Staff;
  let treasury: Staff;

  const post = (s: Staff, url: string, body: unknown = {}, key?: string) => t.request('POST', url, { cookie: s.cookie, body, ...(key ? { key } : {}) });
  const transfer = (s: Staff, amountIrr = '1000') => post(s, '/v1/staff/treasury/transfers', { direction: 'TOP_UP_CUSTOMER_FUNDS', amountIrr });
  const approval = (json: Record<string, unknown>) => json['approval'] as { id: string; state: string };
  async function set(required: boolean): Promise<void> {
    const res = await post(gm, RULE, required ? { required } : { required, totp: gm.totp() });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect(res.json['twoPerson']).toMatchObject({ required, changedByName: 'rule.gm', canChange: true });
  }
  /** A withdrawal ready to pay, with its hold. */
  async function withdrawal(amount: bigint): Promise<string> {
    const c = await f.customer(`+98912555${String(Math.floor(Math.random() * 9000) + 1000)}`);
    await f.fundIrr(c.id, amount);
    const bank = await sql<{ id: string }>`
      INSERT INTO bank_instruments (customer_id, kind, number_enc, number_index, masked, bank_code, status, verified_at)
      VALUES (${c.id}, 'IBAN', 'enc:x', ${uuidv7()}, 'IR**', '017', 'VERIFIED', now()) RETURNING id`.execute(ctx!.db);
    const id = uuidv7();
    const hold = await f.ledger.transferHold({
      idempotencyKey: uuidv7(),
      customerId: c.id,
      unit: 'IRR',
      amount,
      reason: 'withdrawal',
      direction: 'hold',
      causation: { type: 'withdrawal', id },
      actor: { type: 'customer', id: c.id },
    });
    await sql`INSERT INTO withdrawals (id, customer_id, amount_irr, bank_instrument_id, state, hold_journal_id)
              VALUES (${id}, ${c.id}, ${amount}, ${bank.rows[0]!.id}, 'READY', ${hold.journalId})`.execute(ctx!.db);
    return id;
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    await f.setSetting('payments.single_approver_cap_toman', '1000', 'integer');
    gm = await f.staff('rule.gm', 'GENERAL_MANAGER');
    fin = await f.staff('rule.fin', 'FINANCE');
    fin2 = await f.staff('rule.fin2', 'FINANCE');
    desk = await f.staff('rule.desk', 'DESK');
    treasury = await f.staff('rule.treasury', 'TREASURY');
  }, 120_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('is on from the start, and only the general manager may turn it off, with the authenticator code', async () => {
    const view = await t.request('GET', RULE, { cookie: fin.cookie });
    expect(view.json['twoPerson']).toEqual({ required: true, changedAt: null, changedByName: null, canChange: false });
    expect((await t.request('GET', '/v1/staff/dashboard/shell', { cookie: desk.cookie })).json['shell']).toMatchObject({ twoPersonRequired: true });

    expect((await post(fin, RULE, { required: false, totp: fin.totp() })).status).toBe(403);
    expect((await post(gm, RULE, { required: false })).status).toBe(400);
    const wrong = await post(gm, RULE, { required: false, totp: gm.totp() === '000000' ? '111111' : '000000' });
    expect([wrong.status, wrong.json['code']]).toEqual([403, 'OTP_INVALID']);
    expect((await post(gm, RULE, { required: true })).status).toBe(409);
    // neither a settings request nor the settings form reaches it
    const generic = await post(gm, '/v1/staff/approvals', { type: 'UPDATE_SETTING_MONEY', payload: { key: 'approvals.two_person_required', value: false } });
    expect(generic.status).toBe(400);
    expect(((await t.request('GET', RULE, { cookie: gm.cookie })).json['twoPerson'] as { required: boolean }).required).toBe(true);
  });

  it('repeated wrong codes lock the account for this too', async () => {
    const other = await f.staff('rule.gm2', 'GENERAL_MANAGER');
    const bad = other.totp() === '000000' ? '111111' : '000000';
    let last = await post(other, RULE, { required: false, totp: bad });
    for (let i = 0; i < 12 && last.status !== 423; i += 1) last = await post(other, RULE, { required: false, totp: bad });
    expect([last.status, last.json['code']]).toEqual([423, 'ACCOUNT_LOCKED']);
    expect((await post(other, RULE, { required: false, totp: other.totp() })).status).toBe(423);
  });

  it('on: requests wait for another person, and the database refuses the same one', async () => {
    const res = await transfer(fin);
    expect([res.status, approval(res.json).state]).toEqual([202, 'PENDING']);
    const id = approval(res.json).id;
    const self = await post(fin, `/v1/staff/approvals/${id}/approve`);
    expect([self.status, self.json['code']]).toEqual([403, 'MAKER_CHECKER_VIOLATION']);
    await expect(sql`UPDATE approval_requests SET state = 'APPROVED', checker_id = maker_id, decided_at = now() WHERE id = ${id}`.execute(ctx!.db)).rejects.toThrow('approval_maker_not_checker');
    // it stays for the next test: the switch frees it
  });

  it('off: a maker who may approve finishes alone; one who may not still waits', async () => {
    const pending = (await ctx!.db.selectFrom('approval_requests').select('id').where('state', '=', 'PENDING').executeTakeFirstOrThrow()).id;
    await set(false);
    expect((await t.request('GET', '/v1/staff/dashboard/shell', { cookie: desk.cookie })).json['shell']).toMatchObject({ twoPersonRequired: false });
    // the one already waiting: its own maker may now decide it
    expect((await post(fin, `/v1/staff/approvals/${pending}/approve`)).status).toBe(200);

    const key = uuidv7();
    const body = { direction: 'TOP_UP_CUSTOMER_FUNDS', amountIrr: '2000' };
    const done = await post(fin, '/v1/staff/treasury/transfers', body, key);
    expect(approval(done.json).state).toBe('APPROVED');
    expect((await post(fin, '/v1/staff/treasury/transfers', body, key)).json).toEqual(done.json);
    expect((await ctx!.db.selectFrom('treasury_transfers').select(['requested_by', 'approved_by']).where('amount_irr', '=', 2000n).execute())).toEqual([{ requested_by: fin.id, approved_by: fin.id }]);
    const audit = await ctx!.db.selectFrom('audit_events').select('after_json').where('action', '=', 'approval.approved').where('entity_id', '=', approval(done.json).id).executeTakeFirstOrThrow();
    expect(audit.after_json).toMatchObject({ onePerson: true });

    // settings and prices follow: applied at once
    const cap = await post(gm, '/v1/staff/settings/admin', { singleApproverCapToman: '1100' });
    expect([cap.status, (cap.json['approvals'] as Array<{ state: string }>)[0]!.state]).toEqual([200, 'APPROVED']);
    const view = (await t.request('GET', '/v1/staff/settings/admin', { cookie: gm.cookie })).json['settings'] as { values: { singleApproverCapToman: string }; pending: unknown[] };
    expect([view.values.singleApproverCapToman, view.pending]).toEqual(['1100', []]);

    // treasury may ask for a credit limit but not approve money: the switch gives nobody a permission
    const asked = await post(treasury, '/v1/staff/approvals', { type: 'UPDATE_COUNTERPARTY_CREDIT', payload: { counterpartyId: uuidv7(), creditLimitIrr: '5000', reason: 'آزمایش' } });
    expect([asked.status, approval(asked.json).state], JSON.stringify(asked.json)).toEqual([201, 'PENDING']);
    expect((await post(treasury, `/v1/staff/approvals/${approval(asked.json).id}/approve`)).status).toBe(403);
  });

  it('off: a withdrawal above the cap is paid by one person; a first approval still can be given', async () => {
    const one = await withdrawal(50_000n);
    const paid = await post(fin, `/v1/staff/withdrawals/${one}/pay`, { trackingNumber: 'RULE-PAY-1' });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const two = await withdrawal(60_000n);
    expect((await post(fin, `/v1/staff/withdrawals/${two}/approve`)).status).toBe(200);
    expect((await post(fin, `/v1/staff/withdrawals/${two}/pay`, { trackingNumber: 'RULE-PAY-2' })).status).toBe(200);
  });

  it('off: the safe opens for one person', async () => {
    const req = await post(treasury, '/v1/staff/safe/open', { purpose: 'INSPECT' });
    const id = (req.json['session'] as { id: string }).id;
    expect((await post(treasury, `/v1/staff/safe/${id}/confirm`)).status).toBe(200);
    expect((await post(treasury, `/v1/staff/safe/${id}/close`)).status).toBe(200);
  });

  it('back on: the rule holds again, and what one person did before stays valid', async () => {
    const two = await withdrawal(70_000n);
    expect((await post(fin, `/v1/staff/withdrawals/${two}/approve`)).status).toBe(200);
    // a transfer one person approved, still to be executed
    const mine = await transfer(fin, '3000');
    expect(approval(mine.json).state).toBe('APPROVED');
    await set(true);
    const self = await post(fin, `/v1/staff/withdrawals/${two}/pay`, { trackingNumber: 'RULE-PAY-3' });
    expect([self.status, self.json['code']]).toEqual([403, 'MAKER_CHECKER_VIOLATION']);
    expect((await post(fin2, `/v1/staff/withdrawals/${two}/pay`, { trackingNumber: 'RULE-PAY-3' })).status).toBe(200);
    const above = await withdrawal(80_000n);
    expect((await post(fin, `/v1/staff/withdrawals/${above}/pay`, { trackingNumber: 'RULE-PAY-4' })).json['code']).toBe('CHECKS_NOT_PASSED');
    const row = await ctx!.db.selectFrom('treasury_transfers').select('id').where('amount_irr', '=', 3000n).executeTakeFirstOrThrow();
    const executed = await post(fin, `/v1/staff/treasury/transfers/${row.id}/execute`, { trackingNumber: 'RULE-TOP-1' });
    expect(executed.status, JSON.stringify(executed.json)).toBe(200);
    expect(approval((await transfer(fin)).json).state).toBe('PENDING');
    await f.assertLedgerSound();
  });

  it('every table that names two people still refuses the same one', async () => {
    const { rows } = await sql<{ t: string }>`
      SELECT DISTINCT event_object_table AS t FROM information_schema.triggers WHERE action_statement LIKE '%enforce_two_person%' ORDER BY 1`.execute(ctx!.db);
    expect(rows.map((r) => r.t)).toEqual([
      'approval_requests', 'capital_movements', 'correcting_journals', 'deposits', 'expenses', 'hedge_trades', 'manual_prices',
      'safe_access_log', 'treasury_transfers', 'vault_counts', 'wallet_adjustments', 'withdrawals',
    ]);
    await expect(
      withTransaction(ctx!.db, (trx) => sql`INSERT INTO safe_access_log (purpose, state, opener_id, confirmer_id, opened_at) VALUES ('INSPECT', 'OPEN', ${fin.id}, ${fin.id}, now())`.execute(trx)),
    ).rejects.toThrow('safe_access_dual_control');
  });
});
