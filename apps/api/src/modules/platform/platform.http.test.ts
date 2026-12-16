import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LedgerService } from '../money-core/ledger/application/ledger.service.js';
import { setupTestDb, type TestDb } from '../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../test-support/test-app.js';
import { FakeSmsAdapter } from './adapters/fakes.js';
import { SMS_PORT } from './adapters/ports.js';
import { ApprovalsService } from './approvals/application/approvals.service.js';
import { AuditService } from './audit/audit.service.js';
import { buildTotp } from './identity-access/application/staff-auth.service.js';
import { StaffProvisioningService } from './identity-access/application/staff-provisioning.service.js';
import { SettingsService } from './settings/settings.service.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[platform.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const PASSWORD = 'correct horse battery staple';

interface Staff {
  id: string;
  username: string;
  secret: string;
}

describe.skipIf(ctx === null)('platform HTTP (identity, approvals, settings, audit) on real PostgreSQL', () => {
  let t: TestApp;
  let sms: FakeSmsAdapter;
  let audit: AuditService;
  let settings: SettingsService;
  let approvals: ApprovalsService;
  let ledger: LedgerService;
  const staff: Record<string, Staff> = {};

  async function provision(username: string, roleCode: string): Promise<Staff> {
    const svc = t.app.get(StaffProvisioningService);
    const p = await svc.provision({ username, password: PASSWORD, displayName: username, roleCode });
    return { id: p.id, username, secret: p.totpSecretBase32 };
  }

  const totpFor = (s: Staff): string => buildTotp(s.secret, s.username).generate();

  async function login(s: Staff, overrides: { password?: string; totp?: string } = {}) {
    return t.request('POST', '/v1/staff/auth/login', {
      body: { username: s.username, password: overrides.password ?? PASSWORD, totp: overrides.totp ?? totpFor(s) },
    });
  }

  async function sessionFor(s: Staff): Promise<string> {
    const res = await login(s);
    expect(res.status).toBe(200);
    return res.cookie!;
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    sms = t.app.get<FakeSmsAdapter>(SMS_PORT);
    audit = t.app.get(AuditService);
    settings = t.app.get(SettingsService);
    approvals = t.app.get(ApprovalsService);
    ledger = t.app.get(LedgerService);

    await sql`INSERT INTO staff_ip_allowlist (cidr, label) VALUES ('127.0.0.1/32', 'test loopback')`.execute(ctx!.db);
    // plenty of OTP headroom for the shared test IP (the rate-limit test targets the per-mobile limit)
    await sql`INSERT INTO settings (key, value_json, value_type, affects_money)
              VALUES ('security.otp_max_requests_per_hour_per_ip', '1000', 'integer', false)`.execute(ctx!.db);
    // never let Argon2-heavy lockout tests hit unrelated users
    staff['gm'] = await provision('gm.one', 'GENERAL_MANAGER');
    staff['fin'] = await provision('fin.one', 'FINANCE');
    staff['desk'] = await provision('desk.one', 'DESK');
    staff['fin2'] = await provision('fin.two', 'FINANCE');
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  // -------------------------------------------------------------------------
  describe('health', () => {
    it('serves /health and /v1/health', async () => {
      for (const url of ['/health', '/v1/health']) {
        const res = await t.request('GET', url);
        expect(res.status, url).toBe(200);
        expect(res.json['status']).toBe('ok');
      }
    });
  });

  // -------------------------------------------------------------------------
  describe('staff authentication', () => {
    it('signs in with password + TOTP and sets a hardened session cookie', async () => {
      const res = await login(staff['gm']!);
      expect(res.status).toBe(200);
      expect(res.setCookie).toMatch(/^sg_staff_session=/);
      expect(res.setCookie).toContain('HttpOnly');
      expect(res.setCookie).toContain('Secure');
      expect(res.setCookie).toContain('SameSite=Strict');
      expect(JSON.stringify(res.json)).not.toContain(res.cookie!.split('=')[1]!);
      const staffBody = res.json['staff'] as { role: string; permissions: string[] };
      expect(staffBody.role).toBe('GENERAL_MANAGER');
      expect(staffBody.permissions).toContain('settings_staff');

      const me = await t.request('GET', '/v1/staff/me', { cookie: res.cookie });
      expect(me.status).toBe(200);
      // the admin pages read the same member as auth/me
      const authMe = await t.request('GET', '/v1/staff/auth/me', { cookie: res.cookie });
      expect(authMe.status).toBe(200);
      expect(authMe.json).toEqual(me.json);
      const events = await audit.list({ action: 'staff.login', actorId: staff['gm']!.id });
      expect(events.length).toBeGreaterThan(0);
    });

    it('refuses a wrong password and a wrong TOTP with the same indistinguishable answer, and audits both', async () => {
      const bad = await login(staff['desk']!, { password: 'definitely-not-the-password' });
      const badTotp = await login(staff['desk']!, { totp: '000000' === totpFor(staff['desk']!) ? '111111' : '000000' });
      const unknown = await t.request('POST', '/v1/staff/auth/login', {
        body: { username: 'nobody.here', password: PASSWORD, totp: '123456' },
      });
      for (const res of [bad, badTotp, unknown]) {
        expect(res.status).toBe(401);
        expect(res.json['code']).toBe('INVALID_CREDENTIALS');
        expect(res.cookie).toBeUndefined();
      }
      const failures = await audit.list({ action: 'staff.login.failed', limit: 10 });
      expect(failures.length).toBeGreaterThanOrEqual(3);
    });

    it('locks the account after 5 failed sign-ins (settings-driven)', async () => {
      const locky = await provision('locky.user', 'SUPPORT');
      for (let i = 0; i < 5; i += 1) {
        const res = await login(locky, { password: `wrong-password-${i}` });
        expect(res.status).toBe(401);
      }
      const correct = await login(locky);
      expect(correct.status).toBe(423);
      expect(correct.json['code']).toBe('ACCOUNT_LOCKED');
      const locked = await audit.list({ action: 'staff.locked', actorId: locky.id });
      expect(locked).toHaveLength(1);
    });

    it('denies sign-in from an IP that is not on the allow-list', async () => {
      await sql`UPDATE staff_ip_allowlist SET enabled = false`.execute(ctx!.db);
      try {
        const res = await login(staff['fin']!);
        expect(res.status).toBe(403);
        expect(res.json['code']).toBe('IP_NOT_ALLOWED');
        // an existing session is also cut off (checked on every request)
      } finally {
        await sql`UPDATE staff_ip_allowlist SET enabled = true`.execute(ctx!.db);
      }
    });

    it('requires the Idempotency-Key and the CSRF header on mutating requests', async () => {
      const noKey = await t.request('POST', '/v1/staff/auth/login', {
        key: null,
        body: { username: 'gm.one', password: PASSWORD, totp: '123456' },
      });
      expect(noKey.status).toBe(400);
      expect(noKey.json['code']).toBe('IDEMPOTENCY_KEY_REQUIRED');

      const noCsrf = await t.request('POST', '/v1/staff/auth/login', {
        csrf: false,
        body: { username: 'gm.one', password: PASSWORD, totp: '123456' },
      });
      expect(noCsrf.status).toBe(403);

      const badOrigin = await t.request('POST', '/v1/staff/auth/login', {
        headers: { origin: 'https://evil.example' },
        body: { username: 'gm.one', password: PASSWORD, totp: '123456' },
      });
      expect(badOrigin.status).toBe(403);
    });

    it('treats a replayed login key as the same request (no second attempt counted)', async () => {
      const s = staff['fin2']!;
      const key = uuidv7();
      const first = await t.request('POST', '/v1/staff/auth/login', {
        key,
        body: { username: s.username, password: 'wrong-password-1', totp: totpFor(s) },
      });
      const second = await t.request('POST', '/v1/staff/auth/login', {
        key,
        body: { username: s.username, password: 'wrong-password-1', totp: totpFor(s) },
      });
      expect(first.status).toBe(401);
      expect(second.status).toBe(401);
      expect(second.headers['idempotency-replayed']).toBe('true');
      const row = await ctx!.db.selectFrom('staff_users').select('failed_login_count').where('id', '=', s.id).executeTakeFirstOrThrow();
      expect(row.failed_login_count).toBe(1);
      // reset so later tests are unaffected
      await sql`UPDATE staff_users SET failed_login_count = 0 WHERE id = ${s.id}`.execute(ctx!.db);
    });

    it('rejects unauthenticated access and enforces the permission matrix (deny by default)', async () => {
      expect((await t.request('GET', '/v1/staff/approvals')).status).toBe(401);
      const deskCookie = await sessionFor(staff['desk']!);
      expect((await t.request('GET', '/v1/staff/approvals', { cookie: deskCookie })).status).toBe(200);
      // DESK has no second-approval permission
      const approve = await t.request('POST', `/v1/staff/approvals/${uuidv7()}/approve`, { cookie: deskCookie, body: {} });
      expect(approve.status).toBe(403);
      expect(approve.json['code']).toBe('FORBIDDEN');
    });

    it('expires an idle staff session (settings-driven) and revokes on logout', async () => {
      const cookie = await sessionFor(staff['fin']!);
      expect((await t.request('GET', '/v1/staff/me', { cookie })).status).toBe(200);
      await sql`UPDATE sessions SET last_seen_at = now() - interval '2 hours' WHERE actor_id = ${staff['fin']!.id}`.execute(ctx!.db);
      expect((await t.request('GET', '/v1/staff/me', { cookie })).status).toBe(401);

      const cookie2 = await sessionFor(staff['fin']!);
      const out = await t.request('POST', '/v1/staff/auth/logout', { cookie: cookie2, body: {} });
      expect(out.status).toBe(200);
      expect((await t.request('GET', '/v1/staff/me', { cookie: cookie2 })).status).toBe(401);
    });
  });

  // -------------------------------------------------------------------------
  describe('customer OTP', () => {
    const mobile = (n: number): string => `+98935000${String(n).padStart(4, '0')}`;
    const lastCode = (m: string): string => [...sms.sent].reverse().find((s) => s.mobileE164 === m)!.code;

    it('requests a code through the SMS port, verifies it and sets a hardened cookie', async () => {
      const m = mobile(1);
      const req = await t.request('POST', '/v1/auth/otp/request', { body: { mobile: m } });
      expect(req.status).toBe(200);
      expect(sms.sent.filter((s) => s.mobileE164 === m)).toHaveLength(1);
      const code = lastCode(m);
      expect(JSON.stringify(req.json)).not.toContain(code);

      const verify = await t.request('POST', '/v1/auth/otp/verify', { body: { mobile: m, code } });
      expect(verify.status).toBe(200);
      expect(verify.setCookie).toMatch(/^sg_customer_session=/);
      expect(verify.setCookie).toContain('HttpOnly');
      expect(verify.setCookie).toContain('Secure');
      expect(verify.setCookie).toContain('SameSite=Strict');

      const me = await t.request('GET', '/v1/me', { cookie: verify.cookie });
      expect(me.status).toBe(200);
      expect(JSON.stringify(me.json)).not.toContain(m.slice(3));
      expect((await t.request('GET', '/v1/me')).status).toBe(401);

      // the code is single use
      const again = await t.request('POST', '/v1/auth/otp/verify', { body: { mobile: m, code } });
      expect(again.status).toBe(401);

      // no code or mobile number in audit rows
      const events = await audit.list({ limit: 200 });
      const dump = JSON.stringify(events.map((e) => [e.before, e.after, e.entityId]));
      expect(dump).not.toContain(code);
      expect(dump).not.toContain(m);

      const out = await t.request('POST', '/v1/auth/logout', { cookie: verify.cookie, body: {} });
      expect(out.status).toBe(200);
      expect((await t.request('GET', '/v1/me', { cookie: verify.cookie })).status).toBe(401);
    });

    it('does not resend the SMS when the same Idempotency-Key is replayed', async () => {
      const m = mobile(2);
      const key = uuidv7();
      const a = await t.request('POST', '/v1/auth/otp/request', { key, body: { mobile: m } });
      const b = await t.request('POST', '/v1/auth/otp/request', { key, body: { mobile: m } });
      expect(a.status).toBe(200);
      expect(b.status).toBe(200);
      expect(b.headers['idempotency-replayed']).toBe('true');
      expect(sms.sent.filter((s) => s.mobileE164 === m)).toHaveLength(1);

      const diff = await t.request('POST', '/v1/auth/otp/request', { key, body: { mobile: mobile(3) } });
      expect(diff.status).toBe(422);
      expect(diff.json['code']).toBe('IDEMPOTENCY_KEY_REUSE');
    });

    it('enforces the resend cooldown per mobile number', async () => {
      const m = mobile(4);
      expect((await t.request('POST', '/v1/auth/otp/request', { body: { mobile: m } })).status).toBe(200);
      const second = await t.request('POST', '/v1/auth/otp/request', { body: { mobile: m } });
      expect(second.status).toBe(429);
      expect(second.json['code']).toBe('RATE_LIMITED');
      expect(sms.sent.filter((s) => s.mobileE164 === m)).toHaveLength(1);
    });

    it('locks the challenge after too many wrong codes, even for the right code', async () => {
      const m = mobile(5);
      await t.request('POST', '/v1/auth/otp/request', { body: { mobile: m } });
      const code = lastCode(m);
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i += 1) {
        const res = await t.request('POST', '/v1/auth/otp/verify', { body: { mobile: m, code: wrong } });
        expect(res.status).toBe(401);
        expect(res.json['code']).toBe('OTP_INVALID');
      }
      const locked = await t.request('POST', '/v1/auth/otp/verify', { body: { mobile: m, code } });
      expect(locked.status).toBe(429);
      expect(locked.json['code']).toBe('OTP_ATTEMPTS_EXCEEDED');
    });

    it('refuses an expired code (database clock)', async () => {
      const m = mobile(6);
      await t.request('POST', '/v1/auth/otp/request', { body: { mobile: m } });
      const code = lastCode(m);
      await sql`UPDATE customer_otp_challenges SET expires_at = now() - interval '1 second' WHERE mobile_e164 = ${m}`.execute(ctx!.db);
      const res = await t.request('POST', '/v1/auth/otp/verify', { body: { mobile: m, code } });
      expect(res.status).toBe(401);
      expect(res.json['code']).toBe('OTP_EXPIRED');
    });

    it('stores codes hashed, never in clear', async () => {
      const m = mobile(7);
      await t.request('POST', '/v1/auth/otp/request', { body: { mobile: m } });
      const code = lastCode(m);
      const row = await ctx!.db.selectFrom('customer_otp_challenges').select('code_hash').where('mobile_e164', '=', m).executeTakeFirstOrThrow();
      expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.code_hash).not.toContain(code);
    });

    it('rejects malformed input', async () => {
      const res = await t.request('POST', '/v1/auth/otp/request', { body: { mobile: '09121234567' } });
      expect(res.status).toBe(400);
      expect(res.json['code']).toBe('VALIDATION');
    });
  });

  // -------------------------------------------------------------------------
  describe('approvals (maker-checker)', () => {
    async function submitSetting(cookie: string, value: number) {
      return t.request('POST', '/v1/staff/approvals', {
        cookie,
        body: { type: 'UPDATE_SETTING_MONEY', payload: { key: 'fees.commission_ppm', value } },
      });
    }

    it('lets a second approver execute the stored command; the maker cannot approve their own request', async () => {
      const gm = await sessionFor(staff['gm']!);
      const fin = await sessionFor(staff['fin']!);

      const submitted = await submitSetting(gm, 4000);
      expect(submitted.status).toBe(201);
      const id = (submitted.json['approval'] as { id: string }).id;
      expect((submitted.json['approval'] as { state: string }).state).toBe('PENDING');

      // maker == checker: refused by the service, request stays PENDING, denial audited
      const self = await t.request('POST', `/v1/staff/approvals/${id}/approve`, { cookie: gm, body: {} });
      expect(self.status).toBe(403);
      expect(self.json['code']).toBe('MAKER_CHECKER_VIOLATION');
      expect((await approvals.get(id))!.state).toBe('PENDING');
      expect((await settings.getInt('fees.commission_ppm'))).toBe(5000);
      expect(await audit.list({ action: 'approval.self_decision_denied' })).not.toHaveLength(0);

      // a different checker with the permission approves; the stored command runs in the same tx
      const ok = await t.request('POST', `/v1/staff/approvals/${id}/approve`, { cookie: fin, body: {} });
      expect(ok.status).toBe(200);
      expect((ok.json['approval'] as { state: string; checkerId: string }).checkerId).toBe(staff['fin']!.id);
      expect(await settings.getInt('fees.commission_ppm')).toBe(4000);

      // terminal: cannot be decided again
      const again = await t.request('POST', `/v1/staff/approvals/${id}/approve`, { cookie: fin, body: {} });
      expect(again.status).toBe(409);
      expect(again.json['code']).toBe('APPROVAL_NOT_PENDING');

      // outbox + audit written in the same transactions
      const outbox = await ctx!.db.selectFrom('outbox_events').select('type').where('aggregate_id', '=', id).execute();
      expect(outbox.map((o) => o.type).sort()).toEqual(['approval.approved', 'approval.submitted']);
      const history = await audit.list({ limit: 200 });
      expect(history.filter((e) => e.entityId === id).map((e) => e.action).sort()).toEqual(
        ['approval.approved', 'approval.self_decision_denied', 'approval.submitted'],
      );
    });

    it('supports rejection with a reason and keeps the setting unchanged', async () => {
      const gm = await sessionFor(staff['gm']!);
      const fin = await sessionFor(staff['fin']!);
      const submitted = await submitSetting(gm, 1234);
      const id = (submitted.json['approval'] as { id: string }).id;
      const rejected = await t.request('POST', `/v1/staff/approvals/${id}/reject`, { cookie: fin, body: { reason: 'not today' } });
      expect(rejected.status).toBe(200);
      expect((rejected.json['approval'] as { state: string; outcome: string }).state).toBe('REJECTED');
      expect((rejected.json['approval'] as { outcome: string }).outcome).toBe('not today');
      expect(await settings.getInt('fees.commission_ppm')).toBe(4000);
      const selfReject = await submitSetting(gm, 999);
      const selfId = (selfReject.json['approval'] as { id: string }).id;
      const denied = await t.request('POST', `/v1/staff/approvals/${selfId}/reject`, { cookie: gm, body: { reason: 'self' } });
      expect(denied.status).toBe(403);
      expect(denied.json['code']).toBe('MAKER_CHECKER_VIOLATION');
    });

    it('checks the maker permission per command type and refuses types without a handler', async () => {
      const desk = await sessionFor(staff['desk']!);
      const noPerm = await submitSetting(desk, 1);
      expect(noPerm.status).toBe(403);

      const gm = await sessionFor(staff['gm']!);
      const unsupported = await t.request('POST', '/v1/staff/approvals', {
        cookie: gm,
        body: { type: 'DEPOSIT_SECOND_APPROVAL', payload: {} },
      });
      expect(unsupported.status).toBe(422);
      expect(unsupported.json['code']).toBe('APPROVAL_TYPE_UNSUPPORTED');

      const invalid = await t.request('POST', '/v1/staff/approvals', {
        cookie: gm,
        body: { type: 'UPDATE_SETTING_MONEY', payload: { nope: true } },
      });
      expect(invalid.status).toBe(400);
    });

    it('is idempotent: same key returns the same request, a different body is a 422', async () => {
      const gm = await sessionFor(staff['gm']!);
      const key = uuidv7();
      const body = { type: 'UPDATE_SETTING_MONEY', payload: { key: 'fees.commission_ppm', value: 4100 } };
      const a = await t.request('POST', '/v1/staff/approvals', { cookie: gm, key, body });
      const b = await t.request('POST', '/v1/staff/approvals', { cookie: gm, key, body });
      expect(a.status).toBe(201);
      expect(b.status).toBe(201);
      expect(b.headers['idempotency-replayed']).toBe('true');
      expect((b.json['approval'] as { id: string }).id).toBe((a.json['approval'] as { id: string }).id);
      const count = await ctx!.db
        .selectFrom('approval_requests')
        .select(sql<bigint>`count(*)`.as('n'))
        .where('id', '=', (a.json['approval'] as { id: string }).id)
        .executeTakeFirstOrThrow();
      expect(count.n).toBe(1n);

      const changed = await t.request('POST', '/v1/staff/approvals', {
        cookie: gm,
        key,
        body: { type: 'UPDATE_SETTING_MONEY', payload: { key: 'fees.commission_ppm', value: 9999 } },
      });
      expect(changed.status).toBe(422);
      expect(changed.json['code']).toBe('IDEMPOTENCY_KEY_REUSE');
    });

    it('also blocks maker == checker in the database, and decided requests are immutable', async () => {
      const gm = await sessionFor(staff['gm']!);
      const submitted = await submitSetting(gm, 4200);
      const id = (submitted.json['approval'] as { id: string }).id;
      await expect(
        sql`UPDATE approval_requests SET state = 'APPROVED', checker_id = maker_id, decided_at = now() WHERE id = ${id}`.execute(ctx!.db),
      ).rejects.toThrow(/approval_maker_not_checker/);
      expect((await approvals.get(id))!.state).toBe('PENDING');

      const fin = await sessionFor(staff['fin']!);
      await t.request('POST', `/v1/staff/approvals/${id}/reject`, { cookie: fin, body: { reason: 'x' } });
      await expect(
        sql`UPDATE approval_requests SET state = 'APPROVED' WHERE id = ${id}`.execute(ctx!.db),
      ).rejects.toThrow(/already REJECTED/);
      await expect(sql`DELETE FROM approval_requests WHERE id = ${id}`.execute(ctx!.db)).rejects.toThrow(/cannot be deleted/);
      // command and maker cannot be rewritten while PENDING either
      const pending = await submitSetting(gm, 4300);
      const pid = (pending.json['approval'] as { id: string }).id;
      await expect(
        sql`UPDATE approval_requests SET payload_json = '{"key":"x","value":1}' WHERE id = ${pid}`.execute(ctx!.db),
      ).rejects.toThrow(/immutable/);
    });

    it('executes REVERSE_JOURNAL (ledger correction) only after a different checker approves', async () => {
      const customerId = (
        await ctx!.db.insertInto('customers').values({ mobile_e164: '+989351110000' }).returning('id').executeTakeFirstOrThrow()
      ).id;
      const avail = await ledger.getCustomerAccountId(customerId, 'available', 'IRR');
      const bank = await ledger.getCompanyAccountId('customer_funds_bank', 'IRR');
      const original = await ledger.postJournal({
        idempotencyKey: uuidv7(),
        type: 'DEPOSIT', // the customer-funds guard (P5-1) allows only real deposit-shaped types
        actor: { type: 'system' },
        lines: [
          { accountId: bank, unit: 'IRR', side: 'debit', amount: 777n },
          { accountId: avail, unit: 'IRR', side: 'credit', amount: 777n },
        ],
      });
      expect(await ledger.getBalance(avail)).toBe(777n);

      const gm = await sessionFor(staff['gm']!);
      const fin = await sessionFor(staff['fin']!);
      const submitted = await t.request('POST', '/v1/staff/approvals', {
        cookie: gm,
        body: { type: 'REVERSE_JOURNAL', payload: { journalId: original.journalId } },
      });
      expect(submitted.status).toBe(201);
      const id = (submitted.json['approval'] as { id: string }).id;
      expect(await ledger.getBalance(avail)).toBe(777n); // nothing happens before approval

      expect((await t.request('POST', `/v1/staff/approvals/${id}/approve`, { cookie: gm, body: {} })).status).toBe(403);
      expect(await ledger.getBalance(avail)).toBe(777n);

      const ok = await t.request('POST', `/v1/staff/approvals/${id}/approve`, { cookie: fin, body: {} });
      expect(ok.status).toBe(200);
      expect(await ledger.getBalance(avail)).toBe(0n);
      expect(await ledger.verifyBalances()).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  describe('settings and audit', () => {
    it('selects the version with the latest effective_from <= now()', async () => {
      const future = new Date(Date.now() + 3_600_000);
      const gmId = staff['gm']!.id;
      const before = await settings.getInt('trading.quote_validity_seconds');
      await ctx!.db.transaction().execute(async (trx) => {
        await settings.applyApproved(trx, {
          key: 'trading.quote_validity_seconds',
          value: 45,
          effectiveFrom: future,
          approvalRequestId: uuidv7(),
          createdBy: gmId,
        });
      });
      expect(await settings.getInt('trading.quote_validity_seconds')).toBe(before);
      const past = new Date(Date.now() - 1000);
      await ctx!.db.transaction().execute(async (trx) => {
        await settings.applyApproved(trx, {
          key: 'trading.quote_validity_seconds',
          value: 20,
          effectiveFrom: past,
          approvalRequestId: uuidv7(),
          createdBy: gmId,
        });
      });
      expect(await settings.getInt('trading.quote_validity_seconds')).toBe(20);
    });

    it('does not let money/price settings change without an approval, but allows non-money knobs', async () => {
      const gmId = staff['gm']!.id;
      await expect(
        ctx!.db.transaction().execute((trx) => settings.setNonMoney({ key: 'fees.commission_ppm', value: 1, actorStaffId: gmId }, trx)),
      ).rejects.toThrow(/approved request/);
      const changed = await ctx!.db
        .transaction()
        .execute((trx) => settings.setNonMoney({ key: 'security.staff_idle_logout_minutes', value: 30, actorStaffId: gmId }, trx));
      expect(changed.value).toBe(30);
      await expect(
        ctx!.db.transaction().execute((trx) => settings.setNonMoney({ key: 'security.staff_idle_logout_minutes', value: 'x' as never, actorStaffId: gmId }, trx)),
      ).rejects.toThrow(/expects a integer/);
    });

    it('exposes seeded business parameters from brief §17', async () => {
      expect(await settings.getInt('trading.desk_review_window_seconds')).toBe(120);
      expect(await settings.getInt('trading.price_tolerance_ppm')).toBe(5500);
      expect(await settings.getBigInt('payments.single_approver_cap_toman')).toBe(300_000_000n);
      expect(await settings.getInt('security.staff_lockout_failed_attempts')).toBe(5);
      const bars = await settings.getJson('delivery.bar_sizes_mg');
      expect(bars).toEqual([1000, 2500, 5000, 10000, 20000]);
      const instruments = await ctx!.db.selectFrom('instruments').selectAll().orderBy('code').execute();
      expect(instruments.map((i) => [i.code, i.unit, i.price_step_toman, i.min_order])).toEqual([
        ['EMAMI_COIN', 'EMAMI_PC', 100_000n, 1n],
        ['GOLD_750', 'XAU750_MG', 1_000n, 100n],
      ]);
    });

    it('serves effective settings and audit pages to staff over HTTP', async () => {
      const cookie = await sessionFor(staff['gm']!);
      const s = await t.request('GET', '/v1/staff/settings', { cookie });
      expect(s.status).toBe(200);
      expect((s.json['settings'] as unknown[]).length).toBeGreaterThan(10);
      const a = await t.request('GET', '/v1/staff/audit?limit=5', { cookie });
      expect(a.status).toBe(200);
      expect((a.json['events'] as unknown[]).length).toBe(5);
    });

    it('AdminSettings: applies non-money settings at once and sends money settings to a second approval', async () => {
      const gm = await sessionFor(staff['gm']!);
      const fin = await sessionFor(staff['fin']!);
      const desk = await sessionFor(staff['desk']!);
      const view = await t.request('GET', '/v1/staff/settings/admin', { cookie: gm });
      expect(view.status).toBe(200);
      const v = view.json['settings'] as {
        values: Record<string, unknown>;
        minOrder: Record<string, string>;
        tiers: Record<string, unknown>;
        pending: unknown[];
      };
      expect(v.values['reviewWindowSeconds']).toBe(120);
      expect(v.values['priceTolerancePpm']).toBe('5500');
      expect(v.minOrder).toEqual({ GOLD_750: '100', EMAMI_COIN: '1' });
      expect(Object.keys(v.tiers).sort()).toEqual(['L1', 'L2', 'L3']);
      expect(v.pending).toEqual([]);

      // without settings_staff
      const denied = await t.request('POST', '/v1/staff/settings/admin', { cookie: desk, body: { reviewWindowSeconds: 90 } });
      expect(denied.status).toBe(403);

      const saved = await t.request('POST', '/v1/staff/settings/admin', { cookie: gm, body: { reviewWindowSeconds: 90, priceTolerancePpm: '6000' } });
      expect(saved.status).toBe(202);
      expect(saved.json['applied']).toEqual(['reviewWindowSeconds']);
      const queued = saved.json['approvals'] as Array<{ id: string; field: string }>;
      expect(queued.map((a) => a.field)).toEqual(['priceTolerancePpm']);
      expect(await settings.getInt('trading.desk_review_window_seconds')).toBe(90);
      expect(await settings.getInt('trading.price_tolerance_ppm')).toBe(5500);

      // the same key cannot be queued twice; an unchanged save is refused
      const twice = await t.request('POST', '/v1/staff/settings/admin', { cookie: gm, body: { priceTolerancePpm: '6500' } });
      expect(twice.status).toBe(409);
      const same = await t.request('POST', '/v1/staff/settings/admin', { cookie: gm, body: { reviewWindowSeconds: 90 } });
      expect(same.status).toBe(422);
      const bad = await t.request('POST', '/v1/staff/settings/admin', { cookie: gm, body: { priceTolerancePpm: '0.5' } });
      expect(bad.status).toBe(400);

      const after = await t.request('GET', '/v1/staff/settings/admin', { cookie: gm });
      expect((after.json['settings'] as { pending: Array<{ field: string }> }).pending.map((p) => p.field)).toEqual(['priceTolerancePpm']);

      // leave the seeded values for the rest of the suite
      const rejected = await t.request('POST', `/v1/staff/approvals/${queued[0]!.id}/reject`, { cookie: fin, body: { reason: 'test' } });
      expect(rejected.status).toBe(200);
      const restored = await t.request('POST', '/v1/staff/settings/admin', { cookie: gm, body: { reviewWindowSeconds: 120 } });
      expect(restored.status).toBe(200);
      expect(await settings.getInt('trading.desk_review_window_seconds')).toBe(120);

      // Phase 6b: delivery fees go through a second approval; gallery and lead time apply at once
      const dv = (await t.request('GET', '/v1/staff/settings/admin', { cookie: gm })).json['settings'] as {
        values: { deliveryFees: { bars: Record<string, string | null>; coin: string | null }; deliveryLeadHours: number };
        deliverySizesMg: string[];
      };
      expect(dv.deliverySizesMg).toEqual(['1000', '2500', '5000', '10000', '20000']);
      expect(dv.values.deliveryFees).toEqual({ bars: { '1000': null, '2500': null, '5000': null, '10000': null, '20000': null }, coin: null });
      expect(dv.values.deliveryLeadHours).toBe(24);
      const wrongSizes = await t.request('POST', '/v1/staff/settings/admin', { cookie: gm, body: { deliveryFees: { bars: { '1000': '450000' }, coin: '300000' } } });
      expect(wrongSizes.status).toBe(422);
      const fees = { bars: { '1000': '450000', '2500': '650000', '5000': '900000', '10000': '1400000', '20000': '2200000' }, coin: '300000' };
      const feeSave = await t.request('POST', '/v1/staff/settings/admin', {
        cookie: gm,
        body: { deliveryFees: fees, deliveryLeadHours: 12, deliveryGallery: { name: 'گالری شرقی گلد، اصفهان', address: 'خیابان چهارباغ', hours: null } },
      });
      expect(feeSave.status).toBe(202);
      expect(feeSave.json['applied']).toEqual(['deliveryGallery', 'deliveryLeadHours']);
      const feeApproval = (feeSave.json['approvals'] as Array<{ id: string; field: string }>)[0]!;
      expect(feeApproval.field).toBe('deliveryFees');
      expect(await settings.getInt('delivery.min_lead_hours')).toBe(12);
      expect(await settings.getJson('delivery.gallery')).toEqual({ name: 'گالری شرقی گلد، اصفهان', address: 'خیابان چهارباغ', hours: null });
      // rejected so the seeded (unset) fees stay for the rest of the suite
      expect((await t.request('POST', `/v1/staff/approvals/${feeApproval.id}/reject`, { cookie: fin, body: { reason: 'test' } })).status).toBe(200);
      const restoreDelivery = await t.request('POST', '/v1/staff/settings/admin', {
        cookie: gm,
        body: { deliveryLeadHours: 24, deliveryGallery: { name: 'گالری شرقی گلد، اصفهان', address: null, hours: null } },
      });
      expect(restoreDelivery.status).toBe(200);
    });

    it('filters and exports the audit trail, and records the export', async () => {
      const gm = await sessionFor(staff['gm']!);
      const logins = await t.request('GET', '/v1/staff/audit?section=login&limit=200', { cookie: gm });
      expect(logins.status).toBe(200);
      const events = logins.json['events'] as Array<{ action: string; section: string }>;
      expect(events.length).toBeGreaterThan(0);
      expect(events.every((e) => e.section === 'login')).toBe(true);
      expect(typeof logins.json['total']).toBe('number');
      const csv = await t.request('GET', '/v1/staff/audit/export.csv?section=login', { cookie: gm });
      expect(csv.status).toBe(200);
      expect(String(csv.headers['content-type'])).toContain('text/csv');
      expect(await audit.list({ action: 'audit.exported', actorId: staff['gm']!.id })).not.toHaveLength(0);
    });

    it('AdminStaff: adds a member through a second approval, hands the sign-in over once, forces a new password', async () => {
      const gm = await sessionFor(staff['gm']!);
      const fin = await sessionFor(staff['fin']!);
      const desk = await sessionFor(staff['desk']!);

      const view = await t.request('GET', '/v1/staff/staff', { cookie: gm });
      expect(view.status).toBe(200);
      const v = view.json['staff'] as { viewerId: string; members: Array<{ username: string }>; roles: unknown[]; permissions: string[]; security: Record<string, unknown> };
      expect(v.viewerId).toBe(staff['gm']!.id);
      expect(v.members.map((m) => m.username)).toContain('gm.one');
      expect(v.roles).toHaveLength(6);
      expect(v.permissions[0]).toBe('view_dashboard_reports');
      expect(v.security['totpRequired']).toBe(true);
      expect((await t.request('GET', '/v1/staff/staff', { cookie: desk })).status).toBe(403);

      // the request: no password anywhere, the username normalised
      const asked = await t.request('POST', '/v1/staff/staff', { cookie: gm, body: { username: 'New.Member', displayName: 'New Member', roleCode: 'DESK' } });
      expect(asked.status).toBe(202);
      const approvalId = (asked.json['approval'] as { id: string }).id;
      const stored = await approvals.get(approvalId);
      expect(stored!.payload).toEqual({ username: 'new.member', displayName: 'New Member', roleCode: 'DESK' });
      expect((await t.request('POST', '/v1/staff/staff', { cookie: gm, body: { username: 'new.member', displayName: 'Again', roleCode: 'DESK' } })).status).toBe(409);
      expect((await t.request('POST', '/v1/staff/staff', { cookie: gm, body: { username: 'x', displayName: 'Bad', roleCode: 'DESK' } })).status).toBe(400);
      // a password in the payload is refused outright
      expect(
        (await t.request('POST', '/v1/staff/approvals', { cookie: gm, body: { type: 'CREATE_STAFF', payload: { username: 'p.w', displayName: 'P W', roleCode: 'DESK', password: 'secret-secret' } } })).status,
      ).toBe(400);

      expect((await t.request('POST', `/v1/staff/approvals/${approvalId}/approve`, { cookie: gm })).status).toBe(403);
      expect((await t.request('POST', `/v1/staff/approvals/${approvalId}/approve`, { cookie: fin })).status).toBe(200);

      // only the approver sees the handoff, and reads it once
      expect(((await t.request('GET', '/v1/staff/staff/handoffs', { cookie: gm })).json['handoffs'] as unknown[]).length).toBe(0);
      const finHandoffs = (await t.request('GET', '/v1/staff/staff/handoffs', { cookie: fin })).json['handoffs'] as Array<{ id: string; kind: string; username: string }>;
      expect(finHandoffs).toHaveLength(1);
      expect(finHandoffs[0]!.kind).toBe('NEW_STAFF');
      const handoffId = finHandoffs[0]!.id;
      expect((await t.request('POST', `/v1/staff/staff/handoffs/${handoffId}/reveal`, { cookie: gm })).status).toBe(404);
      const key = uuidv7();
      const revealed = await t.request('POST', `/v1/staff/staff/handoffs/${handoffId}/reveal`, { cookie: fin, key });
      expect(revealed.status).toBe(200);
      const details = revealed.json['details'] as { username: string; password: string; totpSecret: string; otpauthUri: string };
      expect(details.username).toBe('new.member');
      expect(details.password).toMatch(/^[A-Za-z2-9]{16}$/);
      expect(details.otpauthUri).toContain('otpauth://totp/');
      const replay = await t.request('POST', `/v1/staff/staff/handoffs/${handoffId}/reveal`, { cookie: fin, key });
      expect(replay.status).toBe(200);
      expect(replay.json).toEqual({ revealed: true });
      expect((await t.request('POST', `/v1/staff/staff/handoffs/${handoffId}/reveal`, { cookie: fin })).status).toBe(409);

      // the temporary password and the secret are stored nowhere in plaintext
      for (const secret of [details.password, details.totpSecret]) {
        const found = await sql<{ n: string }>`
          SELECT (SELECT count(*) FROM idempotency_keys WHERE response_body::text LIKE ${'%' + secret + '%'})
               + (SELECT count(*) FROM approval_requests WHERE payload_json::text LIKE ${'%' + secret + '%'})
               + (SELECT count(*) FROM audit_events WHERE coalesce(after_json::text, '') LIKE ${'%' + secret + '%'}) AS n`.execute(ctx!.db);
        expect(Number(found.rows[0]!.n)).toBe(0);
      }

      // first sign-in: only the password change is open
      const member: Staff = { id: '', username: 'new.member', secret: details.totpSecret };
      const first = await login(member, { password: details.password });
      expect(first.status).toBe(200);
      expect((first.json['staff'] as { mustChangePassword: boolean }).mustChangePassword).toBe(true);
      member.id = (first.json['staff'] as { id: string }).id;
      const temp = first.cookie!;
      const blocked = await t.request('GET', '/v1/staff/dashboard/shell', { cookie: temp });
      expect(blocked.status).toBe(403);
      expect(blocked.json['code']).toBe('PASSWORD_CHANGE_REQUIRED');
      expect((await t.request('GET', '/v1/staff/auth/me', { cookie: temp })).status).toBe(200);
      expect((await t.request('POST', '/v1/staff/auth/password', { cookie: temp, body: { currentPassword: 'wrong-password', newPassword: 'a brand new password' } })).status).toBe(401);
      expect((await t.request('POST', '/v1/staff/auth/password', { cookie: temp, body: { currentPassword: details.password, newPassword: 'short' } })).status).toBe(400);
      expect((await t.request('POST', '/v1/staff/auth/password', { cookie: temp, body: { currentPassword: details.password, newPassword: 'a brand new password' } })).status).toBe(200);
      expect((await t.request('GET', '/v1/staff/dashboard/shell', { cookie: temp })).status).toBe(200);
      expect((await login(member, { password: details.password })).status).toBe(401);
      const signedIn = await login(member, { password: 'a brand new password' });
      expect(signedIn.status).toBe(200);
      expect((signedIn.json['staff'] as { mustChangePassword: boolean }).mustChangePassword).toBe(false);

      // role change: second approval, one at a time, not on your own account
      expect((await t.request('POST', `/v1/staff/staff/${staff['gm']!.id}/role`, { cookie: gm, body: { roleCode: 'DESK' } })).status).toBe(403);
      expect((await t.request('POST', `/v1/staff/staff/${member.id}/role`, { cookie: gm, body: { roleCode: 'DESK' } })).status).toBe(422);
      const role = await t.request('POST', `/v1/staff/staff/${member.id}/role`, { cookie: gm, body: { roleCode: 'SUPPORT' } });
      expect(role.status).toBe(202);
      expect((await t.request('POST', `/v1/staff/staff/${member.id}/role`, { cookie: gm, body: { roleCode: 'FINANCE' } })).status).toBe(409);
      const pendingView = (await t.request('GET', '/v1/staff/staff', { cookie: gm })).json['staff'] as { members: Array<{ id: string; pending: Array<{ type: string }> }> };
      expect(pendingView.members.find((m) => m.id === member.id)!.pending.map((p) => p.type)).toEqual(['CHANGE_STAFF_ROLE']);
      expect((await t.request('POST', `/v1/staff/approvals/${(role.json['approval'] as { id: string }).id}/approve`, { cookie: fin })).status).toBe(200);
      const me = await t.request('GET', '/v1/staff/auth/me', { cookie: signedIn.cookie });
      expect((me.json['staff'] as { role: string }).role).toBe('SUPPORT');

      // 2FA reset with a new temporary password: the old sessions end
      const reset = await t.request('POST', `/v1/staff/staff/${member.id}/reset-2fa`, { cookie: gm, body: { newPassword: true } });
      expect(reset.status).toBe(202);
      expect((await t.request('POST', `/v1/staff/approvals/${(reset.json['approval'] as { id: string }).id}/approve`, { cookie: fin })).status).toBe(200);
      expect((await t.request('GET', '/v1/staff/auth/me', { cookie: signedIn.cookie })).status).toBe(401);
      const resetHandoff = ((await t.request('GET', '/v1/staff/staff/handoffs', { cookie: fin })).json['handoffs'] as Array<{ id: string; kind: string }>)[0]!;
      expect(resetHandoff.kind).toBe('RESET_2FA');
      const again = (await t.request('POST', `/v1/staff/staff/handoffs/${resetHandoff.id}/reveal`, { cookie: fin })).json['details'] as { password: string; totpSecret: string };
      expect(again.totpSecret).not.toBe(details.totpSecret);
      const afterReset = await login({ ...member, secret: again.totpSecret }, { password: again.password });
      expect(afterReset.status).toBe(200);
      expect((afterReset.json['staff'] as { mustChangePassword: boolean }).mustChangePassword).toBe(true);

      // disabling is direct and ends sign-in at once; never on your own account
      expect((await t.request('POST', `/v1/staff/staff/${staff['gm']!.id}/disable`, { cookie: gm })).status).toBe(403);
      expect((await t.request('POST', `/v1/staff/staff/${member.id}/disable`, { cookie: gm })).status).toBe(200);
      expect((await t.request('GET', '/v1/staff/auth/me', { cookie: afterReset.cookie })).status).toBe(401);
      expect((await t.request('POST', `/v1/staff/staff/${member.id}/disable`, { cookie: gm })).status).toBe(409);
      expect((await t.request('POST', `/v1/staff/staff/${member.id}/enable`, { cookie: gm })).status).toBe(200);

      // sign-in security: applied at once, audited, unchanged saves refused
      expect((await t.request('POST', '/v1/staff/staff/security', { cookie: gm, body: { idleLogoutMinutes: 45 } })).status).toBe(200);
      expect(await settings.getInt('security.staff_idle_logout_minutes')).toBe(45);
      expect((await t.request('POST', '/v1/staff/staff/security', { cookie: gm, body: { idleLogoutMinutes: 45 } })).status).toBe(422);
      expect((await t.request('POST', '/v1/staff/staff/security', { cookie: gm, body: { idleLogoutMinutes: 2 } })).status).toBe(400);
      expect((await t.request('POST', '/v1/staff/staff/security', { cookie: gm, body: { idleLogoutMinutes: 30 } })).status).toBe(200);

      for (const action of ['staff.created', 'staff.handoff_read', 'staff.password_changed', 'staff.role_changed', 'staff.2fa_reset', 'staff.disabled', 'staff.enabled']) {
        expect(await audit.list({ action }), action).not.toHaveLength(0);
      }
    });

    it('hash-chains audit events and detects tampering; the table is append-only', async () => {
      const verified = await audit.verifyChain();
      expect(verified).toEqual({ ok: true });

      // concurrent writers still produce one linear chain
      await Promise.all(
        Array.from({ length: 12 }, (_, i) =>
          audit.append({ actorType: 'system', action: 'test.concurrent', entityType: 'test', entityId: String(i), after: { i } }),
        ),
      );
      expect(await audit.verifyChain()).toEqual({ ok: true });

      await expect(sql`UPDATE audit_events SET action = 'x'`.execute(ctx!.db)).rejects.toThrow(/append-only/);
      await expect(sql`DELETE FROM audit_events`.execute(ctx!.db)).rejects.toThrow(/append-only/);
      await expect(sql`TRUNCATE audit_events`.execute(ctx!.db)).rejects.toThrow(/append-only/);

      // a superuser who disables the trigger and edits a row is caught by the chain
      const target = (await audit.list({ limit: 5 }))[2]!;
      await sql`ALTER TABLE audit_events DISABLE TRIGGER audit_events_no_update`.execute(ctx!.db);
      try {
        await sql`UPDATE audit_events SET action = 'tampered' WHERE id = ${target.id}`.execute(ctx!.db);
        expect(await audit.verifyChain()).toEqual({ ok: false, brokenSeq: target.seq });
        await sql`UPDATE audit_events SET action = ${target.action} WHERE id = ${target.id}`.execute(ctx!.db);
      } finally {
        await sql`ALTER TABLE audit_events ENABLE TRIGGER audit_events_no_update`.execute(ctx!.db);
      }
      expect(await audit.verifyChain()).toEqual({ ok: true });
    });

    it('settings rows are append-only', async () => {
      await expect(sql`UPDATE settings SET value_json = '1'`.execute(ctx!.db)).rejects.toThrow(/append-only/);
      await expect(sql`DELETE FROM settings`.execute(ctx!.db)).rejects.toThrow(/append-only/);
    });
  });
});
