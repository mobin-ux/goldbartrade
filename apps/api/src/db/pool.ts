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

export function createPool(options: PoolOptions = {}): pg.Pool {
  return new pg.Pool({
    connectionString: options.connectionString ?? resolveDatabaseUrl(),
    max: options.max ?? 10,
    types: createTypeOverrides(),
  });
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
