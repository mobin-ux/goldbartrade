import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';

/** Phase 4 slice 2: counterparties, credit / suspension through maker-checker approvals (P4-8). */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[counterparties.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

interface CpJson {
  id: string;
  name: string;
  unit: string;
  status: string;
  creditLimitIrr: string;
  creditHeadroomIrr: string;
  score: number;
  version: number;
  pendingApprovals: { id: string; type: string }[];
}

const TERMS = { mode: 'PREPAY', settlementDays: 1, feePpm: 1000 };

describe.skipIf(ctx === null)('Phase 4 slice 2: counterparties on real PostgreSQL', () => {
  let t: TestApp;
  let f: TradingFixture;
  let treasury: { cookie: string; id: string };
  let finance: { cookie: string; id: string };
  let gm: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let cp: CpJson;

  const post = (cookie: string, url: string, body: unknown = {}, key?: string) => t.request('POST', url, { cookie, body, ...(key ? { key } : {}) });
  const approve = (cookie: string, id: string) => post(cookie, `/v1/staff/approvals/${id}/approve`);
  const get = async (id: string) => (await t.request('GET', `/v1/staff/counterparties/${id}`, { cookie: desk.cookie })).json['counterparty'] as CpJson;

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    treasury = await f.staff('cp.treasury', 'TREASURY');
    finance = await f.staff('cp.finance', 'FINANCE');
    gm = await f.staff('cp.gm', 'GENERAL_MANAGER');
    desk = await f.staff('cp.desk', 'DESK');
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('creates a counterparty; the initial credit limit waits for a second approval', async () => {
    const key = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f6b01';
    const body = {
      name: 'کارگاه آبشده نیکان',
      type: 'MELT_ASSAY',
      settlementTerms: TERMS,
      minLot: '5000',
      maxLot: '200000',
      weightToleranceMgPer100g: '50',
      creditLimitIrr: '15000000000',
      metrics: { fillRatePpm: 980_000, avgDelayHours: 10, assayDiffRatePpm: 12_000, trades: 40 },
    };
    const res = await post(treasury.cookie, '/v1/staff/counterparties', body, key);
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    cp = res.json['counterparty'] as CpJson;
    expect(cp).toMatchObject({ unit: 'XAU750_MG', status: 'ACTIVE', creditLimitIrr: '0', score: 92 });
    expect(cp.pendingApprovals.map((a) => a.type)).toEqual(['UPDATE_COUNTERPARTY_CREDIT']);
    const replay = await post(treasury.cookie, '/v1/staff/counterparties', body, key);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect((await post(treasury.cookie, '/v1/staff/counterparties', body)).json['code']).toBe('CONFLICT'); // same name

    const approvalId = (res.json['approval'] as { id: string }).id;
    expect((await approve(treasury.cookie, approvalId)).json['code']).toBe('FORBIDDEN'); // no second-approval right
    const ok = await approve(finance.cookie, approvalId);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    expect(await get(cp.id)).toMatchObject({ creditLimitIrr: '15000000000', creditHeadroomIrr: '15000000000', pendingApprovals: [] });
  });

  it('validates type / unit, lots and permission', async () => {
    expect((await post(finance.cookie, '/v1/staff/counterparties', { name: 'x', type: 'COIN', settlementTerms: TERMS, minLot: '1', maxLot: '20' })).status).toBe(403);
    expect((await post(treasury.cookie, '/v1/staff/counterparties', { name: 'y', type: 'WHOLESALE', settlementTerms: TERMS, minLot: '10', maxLot: '5' })).status).toBe(400);
    const coin = await post(desk.cookie, '/v1/staff/counterparties', { name: 'صرافی طلای پارسه', type: 'COIN', settlementTerms: { ...TERMS, mode: 'DVP', settlementDays: 0 }, minLot: '1', maxLot: '20' });
    expect(coin.status, JSON.stringify(coin.json)).toBe(201);
    expect(coin.json['counterparty']).toMatchObject({ unit: 'EMAMI_PC', weightToleranceMgPer100g: '0', score: 100 });
    const list = await t.request('GET', '/v1/staff/counterparties?type=COIN', { cookie: desk.cookie });
    expect((list.json['counterparties'] as CpJson[]).map((c) => c.name)).toEqual(['صرافی طلای پارسه']);
  });

  it('edits terms and LIMITED directly with optimistic concurrency', async () => {
    const before = await get(cp.id);
    const res = await t.request('PATCH', `/v1/staff/counterparties/${cp.id}`, {
      cookie: treasury.cookie,
      body: { expectedVersion: before.version, maxLot: '500000', status: 'LIMITED', statusReason: 'تأخیر تحویل' },
    });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect(res.json['counterparty']).toMatchObject({ maxLot: '500000', status: 'LIMITED' });
    const stale = await t.request('PATCH', `/v1/staff/counterparties/${cp.id}`, { cookie: treasury.cookie, body: { expectedVersion: before.version, minLot: '1000' } });
    expect(stale.json['code']).toBe('CONFLICT');
    const back = await t.request('PATCH', `/v1/staff/counterparties/${cp.id}`, { cookie: treasury.cookie, body: { expectedVersion: before.version + 1, status: 'ACTIVE' } });
    expect(back.json['counterparty']).toMatchObject({ status: 'ACTIVE' });
  });

  it('suspension: the maker cannot approve their own request; another approver can', async () => {
    const req = await post(gm.cookie, `/v1/staff/counterparties/${cp.id}/suspend`, { reason: 'اختلاف عیار مکرر' });
    expect(req.status, JSON.stringify(req.json)).toBe(202);
    const approvalId = (req.json['approval'] as { id: string }).id;
    expect((await get(cp.id)).status).toBe('ACTIVE'); // nothing happens before the second approval
    expect((await approve(gm.cookie, approvalId)).json['code']).toBe('MAKER_CHECKER_VIOLATION');
    expect((await approve(finance.cookie, approvalId)).status).toBe(200);
    expect(await get(cp.id)).toMatchObject({ status: 'SUSPENDED', pendingApprovals: [] });

    expect((await post(gm.cookie, `/v1/staff/counterparties/${cp.id}/suspend`, { reason: 'x' })).json['code']).toBe('ILLEGAL_STATE');
    const patch = await t.request('PATCH', `/v1/staff/counterparties/${cp.id}`, { cookie: treasury.cookie, body: { expectedVersion: (await get(cp.id)).version, status: 'ACTIVE' } });
    expect(patch.json['code']).toBe('ILLEGAL_STATE');
    // the database refuses a suspension change without an approval request
    await expect(sql`UPDATE counterparties SET status = 'ACTIVE', version = version + 1 WHERE id = ${cp.id}`.execute(ctx!.db)).rejects.toThrow(/approved request/);

    const react = await post(treasury.cookie, `/v1/staff/counterparties/${cp.id}/reactivate`, { reason: 'تسویه شد' });
    expect((await approve(gm.cookie, (react.json['approval'] as { id: string }).id)).status).toBe(200);
    expect((await get(cp.id)).status).toBe('ACTIVE');
    const events = await ctx!.db.selectFrom('counterparty_events').select(['kind', 'approval_request_id']).where('counterparty_id', '=', cp.id).orderBy('created_at').orderBy('id').execute();
    expect(events.map((e) => e.kind)).toEqual(['created', 'credit_changed', 'status_changed', 'status_changed', 'suspended', 'reactivated']);
    expect(events.filter((e) => e.kind === 'suspended' || e.kind === 'credit_changed').every((e) => e.approval_request_id !== null)).toBe(true);
  });

  it('credit change through approval; rejection leaves the limit; the database guards the column', async () => {
    const req = await post(desk.cookie, `/v1/staff/counterparties/${cp.id}/credit`, { creditLimitIrr: '20000000000', reason: 'افزایش حجم' });
    expect(req.status).toBe(202);
    const id = (req.json['approval'] as { id: string }).id;
    expect((await post(finance.cookie, `/v1/staff/approvals/${id}/reject`, { reason: 'فعلاً نه' })).status).toBe(200);
    expect((await get(cp.id)).creditLimitIrr).toBe('15000000000');

    const again = await post(treasury.cookie, `/v1/staff/counterparties/${cp.id}/credit`, { creditLimitIrr: '20000000000', reason: 'افزایش حجم' });
    expect((await approve(gm.cookie, (again.json['approval'] as { id: string }).id)).status).toBe(200);
    expect((await get(cp.id)).creditLimitIrr).toBe('20000000000');
    expect((await post(treasury.cookie, `/v1/staff/counterparties/${cp.id}/credit`, { creditLimitIrr: '20000000000', reason: 'x' })).json['code']).toBe('CONFLICT');
    await expect(sql`UPDATE counterparties SET credit_limit_irr = 1, version = version + 1 WHERE id = ${cp.id}`.execute(ctx!.db)).rejects.toThrow(/approved request/);
    await expect(sql`DELETE FROM counterparties WHERE id = ${cp.id}`.execute(ctx!.db)).rejects.toThrow();
    // the generic approvals endpoint accepts the same command
    const generic = await post(treasury.cookie, '/v1/staff/approvals', { type: 'UPDATE_COUNTERPARTY_CREDIT', payload: { counterpartyId: cp.id, creditLimitIrr: '1', reason: 'x' } });
    expect(generic.status, JSON.stringify(generic.json)).toBe(201);
    expect((await post(finance.cookie, '/v1/staff/approvals', { type: 'SUSPEND_COUNTERPARTY', payload: { counterpartyId: cp.id, suspend: true, reason: 'x' } })).status).toBe(403);
  });
});
