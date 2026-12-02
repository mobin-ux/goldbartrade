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

/**
 * An idle client can be killed by the server at any time (restart, failover, admin terminate,
 * `DROP DATABASE … WITH (FORCE)` in tests). node-postgres re-emits that on the pool, and an
 * unhandled `'error'` event crashes the process. The pool has already discarded the client; a
 * later query just opens a new connection. Logged with the SQLSTATE and message only.
 */
export function logIdleClientError(err: Error & { code?: string }): void {
  poolLogger.warn(`idle database client closed by the server (${err.code ?? 'no code'}): ${err.message}`);
}

export function createPool(options: PoolOptions = {}): pg.Pool {
  const pool = new pg.Pool({
    connectionString: options.connectionString ?? resolveDatabaseUrl(),
    max: options.max ?? 10,
    types: createTypeOverrides(),
  });
  pool.on('error', logIdleClientError);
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
