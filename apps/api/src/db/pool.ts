import { Logger } from '@nestjs/common';
import pg from 'pg';

export const DEFAULT_DATABASE_URL = 'postgres://sharghi:sharghi@localhost:5432/sharghi';

/** PostgreSQL int8 (bigint) is parsed to a JavaScript bigint, never to a lossy number. */
const INT8_OID = 20;

export function createTypeOverrides(): pg.CustomTypesConfig {
  const parseInt8 = (value: string): bigint => BigInt(value);
  const getTypeParser = ((oid: number, format?: 'text' | 'binary') =>
    oid === INT8_OID
      ? parseInt8
      : pg.types.getTypeParser(oid as never, format as never)) as pg.CustomTypesConfig['getTypeParser'];
  return { getTypeParser };
}

export interface PoolOptions {
  connectionString?: string;
  max?: number;
}

export function resolveDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return env['DATABASE_URL'] ?? DEFAULT_DATABASE_URL;
}

const poolLogger = new Logger('Database');

/** A request waits at most this long for a free connection, then fails instead of hanging for good. */
export const CONNECTION_TIMEOUT_MS = 15_000;

/**
 * The server can close a connection at any time (restart, failover, admin terminate, `DROP
 * DATABASE … WITH (FORCE)` in tests). Logged with the SQLSTATE and message only.
 */
export function logLostClient(err: Error & { code?: string }): void {
  poolLogger.warn(`database connection lost (${err.code ?? 'no code'}): ${err.message}`);
}

export function createPool(options: PoolOptions = {}): pg.Pool {
  const pool = new pg.Pool({
    connectionString: options.connectionString ?? resolveDatabaseUrl(),
    max: options.max ?? 10,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    types: createTypeOverrides(),
  });
  // An unhandled 'error' event crashes the process. The pool listens on a client only while it is
  // idle; a connection lost while a request holds it (between two queries of a transaction) emits
  // on the client itself, so every client gets its own listener for life. The transaction then
  // fails on its next query, PostgreSQL has already rolled it back, and the pool drops the client.
  pool.on('connect', (client) => {
    client.on('error', logLostClient);
  });
  // Idle clients are re-emitted here as well; already logged above.
  pool.on('error', () => undefined);
  return pool;
}

/** True when a TCP connection to the database can be opened and answers `SELECT 1`. */
export async function canConnect(connectionString: string, timeoutMs = 1500): Promise<boolean> {
  const pool = new pg.Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: timeoutMs,
  });
  pool.on('error', () => undefined);
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await pool.end().catch(() => undefined);
  }
}
