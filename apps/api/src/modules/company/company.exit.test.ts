/**
 * Phase 4 exit tests (brief §19).
 * Count-fixture reconcile is covered in depth by `inventory.http.test.ts`; here we assert the
 * exposure-limit gate (exit 2) and a thin zero-diff count smoke (exit 1).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../test-support/test-db.js';
import { TradingFixture } from '../../test-support/trading-fixture.js';
import { hasOpenCountDiff } from './inventory/application/count-flag.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[company.exit] skipped: PostgreSQL not reachable');
}

describe.skipIf(ctx === null)('Phase 4 exit', () => {
  let t: TestApp;
  let f: TradingFixture;
  let gm: { cookie: string; id: string };

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    gm = await f.staff('p4exit.gm', 'GENERAL_MANAGER');
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('2. breached gold band stops auto-approval; clearing the band restores it', async () => {
    await f.setSetting(
      'hedging.policy',
      JSON.stringify({
        backToBackAboveMg: 50_000,
        targetMg: 1,
        bandMg: 1,
        maxLongMg: 60_000_000,
        maxShortMg: 60_000_000,
        maxExposureToman: 50_000_000_000,
        maxOpenHours: 720,
      }),
      'json',
    );

    const ov = await t.request('GET', '/v1/staff/hedging', { cookie: gm.cookie });
    expect(ov.status).toBe(200);
    const hedging = ov.json['hedging'] as { breached: boolean; breachReasons: string[] };
    expect(hedging.breached).toBe(true);
    expect(hedging.breachReasons).toContain('GOLD_BAND');

    const desk = await t.request('GET', '/v1/staff/desk', { cookie: gm.cookie });
    expect((desk.json['desk'] as { strip: { exposureBreached: boolean } }).strip.exposureBreached).toBe(true);

    const customer = await f.customer('+989121110002');
    await f.fundIrr(customer.id, 50_000_000_000n);
    const blocked = await f.order(customer.cookie, { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '1000' });
    expect(blocked.status).toBe('PENDING');
    const row = await f.orderRow(blocked.id);
    expect(row.state).toBe('PENDING_REVIEW');
    expect(row.risk_flags).toMatchObject({ EXPOSURE_LIMIT: true });

    await f.setSetting(
      'hedging.policy',
      JSON.stringify({
        backToBackAboveMg: 50_000,
        targetMg: 10_000_000,
        bandMg: 10_000_000,
        maxLongMg: 60_000_000,
        maxShortMg: 60_000_000,
        maxExposureToman: 50_000_000_000,
        maxOpenHours: 720,
      }),
      'json',
    );

    const ok = await f.order(customer.cookie, { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '1000' });
    expect(ok.status).toBe('COMPLETED');
    expect(await hasOpenCountDiff(ctx!.db)).toBe(false);
  }, 120_000);
});
