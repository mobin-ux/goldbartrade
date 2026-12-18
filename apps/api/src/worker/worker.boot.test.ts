import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootstrapWorker } from './index.js';

/**
 * The worker's DI graph must resolve without HTTP modules, and close() must stop the loops before
 * the pool. Needs no database: no worker module touches PostgreSQL during init, and a loop tick
 * that cannot connect is logged and retried, never fatal.
 */
describe('bootstrapWorker', () => {
  const saved = { ...process.env };

  beforeEach(() => {
    process.env['DATABASE_URL'] = 'postgres://sharghi:sharghi@127.0.0.1:1/sharghi';
    process.env['JOBS_ENABLED'] = '0'; // pg-boss needs a database; covered by ledger-verification.test.ts
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    process.env = { ...saved };
    vi.restoreAllMocks();
  });

  it('boots the worker module, starts the sweeper and closes cleanly', async () => {
    process.env['ORDER_EXPIRY_SWEEP_MS'] = '50';
    const worker = await bootstrapWorker();
    expect(worker.loops).toContain('order-expiry');
    expect(worker.loops).toContain('broadcast-schedule');
    await new Promise((r) => setTimeout(r, 120)); // a few failing ticks against the closed port
    await worker.close();
    await worker.close(); // idempotent
  });

  it('leaves a loop off when its period is 0', async () => {
    process.env['ORDER_EXPIRY_SWEEP_MS'] = '0';
    const worker = await bootstrapWorker();
    expect(worker.loops).not.toContain('order-expiry');
    await worker.close();
  });
});
