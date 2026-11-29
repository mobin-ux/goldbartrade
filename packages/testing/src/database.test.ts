import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveTestDatabase } from './database.js';

// Port 1 on loopback: nothing listens there, so the reachability probe fails fast.
const UNREACHABLE = 'postgres://sharghi:sharghi@127.0.0.1:1/sharghi';

describe('resolveTestDatabase without a reachable PostgreSQL', () => {
  const saved = { ...process.env };

  beforeEach(() => {
    process.env['DATABASE_URL'] = UNREACHABLE;
    delete process.env['USE_TESTCONTAINERS'];
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.env = { ...saved };
    vi.restoreAllMocks();
  });

  it('returns null so suites skip by default (local development)', async () => {
    delete process.env['REQUIRE_TEST_DB'];
    await expect(resolveTestDatabase()).resolves.toBeNull();
  });

  it('throws under REQUIRE_TEST_DB=1 so CI cannot pass by skipping', async () => {
    process.env['REQUIRE_TEST_DB'] = '1';
    await expect(resolveTestDatabase()).rejects.toThrow(/REQUIRE_TEST_DB=1/);
  });
});
