import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { card, iban, nationalId } from '../../../test-support/test-identifiers.js';
import { LedgerService } from '../../money-core/ledger/application/ledger.service.js';
import { FakeCardIbanInquiryAdapter, FakeSmsAdapter } from '../../platform/adapters/fakes.js';
import { CARD_IBAN_INQUIRY_PORT, SMS_PORT } from '../../platform/adapters/ports.js';
import { buildTotp } from '../../platform/identity-access/application/staff-auth.service.js';
import { StaffProvisioningService } from '../../platform/identity-access/application/staff-provisioning.service.js';
import { maskCard } from '../common/identifiers.js';
import { OutboxDispatcher } from '../../platform/outbox/outbox-dispatcher.service.js';

/**
 * Phase 2 exit criteria (brief §19): a deposit and withdrawal round trip reconciles to a
 * bank-statement fixture; a duplicate tracking number, a third-party card and a replayed request
 * are all refused correctly. Runs on real PostgreSQL (skips cleanly without one).
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[payments.exit] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const PASSWORD = 'correct horse battery staple';
const STATEMENT_HEADER = 'tracking_number,amount_irr,occurred_at,counterparty_ref,company_iban';

interface Customer {
  id: string;
  cookie: string;
  mobile: string;
  cardId: string;
  cardNumber: string;
  ibanId: string;
}

interface Staff {
  id: string;
  username: string;
  secret: string;
  cookie?: string;
}

describe.skipIf(ctx === null)('Phase 2 exit: deposits, withdrawals, statement reconciliation', () => {
  let t: TestApp;
  let sms: FakeSmsAdapter;
  let cards: FakeCardIbanInquiryAdapter;
  let ledger: LedgerService;
  let companyIban: string;
  let receivingAccountId: string;
  const staff: Record<string, Staff> = {};
  let seq = 0;

  async function provision(username: string, roleCode: string): Promise<Staff> {
    const p = await t.app.get(StaffProvisioningService).provision({ username, password: PASSWORD, displayName: username, roleCode });
    return { id: p.id, username, secret: p.totpSecretBase32 };
  }

  async function staffCookie(s: Staff): Promise<string> {
    if (s.cookie) return s.cookie;
    const res = await t.request('POST', '/v1/staff/auth/login', {
      body: { username: s.username, password: PASSWORD, totp: buildTotp(s.secret, s.username).generate() },
    });
    expect(res.status).toBe(200);
    s.cookie = res.cookie!;
    return s.cookie;
  }

  const lastCode = (mobile: string): string => [...sms.sent].reverse().find((m) => m.mobileE164 === mobile)!.code;

  /** Sign in, pass L1, register a verified card and IBAN (-> L2). */
  async function onboard(): Promise<Customer> {
    seq += 1;
    const mobile = `+98912700${String(seq).padStart(4, '0')}`;
    expect((await t.request('POST', '/v1/auth/otp/request', { body: { mobile } })).status).toBe(200);
    const verify = await t.request('POST', '/v1/auth/otp/verify', { body: { mobile, code: lastCode(mobile) } });
    expect(verify.status).toBe(200);
    const cookie = verify.cookie!;
    const id = (verify.json['customer'] as { id: string }).id;

    const l1 = await t.request('POST', '/v1/kyc/l1', { cookie, body: { nationalId: nationalId(seq * 31), birthDate: '1370/01/15' } });
    expect(l1.status, JSON.stringify(l1.json)).toBe(201);
    expect((l1.json['request'] as { state: string }).state).toBe('APPROVED');

    const cardNumber = card(seq);
    const c = await t.request('POST', '/v1/bank-accounts', { cookie, body: { kind: 'CARD', number: cardNumber } });
    expect(c.status, JSON.stringify(c.json)).toBe(201);
    expect((c.json['instrument'] as { status: string }).status).toBe('VERIFIED');
    expect(c.json['promotedToL2']).toBe(true);
    const i = await t.request('POST', '/v1/bank-accounts', { cookie, body: { kind: 'IBAN', number: iban(seq) } });
    expect(i.status, JSON.stringify(i.json)).toBe(201);
    return {
      id,
      cookie,
      mobile,
      cardId: (c.json['instrument'] as { id: string }).id,
      cardNumber,
      ibanId: (i.json['instrument'] as { id: string }).id,
    };
  }

  async function submitDeposit(c: Customer, amountToman: string, trackingNumber: string) {
    return t.request('POST', '/v1/deposits', {
      cookie: c.cookie,
      body: { amountToman, sourceCardId: c.cardId, receivingAccountId, trackingNumber, paidAt: '2026-11-21T08:30:00Z' },
    });
  }

  async function getDeposit(c: Customer, id: string) {
    const res = await t.request('GET', `/v1/deposits/${id}`, { cookie: c.cookie });
    expect(res.status).toBe(200);
    return res.json['deposit'] as { state: string; cardCheck: string; statementCheck: string; rejectReason: string | null; refundToMasked: string | null };
  }

  async function importStatement(rows: Array<[string, bigint, string]>, key?: string) {
    const csv = [STATEMENT_HEADER, ...rows.map(([trk, irr, ref]) => `${trk},${irr},2026-11-21T08:31:00Z,${ref},${companyIban}`)].join('\n');
    return t.request('POST', '/v1/staff/deposits/statements', { cookie: await staffCookie(staff['fin']!), body: { csv }, ...(key ? { key } : {}) });
  }

  async function wallet(c: Customer) {
    const res = await t.request('GET', '/v1/wallet', { cookie: c.cookie });
    expect(res.status).toBe(200);
    return res.json['wallet'] as { irr: { available: string; reservedWithdrawal: string; pendingDeposits: string } };
  }

  async function withdraw(c: Customer, amountToman: string, key?: string) {
    const otp = await t.request('POST', '/v1/withdrawals/otp', { cookie: c.cookie, body: { amountToman, ibanId: c.ibanId } });
    expect(otp.status, JSON.stringify(otp.json)).toBe(200);
    const challengeId = otp.json['challengeId'] as string;
    const body = { amountToman, ibanId: c.ibanId, challengeId, code: lastCode(c.mobile) };
    return { res: await t.request('POST', '/v1/withdrawals', { cookie: c.cookie, body, ...(key ? { key } : {}) }), body };
  }

  async function journalsCausedBy(id: string): Promise<Array<{ type: string }>> {
    return ctx!.db.selectFrom('ledger_journals').select('type').where('causation_id', '=', id).orderBy('human_number').execute();
  }

  async function assertLedgerReconciles(): Promise<void> {
    expect(await ledger.verifyBalances()).toEqual([]);
    const { rows } = await sql<{ unit: string; net: bigint }>`SELECT * FROM ledger_unit_sums()`.execute(ctx!.db);
    for (const r of rows) expect(r.net, r.unit).toBe(0n);
    const rec = await t.request('GET', '/v1/staff/deposits/reconciliation', { cookie: await staffCookie(staff['fin']!) });
    expect(rec.status).toBe(200);
    expect(rec.json['balanced']).toBe(true);
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    sms = t.app.get<FakeSmsAdapter>(SMS_PORT);
    cards = t.app.get<FakeCardIbanInquiryAdapter>(CARD_IBAN_INQUIRY_PORT);
    ledger = t.app.get(LedgerService);
    await sql`INSERT INTO staff_ip_allowlist (cidr, label) VALUES ('127.0.0.1/32', 'test loopback')`.execute(ctx!.db);
    await sql`INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
                ('security.otp_max_requests_per_hour_per_ip', '1000', 'integer', false),
                ('security.otp_resend_cooldown_seconds', '0', 'integer', false)`.execute(ctx!.db);
    const account = await ctx!.db.selectFrom('company_receiving_accounts').select(['id', 'iban']).executeTakeFirstOrThrow();
    companyIban = account.iban;
    receivingAccountId = account.id;
    staff['fin'] = await provision('fin.exit', 'FINANCE');
    staff['fin2'] = await provision('fin.exit2', 'FINANCE');
    staff['gm'] = await provision('gm.exit', 'GENERAL_MANAGER');
    staff['support'] = await provision('support.exit', 'SUPPORT');
  }, 120_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  let alice: Customer;
  let aliceDepositId: string;

  it('1. deposit -> matching statement import -> approve: available increases and the ledger reconciles', async () => {
    alice = await onboard();
    const submitted = await submitDeposit(alice, '1500000', 'TRK-A0001');
    expect(submitted.status, JSON.stringify(submitted.json)).toBe(201);
    aliceDepositId = (submitted.json['deposit'] as { id: string }).id;

    // automatic card check ran after commit; no statement yet
    let d = await getDeposit(alice, aliceDepositId);
    expect(d).toMatchObject({ state: 'AWAITING_STATEMENT', cardCheck: 'PASS', statementCheck: 'PENDING' });
    let w = await wallet(alice);
    expect(w.irr).toMatchObject({ available: '0', pendingDeposits: '15000000' });

    // approval impossible until every check is green
    const fin = await staffCookie(staff['fin']!);
    const early = await t.request('POST', `/v1/staff/deposits/${aliceDepositId}/approve`, { cookie: fin, body: {} });
    expect(early.status).toBe(422);
    expect(early.json['code']).toBe('CHECKS_NOT_PASSED');

    // staff without approve_deposits cannot see or act on the queue
    const support = await staffCookie(staff['support']!);
    expect((await t.request('POST', `/v1/staff/deposits/${aliceDepositId}/approve`, { cookie: support, body: {} })).status).toBe(403);

    const imported = await importStatement([['TRK-A0001', 15_000_000n, alice.cardNumber]]);
    expect(imported.status, JSON.stringify(imported.json)).toBe(201);
    expect(imported.json).toMatchObject({ inserted: 1, duplicates: 0, candidateDepositIds: [aliceDepositId] });
    d = await getDeposit(alice, aliceDepositId);
    expect(d.statementCheck).toBe('MATCHED');

    const key = uuidv7();
    const approved = await t.request('POST', `/v1/staff/deposits/${aliceDepositId}/approve`, { cookie: fin, key, body: {} });
    expect(approved.status, JSON.stringify(approved.json)).toBe(200);
    expect((approved.json['deposit'] as { state: string }).state).toBe('APPROVED');
    // replaying the approval creates no second journal
    const replay = await t.request('POST', `/v1/staff/deposits/${aliceDepositId}/approve`, { cookie: fin, key, body: {} });
    expect(replay.status).toBe(200);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect((await journalsCausedBy(aliceDepositId)).map((j) => j.type)).toEqual(['DEPOSIT']);

    w = await wallet(alice);
    expect(w.irr).toMatchObject({ available: '15000000', pendingDeposits: '0' });

    const row = await ctx!.db.selectFrom('bank_statement_rows').select('matched_deposit_id').where('tracking_number', '=', 'TRK-A0001').executeTakeFirstOrThrow();
    expect(row.matched_deposit_id).toBe(aliceDepositId);
    await assertLedgerReconciles();

    await t.app.get(OutboxDispatcher).dispatchOnce(1000); // the worker delivers notifications
    const notes = await t.request('GET', '/v1/notifications', { cookie: alice.cookie });
    expect((notes.json['notifications'] as Array<{ kind: string }>).map((n) => n.kind)).toContain('DEPOSIT_APPROVED');
  });

  it('1b. above the single-approver cap a different second approver is required', async () => {
    const big = await onboard();
    const res = await submitDeposit(big, '400000000', 'TRK-BIG-01');
    const id = (res.json['deposit'] as { id: string }).id;
    await importStatement([['TRK-BIG-01', 4_000_000_000n, big.cardNumber]]);
    const fin = await staffCookie(staff['fin']!);
    const first = await t.request('POST', `/v1/staff/deposits/${id}/approve`, { cookie: fin, body: {} });
    expect(first.status).toBe(200);
    expect((first.json['deposit'] as { state: string }).state).toBe('FIRST_APPROVED');
    const self = await t.request('POST', `/v1/staff/deposits/${id}/approve`, { cookie: fin, body: {} });
    expect(self.status).toBe(403);
    expect(self.json['code']).toBe('MAKER_CHECKER_VIOLATION');
    expect((await wallet(big)).irr.available).toBe('0');
    const second = await t.request('POST', `/v1/staff/deposits/${id}/approve`, { cookie: await staffCookie(staff['gm']!), body: {} });
    expect(second.status, JSON.stringify(second.json)).toBe(200);
    expect((await wallet(big)).irr.available).toBe('4000000000');
    await assertLedgerReconciles();
  });

  it('1c. AdminDeposits list: groups, counts, today figures and the matched statement line', async () => {
    const fin = await staffCookie(staff['fin']!);
    const pendingOne = await onboard();
    const submitted = await submitDeposit(pendingOne, '2500000', 'TRK-LIST-01');
    const pendingId = (submitted.json['deposit'] as { id: string }).id;

    const pending = await t.request('GET', '/v1/staff/deposits', { cookie: fin });
    expect(pending.status).toBe(200);
    const p = pending.json as {
      deposits: Array<Record<string, unknown>>;
      counts: { pending: number; approved: number };
      kpis: Record<string, unknown>;
      singleApproverCapToman: string;
    };
    const mine = p.deposits.find((d) => d['id'] === pendingId)!;
    expect(mine).toMatchObject({
      ref: `D-${pendingId.slice(-6).toUpperCase()}`,
      customerId: pendingOne.id,
      customerMobileMasked: `${pendingOne.mobile.slice(0, 6)}***${pendingOne.mobile.slice(-4)}`,
      customerLevel: 'L2',
      hasReceipt: false,
      statementRow: null,
    });
    expect((mine['receivingAccount'] as { ibanMasked: string }).ibanMasked).toMatch(/^IR\d\d-\*{4}-\*{4}-\d{4}$/);
    expect(p.deposits.every((d) => ['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT', 'FIRST_APPROVED'].includes(d['state'] as string))).toBe(true);
    expect(p.counts.pending).toBe(p.kpis['pendingCount']);
    expect(p.singleApproverCapToman).toBe('300000000');

    const approved = (await t.request('GET', '/v1/staff/deposits?group=approved', { cookie: fin })).json as typeof p;
    expect(approved.deposits.length).toBeGreaterThanOrEqual(2);
    const first = approved.deposits.find((d) => d['id'] === aliceDepositId)!;
    expect(first).toMatchObject({ state: 'APPROVED', approvedByName: staff['fin']!.username, statementRow: { amountIrr: '15000000' } });
    expect(approved.kpis['approvedTodayCount']).toBeGreaterThanOrEqual(2);
    expect(BigInt(approved.kpis['approvedTodayIrr'] as string)).toBeGreaterThanOrEqual(4_015_000_000n);
    expect(approved.kpis['avgReviewSeconds']).not.toBeNull();

    expect((await t.request('GET', '/v1/staff/deposits?group=nope', { cookie: fin })).status).toBe(400);
    expect((await t.request('GET', '/v1/staff/deposits', { cookie: await staffCookie(staff['support']!) })).status).toBe(403);
    // no image was uploaded with this deposit
    expect((await t.request('GET', `/v1/staff/deposits/${pendingId}/receipt`, { cookie: fin })).status).toBe(404);
  });

  it('2. withdrawal -> (no-trade hold) -> payout batch -> pay with tracking: reserved cleared and reconciled', async () => {
    // step-up code is bound to the amount: a code for 500,000 cannot confirm 600,000
    const otp = await t.request('POST', '/v1/withdrawals/otp', { cookie: alice.cookie, body: { amountToman: '500000', ibanId: alice.ibanId } });
    const wrongContext = await t.request('POST', '/v1/withdrawals', {
      cookie: alice.cookie,
      body: { amountToman: '600000', ibanId: alice.ibanId, challengeId: otp.json['challengeId'], code: lastCode(alice.mobile) },
    });
    expect(wrongContext.status).toBe(401);
    expect(wrongContext.json['code']).toBe('OTP_INVALID');

    const { res } = await withdraw(alice, '500000');
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const wd = res.json['withdrawal'] as { id: string; state: string; holdReason: string };
    // deposited and withdrawn without trading -> manual review (locked default)
    expect(wd.state).toBe('ON_HOLD');
    expect(wd.holdReason).toBe('NO_TRADE_MANUAL_REVIEW');
    let w = await wallet(alice);
    expect(w.irr).toMatchObject({ available: '10000000', reservedWithdrawal: '5000000' });

    const fin = await staffCookie(staff['fin']!);
    expect((await t.request('POST', `/v1/staff/withdrawals/${wd.id}/release`, { cookie: fin, body: {} })).status).toBe(200);
    const batch = await t.request('POST', '/v1/staff/withdrawals/payout-batches', { cookie: fin, body: { withdrawalIds: [wd.id] } });
    expect(batch.status, JSON.stringify(batch.json)).toBe(201);
    const batchId = (batch.json['batch'] as { id: string }).id;
    const file = await t.app.inject({ method: 'GET', url: `/v1/staff/withdrawals/payout-batches/${batchId}/file`, headers: { cookie: fin } });
    expect(file.statusCode).toBe(200);
    expect(file.body).toContain(`${wd.id},5000000,`);

    // in a payout batch the customer can no longer cancel
    expect((await t.request('POST', `/v1/withdrawals/${wd.id}/cancel`, { cookie: alice.cookie, body: {} })).status).toBe(409);

    const paid = await t.request('POST', `/v1/staff/withdrawals/${wd.id}/pay`, { cookie: fin, body: { trackingNumber: 'PAY-0001' } });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect((paid.json['withdrawal'] as { state: string; paidTrackingNumber: string }).paidTrackingNumber).toBe('PAY-0001');
    w = await wallet(alice);
    expect(w.irr).toMatchObject({ available: '10000000', reservedWithdrawal: '0' });
    expect((await journalsCausedBy(wd.id)).map((j) => j.type)).toEqual(['HOLD_WITHDRAWAL', 'WITHDRAWAL_PAID']);
    await assertLedgerReconciles();

    // a cancel before batching releases the hold
    const { res: second } = await withdraw(alice, '100000');
    const id2 = (second.json['withdrawal'] as { id: string }).id;
    const cancelled = await t.request('POST', `/v1/withdrawals/${id2}/cancel`, { cookie: alice.cookie, body: {} });
    expect(cancelled.status).toBe(200);
    expect((cancelled.json['withdrawal'] as { state: string }).state).toBe('CANCELLED');
    expect((await wallet(alice)).irr).toMatchObject({ available: '10000000', reservedWithdrawal: '0' });
    await assertLedgerReconciles();

    // AdminWithdrawals: the paid one under "paid", the cancelled one under "returned", search by ref
    const list = (group: string, q = '') =>
      t.request('GET', `/v1/staff/withdrawals?group=${group}${q ? `&q=${encodeURIComponent(q)}` : ''}`, { cookie: fin });
    const paidList = (await list('paid')).json as {
      withdrawals: Array<Record<string, unknown>>;
      counts: Record<string, number>;
      kpis: Record<string, unknown>;
      payoutAccount: { ibanMasked: string; balanceIrr: string } | null;
      rules: Record<string, unknown>;
    };
    expect(paidList.withdrawals.find((x) => x['id'] === wd.id)).toMatchObject({
      ref: `W-${wd.id.slice(-6).toUpperCase()}`,
      customerId: alice.id,
      paidTrackingNumber: 'PAY-0001',
      paidByName: staff['fin']!.username,
      needsSecondApproval: false,
    });
    expect(paidList.kpis['paidTodayCount']).toBeGreaterThanOrEqual(1);
    expect(paidList.kpis['reservedIrr']).toBe('0');
    expect(paidList.payoutAccount?.ibanMasked).toMatch(/^IR\d\d-\*{4}-\*{4}-\d{4}$/);
    expect(paidList.rules).toMatchObject({ singleApproverCapToman: '300000000', noTradeRule: 'manual_review', noTradeHoldHours: 24 });
    expect(((await list('returned')).json['withdrawals'] as Array<{ id: string }>).map((x) => x.id)).toContain(id2);
    expect(((await list('paid', `W-${wd.id.slice(-6)}`)).json['withdrawals'] as Array<{ id: string }>).map((x) => x.id)).toEqual([wd.id]);
    expect(((await list('pending')).json['withdrawals'] as Array<{ id: string }>).map((x) => x.id)).not.toContain(wd.id);
    expect((await list('nope')).status).toBe(400);
  });

  it('3. a duplicate tracking number is refused (deposit, statement row and payout)', async () => {
    const bob = await onboard();
    const dup = await submitDeposit(bob, '1500000', 'TRK-A0001');
    expect(dup.status).toBe(409);
    expect(dup.json['code']).toBe('DUPLICATE_TRACKING_NUMBER');

    const again = await importStatement([['TRK-A0001', 15_000_000n, alice.cardNumber]]);
    expect(again.status).toBe(201);
    expect(again.json).toMatchObject({ inserted: 0, duplicates: 1 });
    expect((await wallet(alice)).irr.available).toBe('10000000');

    await expect(
      sql`INSERT INTO deposits (customer_id, amount_irr, source_instrument_id, receiving_account_id, bank_code, tracking_number, paid_at)
          SELECT customer_id, amount_irr, source_instrument_id, receiving_account_id, bank_code, tracking_number, paid_at
            FROM deposits WHERE id = ${aliceDepositId}`.execute(ctx!.db),
    ).rejects.toThrow(/deposits_tracking_uq/);

    const { res } = await withdraw(alice, '200000');
    const id = (res.json['withdrawal'] as { id: string }).id;
    const fin = await staffCookie(staff['fin']!);
    await t.request('POST', `/v1/staff/withdrawals/${id}/release`, { cookie: fin, body: {} });
    const reused = await t.request('POST', `/v1/staff/withdrawals/${id}/pay`, { cookie: fin, body: { trackingNumber: 'PAY-0001' } });
    expect(reused.status).toBe(409);
    expect(reused.json['code']).toBe('DUPLICATE_TRACKING_NUMBER');
    expect((await wallet(alice)).irr.reservedWithdrawal).toBe('2000000');
    await assertLedgerReconciles();
  });

  it('4. a third-party card on the statement -> REJECTED CARD_OWNER_MISMATCH, no credit', async () => {
    const carol = await onboard();
    const res = await submitDeposit(carol, '2000000', 'TRK-C0001');
    const id = (res.json['deposit'] as { id: string }).id;
    expect((await getDeposit(carol, id)).state).toBe('AWAITING_STATEMENT');

    const stranger = card(990_001);
    cards.setOutcome(stranger, 'mismatch');
    const imported = await importStatement([['TRK-C0001', 20_000_000n, stranger]]);
    expect(imported.status).toBe(201);

    const d = await getDeposit(carol, id);
    expect(d).toMatchObject({ state: 'REJECTED', rejectReason: 'CARD_OWNER_MISMATCH', cardCheck: 'FAIL' });
    expect(d.refundToMasked).toBe(maskCard(stranger));
    expect((await wallet(carol)).irr).toMatchObject({ available: '0', pendingDeposits: '0' });
    expect(await journalsCausedBy(id)).toEqual([]);

    const approve = await t.request('POST', `/v1/staff/deposits/${id}/approve`, { cookie: await staffCookie(staff['fin']!), body: {} });
    expect(approve.status).toBe(409);
    // another customer's deposit is invisible
    expect((await t.request('GET', `/v1/deposits/${id}`, { cookie: alice.cookie })).status).toBe(404);
    await assertLedgerReconciles();
  });

  it('5. a replayed withdrawal creates no second hold; the same key with a different body is a 422', async () => {
    const key = uuidv7();
    const { res, body } = await withdraw(alice, '300000', key);
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const id = (res.json['withdrawal'] as { id: string }).id;
    const before = await wallet(alice);

    const replay = await t.request('POST', '/v1/withdrawals', { cookie: alice.cookie, key, body });
    expect(replay.status).toBe(201);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect((replay.json['withdrawal'] as { id: string }).id).toBe(id);
    expect(await journalsCausedBy(id)).toHaveLength(1);
    expect(await wallet(alice)).toEqual(before);

    const changed = await t.request('POST', '/v1/withdrawals', { cookie: alice.cookie, key, body: { ...body, amountToman: '300001' } });
    expect(changed.status).toBe(422);
    expect(changed.json['code']).toBe('IDEMPOTENCY_KEY_REUSE');
    expect(await wallet(alice)).toEqual(before);

    // statement import replay: same key, same body -> stored answer, no new rows
    const csvKey = uuidv7();
    const first = await importStatement([['TRK-R0001', 10_000_000n, alice.cardNumber]], csvKey);
    const second = await importStatement([['TRK-R0001', 10_000_000n, alice.cardNumber]], csvKey);
    expect(second.headers['idempotency-replayed']).toBe('true');
    expect(second.json['importId']).toBe(first.json['importId']);
    await assertLedgerReconciles();
  });

  it('P5-1: a payout the customer-funds account cannot cover is refused cleanly until a top-up', async () => {
    const { res } = await withdraw(alice, '200000');
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const wd = res.json['withdrawal'] as { id: string; state: string };
    const fin = await staffCookie(staff['fin']!);
    if (wd.state === 'ON_HOLD') {
      expect((await t.request('POST', `/v1/staff/withdrawals/${wd.id}/release`, { cookie: fin, body: {} })).status).toBe(200);
    }

    // After net customer selling the money owed sits in the operating account: model that by
    // moving all but 1,000,000 IRR of the customer-funds bank out with a (real-shaped) transfer.
    const [bank, operating] = await Promise.all([
      ledger.getCompanyAccountId('customer_funds_bank', 'IRR'),
      ledger.getCompanyAccountId('operating_bank', 'IRR'),
    ]);
    const moved = (await ledger.getBalance(bank)) - 1_000_000n;
    const transfer = (from: string, to: string) =>
      ledger.postJournal({
        idempotencyKey: uuidv7(),
        type: 'TREASURY_TRANSFER',
        actor: { type: 'system' },
        lines: [
          { accountId: to, unit: 'IRR', side: 'debit', amount: moved },
          { accountId: from, unit: 'IRR', side: 'credit', amount: moved },
        ],
      });
    await transfer(bank, operating);

    const refused = await t.request('POST', `/v1/staff/withdrawals/${wd.id}/pay`, { cookie: fin, body: { trackingNumber: 'PAY-SHORT-1' } });
    expect(refused.status, JSON.stringify(refused.json)).toBe(409);
    expect(refused.json['code']).toBe('SEGREGATION_TOPUP_REQUIRED');
    const row = await ctx!.db.selectFrom('withdrawals').select(['state', 'paid_tracking_number']).where('id', '=', wd.id).executeTakeFirstOrThrow();
    expect(row).toEqual({ state: 'READY', paid_tracking_number: null });
    expect((await journalsCausedBy(wd.id)).map((j) => j.type)).toEqual(['HOLD_WITHDRAWAL']);

    await transfer(operating, bank); // the top-up
    const paid = await t.request('POST', `/v1/staff/withdrawals/${wd.id}/pay`, { cookie: fin, body: { trackingNumber: 'PAY-SHORT-1' } });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect((await journalsCausedBy(wd.id)).map((j) => j.type)).toEqual(['HOLD_WITHDRAWAL', 'WITHDRAWAL_PAID']);
    await assertLedgerReconciles();
  });

  it('P5-19: a payout cannot reuse a tracking number another company movement recorded at that bank', async () => {
    const { res } = await withdraw(alice, '100000');
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const wd = res.json['withdrawal'] as { id: string; state: string };
    const fin = await staffCookie(staff['fin']!);
    if (wd.state === 'ON_HOLD') {
      expect((await t.request('POST', `/v1/staff/withdrawals/${wd.id}/release`, { cookie: fin, body: {} })).status).toBe(200);
    }
    const bank = await ctx!.db.selectFrom('company_receiving_accounts').select('bank_code').orderBy('created_at').executeTakeFirstOrThrow();
    // a treasury transfer already recorded this number at the payout bank
    await sql`INSERT INTO company_bank_references (bank_code, tracking_number, source_type, source_id)
              VALUES (${bank.bank_code}, 'TRF-CROSS-1', 'treasury_transfer', ${uuidv7()})`.execute(ctx!.db);
    const dup = await t.request('POST', `/v1/staff/withdrawals/${wd.id}/pay`, { cookie: fin, body: { trackingNumber: 'TRF-CROSS-1' } });
    expect(dup.status).toBe(409);
    expect(dup.json['code']).toBe('DUPLICATE_TRACKING_NUMBER');

    const paid = await t.request('POST', `/v1/staff/withdrawals/${wd.id}/pay`, { cookie: fin, body: { trackingNumber: 'PAY-CROSS-2' } });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const ref = await ctx!.db
      .selectFrom('company_bank_references')
      .select(['source_type', 'source_id'])
      .where('bank_code', '=', bank.bank_code)
      .where('tracking_number', '=', 'PAY-CROSS-2')
      .executeTakeFirstOrThrow();
    expect(ref).toEqual({ source_type: 'withdrawal', source_id: wd.id });
    // every earlier payout was registered too (backfill + trigger)
    const unregistered = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM withdrawals w
       WHERE w.paid_tracking_number IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM company_bank_references r WHERE r.source_type = 'withdrawal' AND r.source_id = w.id)`.execute(ctx!.db);
    expect(unregistered.rows[0]?.n).toBe(0);
  });

  it('refuses a withdrawal to an unverified IBAN and below the minimum', async () => {
    const low = await t.request('POST', '/v1/withdrawals/otp', { cookie: alice.cookie, body: { amountToman: '99999', ibanId: alice.ibanId } });
    expect(low.status).toBe(422);
    expect(low.json['code']).toBe('AMOUNT_BELOW_MINIMUM');
    const other = await t.request('POST', '/v1/withdrawals/otp', { cookie: alice.cookie, body: { amountToman: '100000', ibanId: alice.cardId } });
    expect(other.status).toBe(422);
    expect(other.json['code']).toBe('BANK_INSTRUMENT_NOT_VERIFIED');
  });

  it('stores identifiers encrypted and never in audit rows', async () => {
    const rows = await ctx!.db.selectFrom('bank_instruments').select(['number_enc', 'masked']).execute();
    for (const r of rows) expect(r.number_enc.startsWith('enc:')).toBe(true);
    const audit = await ctx!.db.selectFrom('audit_events').select(['before_json', 'after_json', 'entity_id']).execute();
    const dump = JSON.stringify(audit);
    expect(dump).not.toContain(alice.cardNumber);
    expect(dump).not.toContain(alice.mobile);
  });
});
