/**
 * Phase 5 slice 6b (P5-32) against real PostgreSQL: report files are built as CSV, stored through
 * the object-storage port, recorded in `report_runs`, downloaded with a checksum check, and made
 * once per period by the nightly job.
 */
import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import type { FakeObjectStorageAdapter } from '../../platform/adapters/fakes.js';
import { OBJECT_STORAGE_PORT } from '../../platform/adapters/ports.js';
import { ReportRunsService } from './application/report-runs.service.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[report-runs.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

type Run = { id: string; kind: string; period: { from: string; to: string }; trigger: string; requestedByName: string | null; rowCount: number; sizeBytes: number; sha256: string };

describe.skipIf(ctx === null)('report files (P5-32)', () => {
  let t: TestApp;
  let f: TradingFixture;
  let gm: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let trader: { cookie: string; id: string };
  let today: string;
  let orderCode: string;

  const exportReport = (kind: string, body: Record<string, string>, key?: string) => t.request('POST', `/v1/staff/reports/${kind}/export`, { cookie: desk.cookie, body, ...(key ? { key } : {}) });
  const download = (id: string, cookie = desk.cookie) => t.app.inject({ method: 'GET', url: `/v1/staff/reports/runs/${id}/download`, headers: { cookie } });
  const audited = async (action: string) => (await ctx!.db.selectFrom('audit_events').select(['actor_type', 'actor_id', 'entity_id']).where('action', '=', action).execute());

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    gm = await f.staff('rr.gm', 'GENERAL_MANAGER');
    desk = await f.staff('rr.desk', 'DESK');
    trader = await f.customer('+989127770201', 'سارا محمدی');
    await f.fundIrr(trader.id, 50_000_000_000n);
    today = (await sql<{ d: string }>`SELECT ((now() AT TIME ZONE 'Asia/Tehran')::date)::text AS d`.execute(ctx!.db)).rows[0]!.d;

    const order = await f.order(trader.cookie, { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '6000' });
    if ((await f.orderRow(order.id)).state !== 'COMPLETED') {
      expect((await f.desk(gm.cookie, order.id, 'claim')).status).toBe(200);
      expect((await f.desk(gm.cookie, order.id, 'approve')).status).toBe(200);
    }
    orderCode = (await f.orderRow(order.id)).human_code;
  }, 180_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('makes a file on request once per key, downloads it checked, and audits both', async () => {
    const key = uuidv7();
    const res = await exportReport('DAILY_TRADES', { from: today, to: today }, key);
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const run = res.json['run'] as Run;
    expect(run).toMatchObject({ kind: 'DAILY_TRADES', period: { from: today, to: today }, trigger: 'STAFF', requestedByName: expect.any(String) as unknown as string, rowCount: 1 });
    // a replay answers the same run and makes no second file
    const again = await exportReport('DAILY_TRADES', { from: today, to: today }, key);
    expect((again.json['run'] as Run).id).toBe(run.id);
    expect((await ctx!.db.selectFrom('report_runs').select('id').where('trigger', '=', 'STAFF').execute()).length).toBe(1);

    const file = await download(run.id);
    expect(file.statusCode).toBe(200);
    expect(String(file.headers['content-disposition'])).toContain(`daily_trades-${today}-${today}.csv`);
    expect(file.rawPayload.byteLength).toBe(run.sizeBytes);
    const body = file.rawPayload.toString('utf8');
    expect(body.charCodeAt(0)).toBe(0xfeff);
    const lines = body.slice(1).trimEnd().split('\r\n');
    expect(lines[0]).toBe('order_code,completed_at_tehran,instrument,side,quantity,unit,locked_price_toman,reference_mid_toman,notional_irr,fee_irr,total_irr,auto_approved,decided_by');
    expect(lines[1]!.startsWith(`${orderCode},`)).toBe(true);
    expect(body).not.toContain(trader.id);

    expect(await audited('report.generated')).toEqual([{ actor_type: 'staff', actor_id: desk.id, entity_id: run.id }]);
    expect(await audited('report.downloaded')).toEqual([{ actor_type: 'staff', actor_id: desk.id, entity_id: run.id }]);
  });

  it('refuses a damaged or missing file, an unknown run, a past inventory snapshot and customers', async () => {
    const run = (await exportReport('FEES', { from: today, to: today })).json['run'] as Run;
    expect(run.rowCount).toBe(1);
    const storage = t.app.get<FakeObjectStorageAdapter>(OBJECT_STORAGE_PORT);
    const key = `reports/FEES/${run.id}.csv`;
    const stored = storage.objects.get(key)!;
    storage.objects.set(key, { ...stored, bytes: new TextEncoder().encode('tampered') });
    expect((await download(run.id)).statusCode).toBe(500);
    storage.objects.delete(key);
    expect((await download(run.id)).statusCode).toBe(500);
    storage.objects.set(key, stored);
    expect((await download(run.id)).statusCode).toBe(200);

    expect((await download(uuidv7())).statusCode).toBe(404);
    const yesterday = (await sql<{ d: string }>`SELECT (${today}::date - 1)::text AS d`.execute(ctx!.db)).rows[0]!.d;
    expect((await exportReport('INVENTORY_COVERAGE', { from: yesterday, to: yesterday })).status).toBe(422);
    const inventory = await exportReport('INVENTORY_COVERAGE', { from: today, to: today });
    expect(inventory.status, JSON.stringify(inventory.json)).toBe(201);
    expect((inventory.json['run'] as Run).rowCount).toBe(2);
    expect((await exportReport('DELIVERY', { from: today, to: today })).status).toBe(400);
    expect((await download(run.id, trader.cookie)).statusCode).toBe(401);
  });

  it('the nightly job makes each scheduled report once, and the ready list shows the newest of each kind', async () => {
    const runs = t.app.get(ReportRunsService);
    // a Friday that ends a week, and the last day of Aban 1405 that ends a month
    expect((await runs.runScheduled('2026-11-20')).made).toContain('STAFF_ACTIVITY');
    expect((await runs.runScheduled('2026-11-21')).made).toContain('FEES');
    const first = await runs.runScheduled(today);
    expect(first.made).toEqual(expect.arrayContaining(['DAILY_TRADES', 'DEPOSITS_WITHDRAWALS', 'INVENTORY_COVERAGE']));
    expect(first.skipped).toEqual([]);
    const second = await runs.runScheduled(today);
    expect(second.made).toEqual([]);
    expect(second.skipped).toEqual(first.made);
    expect((await audited('report.generated')).filter((a) => a.actor_type === 'system').length).toBeGreaterThanOrEqual(5);

    const res = await t.request('GET', '/v1/staff/reports/ready', { cookie: desk.cookie });
    expect(res.status).toBe(200);
    const ready = res.json['ready'] as Array<{ kind: string; latest: Run | null }>;
    expect(ready.map((r) => r.kind)).toEqual(['DAILY_TRADES', 'FEES', 'INVENTORY_COVERAGE', 'DEPOSITS_WITHDRAWALS', 'STAFF_ACTIVITY']);
    expect(ready.every((r) => r.latest !== null)).toBe(true);
    expect(ready.find((r) => r.kind === 'DAILY_TRADES')!.latest).toMatchObject({ trigger: 'SCHEDULE', requestedByName: null, period: { from: today, to: today } });
    // on the last day of a Jalali month the run for `today` makes a newer one
    const fees = ready.find((r) => r.kind === 'FEES')!.latest;
    expect(fees).toMatchObject({ trigger: 'SCHEDULE', period: first.made.includes('FEES') ? { to: today } : { from: '2026-10-23', to: '2026-11-21' } });

    // the record cannot be changed afterwards
    await expect(sql`UPDATE report_runs SET row_count = 0`.execute(ctx!.db)).rejects.toThrow();
  });
});
