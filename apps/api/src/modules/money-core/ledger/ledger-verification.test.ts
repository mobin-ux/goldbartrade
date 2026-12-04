/**
 * Nightly ledger verification (step 2 slice 3, brief §7 invariants 1, 3, 6) against real
 * PostgreSQL: clean run, tampered balance, W-1 auto-approval gate, no duplicate findings, waive,
 * coverage shortfall, and the pg-boss schedule actually running the job.
 */
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import { JOBS_TIMEZONE, LEDGER_VERIFY_QUEUE, RECONCILE_QUEUE, REPORTS_QUEUE, WorkerJobsService } from '../../../worker/worker-jobs.service.js';
import { SettingsService } from '../../platform/settings/settings.service.js';
import { LedgerVerificationService } from './application/ledger-verification.service.js';
import { LedgerService } from './application/ledger.service.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[ledger.verification] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

describe.skipIf(ctx === null)('ledger verification', () => {
  let t: TestApp;
  let f: TradingFixture;
  let checks: LedgerVerificationService;
  let gm: { cookie: string; id: string };
  let finance: { cookie: string; id: string };
  let buyer: { cookie: string; id: string };

  const openFindings = () => ctx!.db.selectFrom('ledger_check_findings').selectAll().where('state', '=', 'OPEN').execute();
  const smallBuy = () => f.order(buyer.cookie, { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '1000' });

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    checks = t.app.get(LedgerVerificationService);
    gm = await f.staff('lv.gm', 'GENERAL_MANAGER');
    finance = await f.staff('lv.finance', 'FINANCE');
    buyer = await f.customer('+989121230001');
    await f.fundIrr(buyer.id, 50_000_000_000n);
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('a sound ledger verifies OK and opens nothing', async () => {
    const res = await checks.run('SCHEDULE');
    expect(res).toMatchObject({ outcome: 'OK', balanceDiffs: 0, unitImbalances: 0, coverageShortfalls: 0, opened: 0 });
    const run = await ctx!.db.selectFrom('ledger_check_runs').selectAll().where('id', '=', res.runId).executeTakeFirstOrThrow();
    expect(run.finished_at).not.toBeNull();
    expect(run.outcome).toBe('OK');
    expect(await openFindings()).toHaveLength(0);
    expect(await checks.hasOpenFinding()).toBe(false);
  });

  it('finds a tampered balance, stops auto-approval (W-1), does not duplicate, and a waive restores it', async () => {
    const account = await t.app.get(LedgerService).getCompanyAccountId('rounding', 'XAU750_MG');
    // Drift the cached balance away from its entries (only possible outside the app role).
    await sql`UPDATE ledger_account_balances SET balance = balance + 7 WHERE account_id = ${account}`.execute(ctx!.db);

    const first = await checks.run('SCHEDULE');
    expect(first).toMatchObject({ outcome: 'DIFFERENCES', balanceDiffs: 1, unitImbalances: 0, coverageShortfalls: 0, opened: 1 });
    const [finding] = await openFindings();
    expect(finding).toMatchObject({ kind: 'LEDGER_BALANCE_DIFF', account_id: account, unit: 'XAU750_MG', amount: -7n });

    // W-1: an order that would auto-approve goes to the desk instead.
    const held = await smallBuy();
    expect(held.status).toBe('PENDING');
    expect((await f.orderRow(held.id)).risk_flags).toMatchObject({ LEDGER_DIFF: true });

    // A second run reports the same problem without opening another finding.
    const second = await checks.run('SCHEDULE');
    expect(second).toMatchObject({ outcome: 'DIFFERENCES', balanceDiffs: 1, opened: 0 });
    expect(await openFindings()).toHaveLength(1);

    // Waive: needs a general manager (finance holds the permission but not the role).
    const denied = await t.request('POST', `/v1/staff/ledger/findings/${finding!.id}/waive`, { cookie: finance.cookie, body: { note: 'checked' } });
    expect(denied.status).toBe(403);
    await sql`UPDATE ledger_account_balances SET balance = balance - 7 WHERE account_id = ${account}`.execute(ctx!.db);
    const waived = await t.request('POST', `/v1/staff/ledger/findings/${finding!.id}/waive`, { cookie: gm.cookie, body: { note: 'test drift reverted' } });
    expect(waived.status).toBe(200);
    expect((waived.json['finding'] as { state: string }).state).toBe('WAIVED');
    expect(await checks.hasOpenFinding()).toBe(false);

    // Waived findings are final (DB guard), and auto-approval is back.
    await expect(sql`UPDATE ledger_check_findings SET state = 'OPEN', version = version + 1 WHERE id = ${finding!.id}`.execute(ctx!.db)).rejects.toThrow(/final/);
    expect((await smallBuy()).status).toBe('COMPLETED');
  }, 120_000);

  it('staff can run a check on demand and read runs and open findings', async () => {
    const run = await t.request('POST', '/v1/staff/ledger/checks', { cookie: gm.cookie, body: {} });
    expect(run.status).toBe(201);
    expect((run.json['check'] as { outcome: string }).outcome).toBe('OK');
    const view = await t.request('GET', '/v1/staff/ledger/checks', { cookie: finance.cookie });
    expect(view.status).toBe(200);
    expect((view.json['runs'] as Array<{ trigger: string }>)[0]?.trigger).toBe('MANUAL');
    expect(view.json['openFindings']).toEqual([]);
  });

  it('pg-boss schedules the nightly job in Tehran time and runs it', async () => {
    const before = await ctx!.db.selectFrom('ledger_check_runs').select(sql<number>`count(*)::int`.as('n')).where('trigger', '=', 'SCHEDULE').executeTakeFirstOrThrow();
    // the reconciliation job is exercised by the control layer's own tests; here only its schedule matters
    const reconciliation = { runScheduled: async () => [] } as unknown as ConstructorParameters<typeof WorkerJobsService>[1];
    const reports = { runScheduled: async () => ({ made: [], skipped: [] }) } as unknown as ConstructorParameters<typeof WorkerJobsService>[2];
    const jobs = new WorkerJobsService(checks, reconciliation, reports, t.app.get(SettingsService));
    await jobs.onApplicationBootstrap();
    try {
      const boss = jobs.instance!;
      const [schedule] = await boss.getSchedules(LEDGER_VERIFY_QUEUE);
      expect(schedule).toMatchObject({ name: LEDGER_VERIFY_QUEUE, cron: '0 3 * * *', timezone: JOBS_TIMEZONE });
      // P5-5: nightly reconciliation of the day just ended, 00:30 Tehran
      const [reconcile] = await boss.getSchedules(RECONCILE_QUEUE);
      expect(reconcile).toMatchObject({ name: RECONCILE_QUEUE, cron: '30 0 * * *', timezone: JOBS_TIMEZONE });
      // P5-32: the nightly report files, 23:30 Tehran
      const [reportSchedule] = await boss.getSchedules(REPORTS_QUEUE);
      expect(reportSchedule).toMatchObject({ name: REPORTS_QUEUE, cron: '30 23 * * *', timezone: JOBS_TIMEZONE });

      await boss.send(LEDGER_VERIFY_QUEUE);
      let after = before.n;
      for (let i = 0; i < 60 && after === before.n; i += 1) {
        await new Promise((r) => setTimeout(r, 500));
        after = (await ctx!.db.selectFrom('ledger_check_runs').select(sql<number>`count(*)::int`.as('n')).where('trigger', '=', 'SCHEDULE').where('finished_at', 'is not', null).executeTakeFirstOrThrow()).n;
      }
      expect(after).toBe(before.n + 1);
    } finally {
      await jobs.onModuleDestroy();
    }
  }, 60_000);

  it('finds customer coins beyond the vault (coverage, invariant 6)', async () => {
    const coinVault = await f.companyBalance('vault_coin', 'EMAMI_PC');
    await f.fundMetal(buyer.id, 'EMAMI_PC', coinVault + 5n);
    const res = await checks.run('SCHEDULE');
    expect(res).toMatchObject({ outcome: 'DIFFERENCES', coverageShortfalls: 1, balanceDiffs: 0, unitImbalances: 0 });
    const shortfall = (await openFindings()).find((x) => x.kind === 'COVERAGE_SHORTFALL');
    expect(shortfall).toMatchObject({ unit: 'EMAMI_PC', account_id: null, amount: -5n });
  });
});
