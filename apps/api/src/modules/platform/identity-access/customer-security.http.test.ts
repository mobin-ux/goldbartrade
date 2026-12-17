import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { NotificationService } from '../../customer-access/notifications/notification.service.js';
import { FakeSmsAdapter } from '../adapters/fakes.js';
import { SMS_PORT } from '../adapters/ports.js';
import { OutboxDispatcher } from '../outbox/outbox-dispatcher.service.js';

/**
 * Phase 6 slice c: the app passcode (P6-4, P6-20…P6-22), signed-in devices and customer settings
 * (Security, Passcode, Settings). Runs on real PostgreSQL (skips cleanly without one).
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[customer-security.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

interface Device {
  id: string;
  browser: string;
  system: string;
  current: boolean;
}
interface Security {
  passcode: { enabled: boolean; changedAt: string | null };
  relockMinutes: number;
  maxAttempts: number;
  devices: Device[];
}

describe.skipIf(ctx === null)('Phase 6 slice c: passcode, devices and settings on real PostgreSQL', () => {
  let t: TestApp;
  let sms: FakeSmsAdapter;
  const MOBILE = '+989127119701';
  const OTHER = '+989127119702';
  const PHONE = { 'user-agent': ANDROID_CHROME, 'x-device-id': 'device-android-0001' };
  const IPHONE = { 'user-agent': IPHONE_SAFARI, 'x-device-id': 'device-iphone-0002' };
  let phone: string;
  let customerId: string;

  async function signIn(mobile: string, headers: Record<string, string>): Promise<{ cookie: string; id: string }> {
    // Earlier codes in this suite would hit the resend wait and the hourly caps.
    await sql`UPDATE customer_otp_challenges SET created_at = created_at - interval '2 hours'`.execute(ctx!.db);
    expect((await t.request('POST', '/v1/auth/otp/request', { body: { mobile }, headers })).status).toBe(200);
    const code = [...sms.sent].reverse().find((m) => m.mobileE164 === mobile)!.code;
    const verify = await t.request('POST', '/v1/auth/otp/verify', { body: { mobile, code, deviceId: headers['x-device-id'] }, headers });
    expect(verify.status).toBe(200);
    return { cookie: verify.cookie!, id: (verify.json['customer'] as { id: string }).id };
  }

  const get = (cookie: string, headers = PHONE) => t.request('GET', '/v1/security', { cookie, headers });

  /** The SMS step-up code for the passcode: the challenge id and the code that was "sent". */
  async function stepUp(cookie: string, headers = PHONE): Promise<{ challengeId: string; code: string }> {
    await sql`UPDATE customer_step_up_challenges SET created_at = created_at - interval '2 hours'`.execute(ctx!.db);
    const res = await t.request('POST', '/v1/security/passcode/otp', { cookie, headers });
    expect(res.status).toBe(200);
    return { challengeId: res.json['challengeId'] as string, code: [...sms.sent].reverse().find((m) => m.mobileE164 === MOBILE)!.code };
  }

  /** Pretend this device has been idle for `minutes`. */
  const idle = (cookie: string, minutes: number) =>
    sql`UPDATE sessions SET last_seen_at = now() - ${minutes} * interval '1 minute'
        WHERE id = (SELECT id FROM sessions WHERE actor_id = ${customerId} AND revoked_at IS NULL AND device_binding = 'device-android-0001' ORDER BY created_at DESC LIMIT 1)`.execute(ctx!.db);

  const actions = async (action: string) =>
    (await ctx!.db.selectFrom('audit_events').select('id').where('actor_id', '=', customerId).where('action', '=', action).execute()).length;

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    sms = t.app.get<FakeSmsAdapter>(SMS_PORT);
    const first = await signIn(MOBILE, PHONE);
    phone = first.cookie;
    customerId = first.id;
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('shows the passcode off and this device named from its browser', async () => {
    const res = await get(phone);
    expect(res.status).toBe(200);
    const view = res.json as unknown as Security;
    expect(view.passcode).toEqual({ enabled: false, changedAt: null });
    expect(view.relockMinutes).toBe(5);
    expect(view.maxAttempts).toBe(5);
    expect(view.devices).toHaveLength(1);
    expect(view.devices[0]).toMatchObject({ browser: 'CHROME', system: 'ANDROID', current: true });
  });

  it('sets the passcode only with the SMS step-up, and never stores it readable', async () => {
    expect((await t.request('POST', '/v1/security/passcode', { cookie: phone, headers: PHONE, body: { passcode: '12345' } })).status).toBe(400);
    const { challengeId, code } = await stepUp(phone);
    const wrongCode = code === '000000' ? '111111' : '000000';
    const refused = await t.request('POST', '/v1/security/passcode', { cookie: phone, headers: PHONE, body: { challengeId, code: wrongCode, passcode: '4826' } });
    expect(refused.status).toBe(401);
    expect(refused.json['code']).toBe('OTP_INVALID');

    const key = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a01';
    const set = await t.request('POST', '/v1/security/passcode', { cookie: phone, headers: PHONE, key, body: { challengeId, code, passcode: '4826' } });
    expect(set.status).toBe(200);
    expect((set.json['passcode'] as { enabled: boolean }).enabled).toBe(true);
    // A replay with the same key answers the same, without a second change.
    const replay = await t.request('POST', '/v1/security/passcode', { cookie: phone, headers: PHONE, key, body: { challengeId, code, passcode: '4826' } });
    expect(replay.status).toBe(200);
    expect(await actions('customer.passcode_enabled')).toBe(1);

    const row = await ctx!.db.selectFrom('customer_passcodes').select('passcode_hash').where('customer_id', '=', customerId).executeTakeFirstOrThrow();
    expect(row.passcode_hash.startsWith('$argon2id$')).toBe(true);
    expect(row.passcode_hash).not.toContain('4826');
    // The used code cannot be reused.
    expect((await t.request('POST', '/v1/security/passcode', { cookie: phone, headers: PHONE, body: { challengeId, code, passcode: '1111' } })).status).toBe(401);
    expect(((await get(phone)).json as unknown as Security).passcode.enabled).toBe(true);
  });

  it('locks an idle session: only unlock and sign-out answer until the passcode is entered', async () => {
    await idle(phone, 4);
    expect((await get(phone)).status).toBe(200);
    await idle(phone, 6);
    const locked = await get(phone);
    expect(locked.status).toBe(403);
    expect(locked.json['code']).toBe('PASSCODE_REQUIRED');
    // Still locked on the next request, even though it is no longer idle.
    expect((await t.request('GET', '/v1/wallet', { cookie: phone, headers: PHONE })).status).toBe(403);

    const wrong = await t.request('POST', '/v1/security/unlock', { cookie: phone, headers: PHONE, body: { passcode: '0000' } });
    expect(wrong.status).toBe(422);
    expect(wrong.json['code']).toBe('PASSCODE_WRONG');
    expect(wrong.json['details']).toEqual({ attemptsLeft: 4 });
    expect((await get(phone)).status).toBe(403);

    const right = await t.request('POST', '/v1/security/unlock', { cookie: phone, headers: PHONE, body: { passcode: '4826' } });
    expect(right.status).toBe(200);
    expect((await get(phone)).status).toBe(200);
    // The counter starts over after a right passcode.
    const s = await ctx!.db.selectFrom('sessions').select(['locked_at', 'unlock_failures']).where('actor_id', '=', customerId).where('device_binding', '=', 'device-android-0001').where('revoked_at', 'is', null).executeTakeFirstOrThrow();
    expect(s).toEqual({ locked_at: null, unlock_failures: 0 });
    expect(await actions('customer.passcode_failed')).toBe(1);
    expect(await actions('customer.passcode_unlocked')).toBe(1);
  });

  it('a new device is announced, listed, and can be signed out from the first one', async () => {
    const iphone = await signIn(MOBILE, IPHONE);
    await t.app.get(OutboxDispatcher).dispatchOnce(1000);
    const notes = await ctx!.db.selectFrom('customer_notifications').select(['kind', 'data_json']).where('customer_id', '=', customerId).execute();
    const announced = notes.filter((n) => n.kind === 'NEW_DEVICE_LOGIN');
    expect(announced).toHaveLength(1);
    expect(announced[0]!.data_json).toEqual({ browser: 'SAFARI', system: 'IOS' });

    const view = (await get(phone)).json as unknown as Security;
    expect(view.devices.map((d) => [d.browser, d.system, d.current])).toEqual([
      ['CHROME', 'ANDROID', true],
      ['SAFARI', 'IOS', false],
    ]);
    const current = view.devices[0]!.id;
    const other = view.devices[1]!.id;
    expect((await t.request('POST', `/v1/security/devices/${current}/sign-out`, { cookie: phone, headers: PHONE })).status).toBe(422);

    // Another customer cannot name this customer's sessions.
    const stranger = await signIn(OTHER, PHONE);
    expect((await t.request('POST', `/v1/security/devices/${other}/sign-out`, { cookie: stranger.cookie, headers: PHONE })).status).toBe(404);
    expect((await get(iphone.cookie, IPHONE)).status).toBe(200);

    expect((await t.request('POST', `/v1/security/devices/${other}/sign-out`, { cookie: phone, headers: PHONE })).status).toBe(200);
    expect((await get(iphone.cookie, IPHONE)).status).toBe(401);

    // Signing in again from the same iPhone is not "new" any more.
    const again = await signIn(MOBILE, IPHONE);
    await t.app.get(OutboxDispatcher).dispatchOnce(1000);
    expect(
      (await ctx!.db.selectFrom('customer_notifications').select('id').where('customer_id', '=', customerId).where('kind', '=', 'NEW_DEVICE_LOGIN').execute()).length,
    ).toBe(1);
    const others = await t.request('POST', '/v1/security/devices/sign-out-others', { cookie: phone, headers: PHONE });
    expect(others.status).toBe(200);
    expect(others.json['revoked']).toBe(1);
    expect((await get(again.cookie, IPHONE)).status).toBe(401);
    expect(((await get(phone)).json as unknown as Security).devices).toHaveLength(1);
  });

  it('too many wrong passcodes sign the device out', async () => {
    await idle(phone, 10);
    let last = await t.request('POST', '/v1/security/unlock', { cookie: phone, headers: PHONE, body: { passcode: '9999' } });
    for (let i = 1; i < 5; i += 1) {
      expect(last.status).toBe(422);
      expect(last.json['details']).toEqual({ attemptsLeft: 5 - i });
      last = await t.request('POST', '/v1/security/unlock', { cookie: phone, headers: PHONE, body: { passcode: '9999' } });
    }
    expect(last.status).toBe(401);
    expect(last.setCookie).toMatch(/Max-Age=0/i);
    expect((await get(phone)).status).toBe(401);
    expect(await actions('customer.passcode_lockout')).toBe(1);
    phone = (await signIn(MOBILE, PHONE)).cookie;
    // A fresh SMS sign-in starts unlocked.
    expect((await get(phone)).status).toBe(200);
  });

  it('turns the passcode off with the SMS step-up; idle sessions then stay open', async () => {
    const { challengeId, code } = await stepUp(phone);
    const off = await t.request('POST', '/v1/security/passcode/off', { cookie: phone, headers: PHONE, body: { challengeId, code } });
    expect(off.status).toBe(200);
    expect(off.json['passcode']).toEqual({ enabled: false, changedAt: null });
    expect(await actions('customer.passcode_disabled')).toBe(1);
    await idle(phone, 30);
    expect((await get(phone)).status).toBe(200);
  });

  it('keeps settings per customer and silences the kinds turned off', async () => {
    const defaults = await t.request('GET', '/v1/preferences', { cookie: phone, headers: PHONE });
    expect(defaults.status).toBe(200);
    expect(defaults.json['preferences']).toEqual({ notifyTransactions: true, notifyPriceAlerts: true, notifyNews: true, hideBalances: false, buyUnit: 'TOMAN' });
    expect((await t.request('POST', '/v1/preferences', { cookie: phone, headers: PHONE, body: {} })).status).toBe(400);
    expect((await t.request('POST', '/v1/preferences', { cookie: phone, headers: PHONE, body: { theme: 'dark' } })).status).toBe(400);
    const changed = await t.request('POST', '/v1/preferences', { cookie: phone, headers: PHONE, body: { notifyTransactions: false, buyUnit: 'GRAM' } });
    expect(changed.status).toBe(200);
    expect(changed.json['preferences']).toEqual({ notifyTransactions: false, notifyPriceAlerts: true, notifyNews: true, hideBalances: false, buyUnit: 'GRAM' });
    expect((await t.request('POST', '/v1/preferences', { cookie: phone, headers: PHONE, body: { hideBalances: true } })).json['preferences']).toMatchObject({
      notifyTransactions: false,
      hideBalances: true,
      buyUnit: 'GRAM',
    });
    expect(await actions('customer.preferences_changed')).toBe(2);

    const notifications = t.app.get(NotificationService);
    const muted = await ctx!.db.transaction().execute((trx) => notifications.create(trx, { customerId, kind: 'DEPOSIT_APPROVED', data: {} }));
    expect(muted).toBeNull();
    const alert = await ctx!.db.transaction().execute((trx) => notifications.create(trx, { customerId, kind: 'PRICE_ALERT', data: {} }));
    expect(alert).not.toBeNull();
    const kyc = await ctx!.db.transaction().execute((trx) => notifications.create(trx, { customerId, kind: 'KYC_DECIDED', data: {} }));
    expect(kyc).not.toBeNull();
  });
});
