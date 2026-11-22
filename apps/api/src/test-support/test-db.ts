import { resolveTestDatabase } from '@sharghi/testing';
import type pg from 'pg';
import { createKysely, type Db } from '../db/kysely.js';
import { createPool } from '../db/pool.js';

export interface TestDb {
  db: Db;
  pool: pg.Pool;
  url: string;
  close(): Promise<void>;
}

/**
 * A freshly migrated, isolated database for one test file, or `null` when no PostgreSQL is
 * reachable (suites then skip themselves with a console message — see `@sharghi/testing`).
 */
export async function setupTestDb(): Promise<TestDb | null> {
  const resolved = await resolveTestDatabase();
  if (resolved === null) {
    return null;
  }
  const pool = createPool({ connectionString: resolved.url, max: 12 });
  const db = createKysely(pool);
  return {
    db,
    pool,
    url: resolved.url,
    close: async () => {
      await db.destroy();
      await resolved.drop();
    },
  };
}

export async function insertCustomer(db: Db, mobile: string): Promise<string> {
  const row = await db
    .insertInto('customers')
    .values({ mobile_e164: mobile })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}
