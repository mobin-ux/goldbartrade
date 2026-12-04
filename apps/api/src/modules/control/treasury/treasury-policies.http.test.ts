/**
 * Phase 5 slice 5c (P5-30) against real PostgreSQL: treasury policies are read from
 * `treasury.floors` and `hedging.policy`, and a change goes through UPDATE_SETTING_MONEY approvals,
 * one per changed key, never applied by the maker.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[treasury-policies.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

type Policies = {
  minCompanyGoldMg: string;
  freeLiquidityToman: string;
  profitToGoldPpm: string;
  targetMg: string;
  bandMg: string;
  taxRatePpm: string | null;
  pending: Array<{ approvalId: string; key: string; createdAt: string }>;
};

describe.skipIf(ctx === null)('treasury policies (P5-30)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let gm: { cookie: string; id: string };
  let fin: { cookie: string; id: string };
  let desk: { cookie: string; id: string };

  const post = (cookie: string, url: string, body: Record<string, unknown> = {}) => t.request('POST', url, { cookie, body });
  const policies = async (): Promise<Policies> => {
    const res = await t.request('GET', '/v1/staff/treasury/policies', { cookie: desk.cookie });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return res.json['policies'] as Policies;
  };
  const values = (p: Policies) => ({ minCompanyGoldMg: p.minCompanyGoldMg, freeLiquidityToman: p.freeLiquidityToman, profitToGoldPpm: p.profitToGoldPpm, targetMg: p.targetMg, bandMg: p.bandMg });
  const setting = async (key: string): Promise<Record<string, unknown>> =>
    (await ctx!.db.selectFrom('settings').select('value_json').where('key', '=', key).orderBy('effective_from', 'desc').executeTakeFirstOrThrow()).value_json as Record<string, unknown>;

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    gm = await f.staff('pol.gm', 'GENERAL_MANAGER');
    fin = await f.staff('pol.fin', 'FINANCE');
    desk = await f.staff('pol.desk', 'DESK');
  }, 180_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('reads the floors and the gold target and band; no tax rate yet', async () => {
    const p = await policies();
    const floors = await setting('treasury.floors');
    const hedge = await setting('hedging.policy');
    expect(p).toEqual({
      minCompanyGoldMg: String(floors['minCompanyGoldMg']),
      freeLiquidityToman: String(floors['freeLiquidityToman']),
      profitToGoldPpm: String(floors['profitToGoldPpm']),
      targetMg: String(hedge['targetMg']),
      bandMg: String(hedge['bandMg']),
      taxRatePpm: null,
      pending: [],
    });
  });

  it('submits one approval per changed key, refuses a second change while one waits, and applies on approval', async () => {
    const before = await policies();
    // only settings staff (the general manager) may ask
    expect((await post(fin.cookie, '/v1/staff/treasury/policies', values(before))).status).toBe(403);
    expect((await post(gm.cookie, '/v1/staff/treasury/policies', values(before))).status).toBe(422);
    expect((await post(gm.cookie, '/v1/staff/treasury/policies', { ...values(before), profitToGoldPpm: '1000001' })).status).toBe(400);

    const res = await post(gm.cookie, '/v1/staff/treasury/policies', { ...values(before), minCompanyGoldMg: '120000' });
    expect(res.status, JSON.stringify(res.json)).toBe(202);
    const approvals = res.json['approvals'] as Array<{ id: string; key: string }>;
    expect(approvals.map((a) => a.key)).toEqual(['treasury.floors']);
    // nothing changes before the second approval
    const waiting = await policies();
    expect(waiting.minCompanyGoldMg).toBe(before.minCompanyGoldMg);
    expect(waiting.pending.map((p) => p.key)).toEqual(['treasury.floors']);
    expect((await post(gm.cookie, '/v1/staff/treasury/policies', { ...values(before), minCompanyGoldMg: '130000' })).status).toBe(409);
    // the maker cannot approve their own change
    expect((await post(gm.cookie, `/v1/staff/approvals/${approvals[0]!.id}/approve`)).status).not.toBe(200);
    expect((await post(fin.cookie, `/v1/staff/approvals/${approvals[0]!.id}/approve`)).status).toBe(200);
    const after = await policies();
    expect(after).toMatchObject({ minCompanyGoldMg: '120000', freeLiquidityToman: before.freeLiquidityToman, pending: [] });
  });

  it('changes the target and band without touching the rest of the hedging policy', async () => {
    const before = await policies();
    const hedge = await setting('hedging.policy');
    const res = await post(gm.cookie, '/v1/staff/treasury/policies', { ...values(before), targetMg: '160000', bandMg: '25000' });
    expect(res.status, JSON.stringify(res.json)).toBe(202);
    const approvals = res.json['approvals'] as Array<{ id: string; key: string }>;
    expect(approvals.map((a) => a.key)).toEqual(['hedging.policy']);
    expect((await post(fin.cookie, `/v1/staff/approvals/${approvals[0]!.id}/approve`)).status).toBe(200);
    expect(await setting('hedging.policy')).toEqual({ ...hedge, targetMg: 160000, bandMg: 25000 });
    expect(await policies()).toMatchObject({ targetMg: '160000', bandMg: '25000', minCompanyGoldMg: '120000' });
  });
});
