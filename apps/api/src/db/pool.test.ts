import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { setupTestDb } from '../test-support/test-db.js';
import { withTransaction } from './kysely.js';
import { createPool } from './pool.js';

// Unreachable on purpose: these tests never open a connection.
const NOWHERE = 'postgres://nobody:nothing@127.0.0.1:1/none';
const killed = (): Error => Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' });

describe('createPool', () => {
  it('a bare pg.Pool throws an idle-client error as an uncaught exception (the failure mode)', async () => {
    const raw = new pg.Pool({ connectionString: NOWHERE, max: 1 });
    try {
      expect(() => raw.emit('error', killed())).toThrow(/administrator command/);
    } finally {
      await raw.end();
    }
  });

  it('handles idle-client errors instead of crashing the process', async () => {
    const pool = createPool({ connectionString: NOWHERE, max: 1 });
    try {
      expect(pool.listenerCount('error')).toBe(1);
      expect(() => pool.emit('error', killed())).not.toThrow();
    } finally {
      await pool.end();
    }
  });
});

const t = await setupTestDb();

describe.skipIf(t === null)('a connection lost while a request is using it', () => {
  afterAll(async () => {
    await t?.close();
  });

  it('fails that transaction only: nothing is saved, the process lives and the pool recovers', async () => {
    const { db, pool } = t!;
    const uncaught: unknown[] = [];
    const onUncaught = (err: unknown): void => void uncaught.push(err);
    process.on('uncaughtException', onUncaught);
    try {
      await pool.query('CREATE TABLE lost_connection_probe (n int)');
      await expect(
        withTransaction(db, async (trx) => {
          const { rows } = await sql<{ pid: number }>`SELECT pg_backend_pid() AS pid`.execute(trx);
          await sql`INSERT INTO lost_connection_probe VALUES (1)`.execute(trx);
          await pool.query('SELECT pg_terminate_backend($1)', [rows[0]!.pid]);
          // busy with something else when the connection dies: no query is in flight
          await new Promise((resolve) => setTimeout(resolve, 200));
          await sql`INSERT INTO lost_connection_probe VALUES (2)`.execute(trx);
        }),
      ).rejects.toThrow();
      const { rows } = await pool.query('SELECT count(*)::int AS n FROM lost_connection_probe');
      expect(rows[0]).toEqual({ n: 0 });
      expect(uncaught).toEqual([]);
    } finally {
      process.off('uncaughtException', onUncaught);
    }
  });
});
