import { Kysely, PostgresDialect } from 'kysely';
import type pg from 'pg';
import type { Database } from './types.js';

/** A Kysely instance or a transaction; both expose the same query API. */
export type Db = Kysely<Database>;

export function createKysely(pool: pg.Pool): Db {
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}

const RETRYABLE_SQLSTATES = new Set(['40001', '40P01']);

export function isRetryableTxError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code: unknown }).code === 'string' &&
    RETRYABLE_SQLSTATES.has((err as { code: string }).code)
  );
}

export interface TransactionOptions {
  /** Maximum attempts including the first (default 4). */
  maxAttempts?: number;
}

/**
 * Run `fn` in a transaction, retrying on serialization failure / deadlock (40001, 40P01)
 * with a small bounded backoff. `fn` must be free of external side effects.
 */
export async function withTransaction<T>(
  db: Db,
  fn: (trx: Db) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 4;
  let attempt = 0;
  for (;;) {
    attempt += 1;
    try {
      return await db.transaction().execute(fn);
    } catch (err) {
      if (attempt >= maxAttempts || !isRetryableTxError(err)) {
        throw err;
      }
      const delayMs = Math.min(200, 10 * 2 ** attempt) + Math.floor(Math.random() * 10);
      await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
