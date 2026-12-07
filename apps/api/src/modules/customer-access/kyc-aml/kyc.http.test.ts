import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { LedgerService } from '../../money-core/ledger/application/ledger.service.js';
import { FakeCardIbanInquiryAdapter, FakeSmsAdapter } from '../../platform/adapters/fakes.js';
import { CARD_IBAN_INQUIRY_PORT, SMS_PORT } from '../../platform/adapters/ports.js';
import { buildTotp } from '../../platform/identity-access/application/staff-auth.service.js';
import { StaffProvisioningService } from '../../platform/identity-access/application/staff-provisioning.service.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[kyc.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const PASSWORD = 'correct horse battery staple';

/** Valid national ID whose last digit is `wantLast` (the identity fake keys off it). */
function nationalIdEndingWith(seed: number, wantLast: (d: number) => boolean): string {
  for (let n = seed; ; n += 1) {
    const body = String(200_000_000 + n * 13).slice(-9);
    let sum = 0;
    for (let i = 0; i < 9; i += 1) sum += Number(body[i]) * (10 - i);
    const r = sum % 11;
    const check = r < 2 ? r : 11 - r;
    if (wantLast(check)) return `${body}${check}`;
  }
}

function card(seed: number): string {
  const body = `621986${String(seed).padStart(9, '0')}`;
  let sum = 0;
  `${body}0`.split('').reverse().map(Number).forEach((d, i) => {
    let x = d;
    if (i % 2 === 1) {
      x *= 2;
      if (x > 9) x -= 9;
    }
    sum += x;
  });
  return `${body}${(10 - (sum % 10)) % 10}`;
}

function iban(seed: number): string {
  const bban = `055${String(seed).padStart(19, '0')}`;
  return `IR${String(98n - (BigInt(`${bban}182700`) % 97n)).padStart(2, '0')}${bban}`;
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4]).toString('base64');
const MP4 = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 1]).toString('base64');

