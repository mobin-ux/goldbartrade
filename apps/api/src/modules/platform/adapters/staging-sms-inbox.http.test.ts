/**
 * The staging test SMS inbox end to end: a customer's login code reaches the inbox instead of a
 * phone, only the General Manager can read it, each read is audited without the code, and the
 * route does not exist when the inbox is off.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[staging-sms-inbox.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

describe.skipIf(ctx === null)('staging test SMS inbox', () => {
  let on: TestApp;
  let off: TestApp;
  let gm: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let gmOff: { cookie: string; id: string };

  beforeAll(async () => {
    process.env['DEPLOY_ENV'] = 'staging';
    process.env['SMS_ADAPTER'] = 'staging-inbox';
    try {
      on = await createTestApp(ctx!.url);
    } finally {
      delete process.env['DEPLOY_ENV'];
      delete process.env['SMS_ADAPTER'];
    }
    off = await createTestApp(ctx!.url);
    await ctx!.db.insertInto('staff_ip_allowlist').values({ cidr: '127.0.0.1/32', label: 'test loopback' }).execute();
    const fOn = new TradingFixture(on, ctx!.db);
    gm = await fOn.staff('inbox.gm', 'GENERAL_MANAGER');
    desk = await fOn.staff('inbox.desk', 'DESK');
    gmOff = await new TradingFixture(off, ctx!.db).staff('inbox.gm2', 'GENERAL_MANAGER');
  }, 120_000);

  afterAll(async () => {
    await on?.close();
    await off?.close();
    await ctx?.close();
  });

  it('shows the General Manager the code a customer was "sent", newest first, by number as typed', async () => {
    expect((await on.request('POST', '/v1/auth/otp/request', { body: { mobile: '+989119131298' } })).status).toBe(200);
    const res = await on.request('GET', '/v1/staff/staging/sms-inbox?mobile=09119131298', { cookie: gm.cookie });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    const messages = res.json['messages'] as Array<{ mobile: string; code: string }>;
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ mobile: '+989119131298' });
    expect(messages[0]!.code).toMatch(/^\d{4,8}$/);

    // the code really logs the customer in
    const verify = await on.request('POST', '/v1/auth/otp/verify', { body: { mobile: '+989119131298', code: messages[0]!.code } });
    expect(verify.status, JSON.stringify(verify.json)).toBe(200);

    const audit = await ctx!.db.selectFrom('audit_events').select(['action', 'after_json']).where('action', '=', 'staging.sms_inbox.viewed').execute();
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit[0]!.after_json)).not.toContain(messages[0]!.code);
  });

  it('is for the General Manager only, and rejects a malformed number', async () => {
    expect((await on.request('GET', '/v1/staff/staging/sms-inbox', { cookie: desk.cookie })).status).toBe(403);
    expect((await on.request('GET', '/v1/staff/staging/sms-inbox')).status).toBe(401);
    expect((await on.request('GET', '/v1/staff/staging/sms-inbox?mobile=12', { cookie: gm.cookie })).status).toBe(422);
  });

  it('does not exist when the inbox is off', async () => {
    const res = await off.request('GET', '/v1/staff/staging/sms-inbox', { cookie: gmOff.cookie });
    expect(res.status).toBe(404);
  });
});