describe.skipIf(ctx === null)('KYC tiers, bank accounts and staff customer controls (HTTP)', () => {
  let t: TestApp;
  let sms: FakeSmsAdapter;
  let cards: FakeCardIbanInquiryAdapter;
  let supportCookie: string;
  let gmCookie: string;
  let n = 0;

  async function staffLogin(username: string, role: string): Promise<string> {
    const p = await t.app.get(StaffProvisioningService).provision({ username, password: PASSWORD, displayName: username, roleCode: role });
    const res = await t.request('POST', '/v1/staff/auth/login', {
      body: { username, password: PASSWORD, totp: buildTotp(p.totpSecretBase32, username).generate() },
    });
    expect(res.status).toBe(200);
    return res.cookie!;
  }

  async function signIn(): Promise<{ id: string; cookie: string }> {
    n += 1;
    const mobile = `+98913800${String(n).padStart(4, '0')}`;
    await t.request('POST', '/v1/auth/otp/request', { body: { mobile } });
    const code = [...sms.sent].reverse().find((s) => s.mobileE164 === mobile)!.code;
    const res = await t.request('POST', '/v1/auth/otp/verify', { body: { mobile, code } });
    return { id: (res.json['customer'] as { id: string }).id, cookie: res.cookie! };
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    sms = t.app.get<FakeSmsAdapter>(SMS_PORT);
    cards = t.app.get<FakeCardIbanInquiryAdapter>(CARD_IBAN_INQUIRY_PORT);
    await sql`INSERT INTO staff_ip_allowlist (cidr, label) VALUES ('127.0.0.1/32', 'test loopback')`.execute(ctx!.db);
    await sql`INSERT INTO settings (key, value_json, value_type, affects_money) VALUES
                ('security.otp_max_requests_per_hour_per_ip', '1000', 'integer', false)`.execute(ctx!.db);
    supportCookie = await staffLogin('support.kyc', 'SUPPORT');
    gmCookie = await staffLogin('gm.kyc', 'GENERAL_MANAGER');
  }, 120_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('exposes tier limits from admin settings, not hardcoded values', async () => {
    const c = await signIn();
    const res = await t.request('GET', '/v1/kyc', { cookie: c.cookie });
    expect(res.status).toBe(200);
    expect(res.json['level']).toBe('L0');
    expect((res.json['tiers'] as Record<string, { dailyWithdrawalToman: string | null }>)['L2']!.dailyWithdrawalToman).toBe('500000000');
  });

  it('auto-approves L1 on a match, refuses a national ID used by another account, and validates the checksum', async () => {
    const a = await signIn();
    const id = nationalIdEndingWith(1, (d) => d !== 0 && d !== 9);
    const ok = await t.request('POST', '/v1/kyc/l1', { cookie: a.cookie, body: { nationalId: id, birthDate: '1365/05/20' } });
    expect(ok.status).toBe(201);
    expect(ok.json['level']).toBe('L1');

    const b = await signIn();
    const taken = await t.request('POST', '/v1/kyc/l1', { cookie: b.cookie, body: { nationalId: id, birthDate: '1365/05/20' } });
    expect(taken.status).toBe(409);
    expect(taken.json['code']).toBe('NATIONAL_ID_IN_USE');

    const bad = await t.request('POST', '/v1/kyc/l1', { cookie: b.cookie, body: { nationalId: '1234567890', birthDate: '1365/05/20' } });
    expect(bad.status).toBe(400);
    expect(bad.json['code']).toBe('NATIONAL_ID_INVALID');

    const profile = await t.request('GET', '/v1/profile', { cookie: a.cookie });
    const p = profile.json['profile'] as { nationalIdMasked: string; level: string };
    expect(p.level).toBe('L1');
    expect(p.nationalIdMasked).not.toContain(id.slice(3, 7));
    const row = await ctx!.db.selectFrom('customer_profiles').select(['national_id_enc', 'birth_date_enc']).where('customer_id', '=', a.id).executeTakeFirstOrThrow();
    expect(row.national_id_enc).toMatch(/^enc:/);
    expect(row.national_id_enc).not.toContain(id);
  });

  it('sends a mismatch to the review queue; staff with kyc_review approve it', async () => {
    const c = await signIn();
    const mismatch = nationalIdEndingWith(500, (d) => d === 0);
    const res = await t.request('POST', '/v1/kyc/l1', { cookie: c.cookie, body: { nationalId: mismatch, birthDate: '1370/01/01' } });
    expect(res.status).toBe(201);
    const req = res.json['request'] as { id: string; state: string; checkResult: string };
    expect(req).toMatchObject({ state: 'UNDER_REVIEW', checkResult: 'mismatch' });
    expect(res.json['level']).toBe('L0');

    const queue = await t.request('GET', '/v1/staff/kyc?state=UNDER_REVIEW', { cookie: supportCookie });
    const row = (queue.json['requests'] as Array<Record<string, unknown>>).find((r) => r['id'] === req.id);
    // AdminKyc: each inquiry on its own, masked identifiers, no bank account yet
    expect(row).toMatchObject({ level: 'L1', customerLevel: 'L0', checkResult: 'mismatch', bank: null, documents: [] });
    expect(row!['checks']).toMatchObject({ mobile: 'mismatch', registry: 'mismatch', bank: 'none', bankCheckedAt: null });
    expect(String(row!['mobileMasked'])).toContain('***');
    expect(String(row!['nationalIdMasked'])).not.toContain(mismatch.slice(3, 7));
    const kpis = queue.json['kpis'] as { pending: number; oldestPendingAt: string | null; approvedTodayManual: number };
    expect(kpis.pending).toBeGreaterThanOrEqual(1);
    expect(kpis.oldestPendingAt).not.toBeNull();
    expect((queue.json['tiers'] as { L2: { dailyBuyToman: string } }).L2.dailyBuyToman).toMatch(/^[0-9]+$/);
    expect((await t.request('GET', '/v1/staff/kyc?state=NOPE', { cookie: supportCookie })).status).toBe(400);

    // the birth date is decrypted for the reviewer, and every reading is audited
    const who = await t.request('GET', `/v1/staff/kyc/${req.id}`, { cookie: supportCookie });
    expect(who.json).toEqual({ id: req.id, birthDate: '1370/01/01' });
    const viewed = await ctx!.db.selectFrom('audit_events').select('action').where('entity_id', '=', req.id).where('action', '=', 'kyc.identity_viewed').execute();
    expect(viewed).toHaveLength(1);
    expect((await t.request('GET', `/v1/staff/kyc/${req.id}`, { cookie: c.cookie })).status).toBe(401);

    const approved = await t.request('POST', `/v1/staff/kyc/${req.id}/approve`, { cookie: supportCookie, body: {} });
    expect(approved.status).toBe(200);
    const after = await t.request('GET', '/v1/staff/kyc', { cookie: supportCookie });
    expect((after.json['requests'] as Array<{ id: string }>).map((r) => r.id)).not.toContain(req.id);
    expect((after.json['kpis'] as { approvedTodayManual: number }).approvedTodayManual).toBe(kpis.approvedTodayManual + 1);

    // a rejection with a written reason is counted, and its reason is the most common today
    const r2 = await signIn();
    const res2 = await t.request('POST', '/v1/kyc/l1', { cookie: r2.cookie, body: { nationalId: nationalIdEndingWith(700, (d) => d === 9), birthDate: '1371/02/02' } });
    const req2 = res2.json['request'] as { id: string };
    const q2 = await t.request('GET', '/v1/staff/kyc', { cookie: supportCookie });
    expect((q2.json['requests'] as Array<{ id: string; checks: unknown }>).find((r) => r.id === req2.id)?.checks).toMatchObject({ mobile: 'unknown', registry: 'unknown' });
    expect((await t.request('POST', `/v1/staff/kyc/${req2.id}/reject`, { cookie: supportCookie, body: { reason: 'کارت ملی ناخوانا' } })).status).toBe(200);
    const k2 = (await t.request('GET', '/v1/staff/kyc', { cookie: supportCookie })).json['kpis'] as { rejectedToday: number; topRejectReasonToday: string | null; avgReviewSeconds: number | null };
    expect(k2.rejectedToday).toBeGreaterThanOrEqual(1);
    expect(k2.topRejectReasonToday).toBe('کارت ملی ناخوانا');
    expect(k2.avgReviewSeconds).not.toBeNull();
    expect((await t.request('GET', '/v1/kyc', { cookie: c.cookie })).json['level']).toBe('L1');
    const again = await t.request('POST', `/v1/staff/kyc/${req.id}/reject`, { cookie: supportCookie, body: { reason: 'late' } });
    expect(again.status).toBe(409);
  });

  it('verifies bank accounts through the inquiry adapter, promotes to L2, and blocks deleting an account in use', async () => {
    const c = await signIn();
    await t.request('POST', '/v1/kyc/l1', { cookie: c.cookie, body: { nationalId: nationalIdEndingWith(900, (d) => d !== 0 && d !== 9), birthDate: '1370/01/01' } });

    const foreign = card(77);
    cards.setOutcome(foreign, 'mismatch');
    const rejected = await t.request('POST', '/v1/bank-accounts', { cookie: c.cookie, body: { kind: 'CARD', number: foreign } });
    expect((rejected.json['instrument'] as { status: string }).status).toBe('REJECTED');
    expect((await t.request('GET', '/v1/kyc', { cookie: c.cookie })).json['level']).toBe('L1');

    cards.failNext = new Error('timeout');
    const unknown = await t.request('POST', '/v1/bank-accounts', { cookie: c.cookie, body: { kind: 'CARD', number: card(78) } });
    expect((unknown.json['instrument'] as { status: string }).status).toBe('UNKNOWN');

    const invalid = await t.request('POST', '/v1/bank-accounts', { cookie: c.cookie, body: { kind: 'CARD', number: '6037990000000007' } });
    expect(invalid.json['code']).toBe('CARD_NUMBER_INVALID');

    const ibanRes = await t.request('POST', '/v1/bank-accounts', { cookie: c.cookie, body: { kind: 'IBAN', number: iban(9) } });
    const ib = ibanRes.json['instrument'] as { id: string; status: string; masked: string };
    expect(ib.status).toBe('VERIFIED');
    expect(ib.masked).toMatch(/^IR\d\d-\*{4}-\*{4}-\d{4}$/);
    expect(ibanRes.json['promotedToL2']).toBe(true);
    const dup = await t.request('POST', '/v1/bank-accounts', { cookie: c.cookie, body: { kind: 'IBAN', number: iban(9) } });
    expect(dup.json['code']).toBe('BANK_INSTRUMENT_DUPLICATE');

    // fund the customer directly in the ledger and open a withdrawal to that IBAN
    const ledger = t.app.get(LedgerService);
    await ledger.postJournal({
      idempotencyKey: '01900000-0000-7000-8000-000000000001',
      type: 'DEPOSIT', // the customer-funds guard (P5-1) allows only real deposit-shaped types
      actor: { type: 'system' },
      lines: [
        { accountId: await ledger.getCompanyAccountId('customer_funds_bank', 'IRR'), unit: 'IRR', side: 'debit', amount: 50_000_000n },
        { accountId: await ledger.getCustomerAccountId(c.id, 'available', 'IRR'), unit: 'IRR', side: 'credit', amount: 50_000_000n },
      ],
    });
    const otp = await t.request('POST', '/v1/withdrawals/otp', { cookie: c.cookie, body: { amountToman: '1000000', ibanId: ib.id } });
    const mobileCode = sms.sent[sms.sent.length - 1]!.code;
    const w = await t.request('POST', '/v1/withdrawals', {
      cookie: c.cookie,
      body: { amountToman: '1000000', ibanId: ib.id, challengeId: otp.json['challengeId'], code: mobileCode },
    });
    expect(w.status, JSON.stringify(w.json)).toBe(201);
    // no approved deposit -> the no-trade rule does not apply
    expect((w.json['withdrawal'] as { state: string }).state).toBe('READY');

    const blocked = await t.request('DELETE', `/v1/bank-accounts/${ib.id}`, { cookie: c.cookie });
    expect(blocked.status).toBe(409);
    expect(blocked.json['code']).toBe('BANK_INSTRUMENT_IN_USE');
    const removed = await t.request('DELETE', `/v1/bank-accounts/${(unknown.json['instrument'] as { id: string }).id}`, { cookie: c.cookie });
    expect(removed.status).toBe(200);

    // L3: both documents -> review -> approve
    const doc1 = await t.request('POST', '/v1/kyc/l3/documents', { cookie: c.cookie, body: { kind: 'NATIONAL_ID_CARD', contentType: 'image/png', dataBase64: PNG } });
    expect(doc1.status, JSON.stringify(doc1.json)).toBe(201);
    const spoofed = await t.request('POST', '/v1/kyc/l3/documents', { cookie: c.cookie, body: { kind: 'SELFIE_VIDEO', contentType: 'video/mp4', dataBase64: PNG } });
    expect(spoofed.json['code']).toBe('UPLOAD_REJECTED');
    const doc2 = await t.request('POST', '/v1/kyc/l3/documents', { cookie: c.cookie, body: { kind: 'SELFIE_VIDEO', contentType: 'video/mp4', dataBase64: MP4 } });
    expect(doc2.json['state']).toBe('UNDER_REVIEW');
    const l3 = doc2.json['requestId'] as string;
    const q3 = await t.request('GET', '/v1/staff/kyc', { cookie: supportCookie });
    const r3 = (q3.json['requests'] as Array<Record<string, unknown>>).find((r) => r['id'] === l3);
    expect(r3).toMatchObject({ level: 'L3', customerLevel: 'L2', bank: { kind: 'IBAN', masked: ib.masked } });
    expect(r3!['checks']).toMatchObject({ mobile: 'match', registry: 'match', bank: 'match' });
    expect((r3!['documents'] as Array<{ kind: string }>).map((d) => d.kind).sort()).toEqual(['NATIONAL_ID_CARD', 'SELFIE_VIDEO']);
    const image = await t.request('GET', `/v1/staff/kyc/${l3}/documents/NATIONAL_ID_CARD`, { cookie: supportCookie });
    expect(image.status).toBe(200);
    expect(image.headers['content-type']).toBe('image/png');
    expect(image.headers['cache-control']).toBe('no-store');
    const video = await t.request('GET', `/v1/staff/kyc/${l3}/documents/SELFIE_VIDEO`, { cookie: supportCookie });
    expect(video.headers['content-type']).toBe('video/mp4');
    expect((await t.request('GET', `/v1/staff/kyc/${l3}/documents/PASSPORT`, { cookie: supportCookie })).status).toBe(400);
    const docViews = await ctx!.db.selectFrom('audit_events').select('action').where('entity_id', '=', l3).where('action', '=', 'kyc.document_viewed').execute();
    expect(docViews).toHaveLength(2);
    const approve = await t.request('POST', `/v1/staff/kyc/${doc2.json['requestId'] as string}/approve`, { cookie: supportCookie, body: {} });
    expect(approve.status).toBe(200);
    expect((await t.request('GET', '/v1/kyc', { cookie: c.cookie })).json['level']).toBe('L3');
  });

  it('lets staff find a customer, and blocking needs manage_block_customers and revokes sessions', async () => {
    const c = await signIn();
    const list = await t.request('GET', '/v1/staff/customers?limit=200', { cookie: supportCookie });
    expect((list.json['customers'] as Array<{ id: string; mobileMasked: string }>).find((x) => x.id === c.id)?.mobileMasked).toContain('***');
    const detail = await t.request('GET', `/v1/staff/customers/${c.id}`, { cookie: supportCookie });
    expect(detail.status).toBe(200);
    expect(detail.json['wallet']).toBeTruthy();

    const denied = await t.request('POST', `/v1/staff/customers/${c.id}/status`, { cookie: supportCookie, body: { status: 'BLOCKED', reason: 'fraud' } });
    expect(denied.status).toBe(403);
    const blocked = await t.request('POST', `/v1/staff/customers/${c.id}/status`, { cookie: gmCookie, body: { status: 'BLOCKED', reason: 'fraud' } });
    expect(blocked.status).toBe(200);
    expect((await t.request('GET', '/v1/wallet', { cookie: c.cookie })).status).toBe(401);
  });

  it('lists customers for AdminCustomers: chip partition, level, search, sort and figures', async () => {
    const c = await signIn();
    const ledger = t.app.get(LedgerService);
    await ledger.postJournal({
      idempotencyKey: '01900000-0000-7000-8000-0000000000c1',
      type: 'DEPOSIT',
      actor: { type: 'system' },
      lines: [
        { accountId: await ledger.getCompanyAccountId('customer_funds_bank', 'IRR'), unit: 'IRR', side: 'debit', amount: 987_650_000n },
        { accountId: await ledger.getCustomerAccountId(c.id, 'available', 'IRR'), unit: 'IRR', side: 'credit', amount: 987_650_000n },
      ],
    });
    type Row = { id: string; level: string; status: string; watched: boolean; walletIrr: string; goldMg: string; coins: string; mobileMasked: string; lastActivityAt: string };
    const get = async (qs: string) => {
      const res = await t.request('GET', `/v1/staff/customers?${qs}`, { cookie: supportCookie });
      expect(res.status, JSON.stringify(res.json)).toBe(200);
      return res.json as { customers: Row[]; total: number; counts: Record<string, number>; kpis: Record<string, number> };
    };

    const all = await get('limit=200');
    expect(all.customers.find((x) => x.id === c.id)).toMatchObject({ level: 'L0', status: 'ACTIVE', watched: false, walletIrr: '987650000', goldMg: '0', coins: '0' });
    expect(all.counts['all']).toBe(all.counts['verified']! + all.counts['pending']! + all.counts['blocked']!);
    expect(all.kpis['total']).toBe(all.counts['all']);
    expect(all.kpis['signupsToday']).toBeGreaterThanOrEqual(1);
    expect(all.total).toBe(all.counts['all']);

    // an L0 customer sits under "pending", never "verified"
    expect((await get('group=pending&limit=200')).customers.some((x) => x.id === c.id)).toBe(true);
    expect((await get('group=verified&limit=200')).customers.some((x) => x.id === c.id)).toBe(false);
    expect((await get('level=L2&limit=200')).customers.every((x) => x.level === 'L2')).toBe(true);

    // the richest wallet first
    const rich = await get('sort=toman&limit=5');
    const wallets = rich.customers.map((x) => BigInt(x.walletIrr));
    expect(wallets).toEqual([...wallets].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)));
    expect(BigInt(rich.customers[0]!.walletIrr)).toBeGreaterThanOrEqual(987_650_000n);

    // search by the mobile, typed as the customer would (0913…), also in Persian digits
    const { mobile_e164: mobile } = await ctx!.db.selectFrom('customers').select('mobile_e164').where('id', '=', c.id).executeTakeFirstOrThrow();
    const local = `0${mobile.slice(3)}`;
    const found = await get(`q=${encodeURIComponent(local)}`);
    expect(found.customers.map((x) => x.id)).toEqual([c.id]);
    const persian = local.replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!);
    expect((await get(`q=${encodeURIComponent(persian)}`)).customers.map((x) => x.id)).toEqual([c.id]);

    // watched customers are counted and flagged
    const watch = await t.request('POST', `/v1/staff/customers/${c.id}/watch`, { cookie: gmCookie, body: { watched: true, reason: 'aml' } });
    expect(watch.status, JSON.stringify(watch.json)).toBe(200);
    const after = await get(`q=${encodeURIComponent(local)}`);
    expect(after.customers[0]!.watched).toBe(true);
    expect(after.kpis['watched']).toBeGreaterThanOrEqual(1);

    // AdminCustomer: the file, a note, then signing the customer out everywhere
    const detail = await t.request('GET', `/v1/staff/customers/${c.id}`, { cookie: supportCookie });
    expect(detail.status).toBe(200);
    expect(detail.json['watched']).toBe(true);
    expect(detail.json['memberSince']).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(detail.json['limitsUsedToday']).toEqual({ buyIrr: '0', sellIrr: '0', withdrawalIrr: '0' });
    expect(detail.json['orderCount']).toBe(0);
    const security = detail.json['security'] as { lastLoginAt: string | null; activeSessions: number; lastLoginDevice: string | null };
    expect(security.activeSessions).toBeGreaterThanOrEqual(1);
    expect(security.lastLoginAt).not.toBeNull();
    expect((detail.json['activity'] as Array<{ kind: string }>).some((a) => a.kind === 'login')).toBe(true);
    expect(JSON.stringify(detail.json)).not.toContain(mobile);

    const note = await t.request('POST', `/v1/staff/customers/${c.id}/notes`, { cookie: supportCookie, body: { text: '  تماس گرفت؛ رسید را دوباره می‌فرستد  ' } });
    expect(note.status, JSON.stringify(note.json)).toBe(201);
    const blank = await t.request('POST', `/v1/staff/customers/${c.id}/notes`, { cookie: supportCookie, body: { text: '   ' } });
    expect(blank.status).toBe(400);
    const notes = (await t.request('GET', `/v1/staff/customers/${c.id}`, { cookie: supportCookie })).json['notes'] as Array<{ text: string; authorName: string }>;
    expect(notes).toHaveLength(1);
    expect(notes[0]!.text).toBe('تماس گرفت؛ رسید را دوباره می‌فرستد');
    await expect(sql`UPDATE customer_notes SET text = 'x'`.execute(ctx!.db)).rejects.toThrow();

    const supportRevoke = await t.request('POST', `/v1/staff/customers/${c.id}/sessions/revoke`, { cookie: supportCookie, body: {} });
    expect(supportRevoke.status).toBe(403);
    const revoke = await t.request('POST', `/v1/staff/customers/${c.id}/sessions/revoke`, { cookie: gmCookie, body: {} });
    expect(revoke.status, JSON.stringify(revoke.json)).toBe(200);
    expect((await t.request('GET', '/v1/wallet', { cookie: c.cookie })).status).toBe(401);
    expect(((await t.request('GET', `/v1/staff/customers/${c.id}`, { cookie: supportCookie })).json['security'] as { activeSessions: number }).activeSessions).toBe(0);

    const csv = await t.app.inject({ method: 'GET', url: `/v1/staff/customers/export.csv?q=${encodeURIComponent(local)}`, headers: { cookie: supportCookie } });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    const [head, line, extra] = csv.body.split('\n');
    expect(head).toBe('customer_id,name,mobile_masked,level,status,watched,wallet_irr,gold_mg,coins,last_activity_at,created_at');
    expect(line).toContain(`${c.id},,0913`);
    expect(line).toContain(',L0,ACTIVE,yes,987650000,0,0,');
    expect(extra).toBeUndefined();

    expect((await t.request('GET', '/v1/staff/customers?sort=nope', { cookie: supportCookie })).status).toBe(400);
    expect((await t.request('GET', '/v1/staff/customers?group=nope', { cookie: supportCookie })).status).toBe(400);
  });

  it('marks notifications read', async () => {
    const c = await signIn();
    await ctx!.db
      .insertInto('customer_notifications')
      .values({ customer_id: c.id, kind: 'DEPOSIT_APPROVED', data_json: JSON.stringify({ amountIrr: '10' }) })
      .execute();
    const list = await t.request('GET', '/v1/notifications', { cookie: c.cookie });
    expect(list.json['unread']).toBe(1);
    const read = await t.request('POST', '/v1/notifications/read-all', { cookie: c.cookie, body: {} });
    expect(read.json['updated']).toBe(1);
    expect((await t.request('GET', '/v1/notifications', { cookie: c.cookie })).json['unread']).toBe(0);
  });
});
