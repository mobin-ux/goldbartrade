import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

export const DEFAULT_TEST_DATABASE_URL = 'postgres://sharghi:sharghi@localhost:5432/sharghi';
export const POSTGRES_IMAGE = 'postgres:18.7';

export interface TestDatabase {
  /** Connection string of the freshly migrated, isolated database. */
  url: string;
  /** Drops the database (and stops the container when one was started). */
  drop(): Promise<void>;
}

/** Walk up from `start` until a `db/migrations` directory is found. */
export function findMigrationsDir(start: string = process.cwd()): string {
  const fromEnv = process.env['MIGRATIONS_DIR'];
  if (fromEnv) {
    return fromEnv;
  }
  let dir = path.resolve(start);
  for (;;) {
    const candidate = path.join(dir, 'db', 'migrations');
    if (existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error(`db/migrations not found above ${start}`);
    }
    dir = parent;
  }
}

/**
 * Apply every `*.sql` file in lexical order (same contract as `db/migrate.ts`).
 * Kept separate so this package does not import from the repo-root script.
 */
export async function applyMigrations(connectionString: string, dir: string = findMigrationsDir()): Promise<void> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    for (const file of files) {
      const sql = await readFile(path.join(dir, file), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } finally {
    await client.end();
  }
}

function withDatabaseName(url: string, name: string): string {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
}

async function adminReachable(url: string): Promise<boolean> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 1500 });
  client.on('error', () => undefined);
  try {
    await client.connect();
    await client.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

/**
 * DATABASE_URL approach: connect to the server at DATABASE_URL (default: the docker-compose
 * Postgres), create a throw-away database, run all migrations in it.
 * Returns `null` when the server is unreachable so callers can skip with a message.
 */
export async function createTestDatabase(
  baseUrl: string = process.env['DATABASE_URL'] ?? DEFAULT_TEST_DATABASE_URL,
): Promise<TestDatabase | null> {
  if (!(await adminReachable(baseUrl))) {
    return null;
  }
  const name = `sharghi_test_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const admin = new pg.Client({ connectionString: baseUrl });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
  const url = withDatabaseName(baseUrl, name);
  try {
    await migrateSerialised(baseUrl, url);
  } catch (err) {
    await dropDatabase(baseUrl, name);
    throw err;
  }
  return {
    url,
    drop: () => dropDatabase(baseUrl, name),
  };
}

/** Stable advisory-lock key for test-database migrations (any constant works). */
const TEST_MIGRATION_LOCK_KEY = 7_267_002;

/**
 * Migrate `url` while holding a session advisory lock in the shared admin database at `baseUrl`.
 *
 * Test files run in parallel, each migrating its own database, but roles are cluster-wide:
 * 001's check-then-`CREATE ROLE` races and fails with a duplicate `pg_authid` key. Advisory locks
 * are per database, so the lock is taken on the admin connection every test file shares.
 */
async function migrateSerialised(baseUrl: string, url: string): Promise<void> {
  const admin = new pg.Client({ connectionString: baseUrl });
  await admin.connect();
  try {
    await admin.query('SELECT pg_advisory_lock($1)', [TEST_MIGRATION_LOCK_KEY]);
    try {
      await applyMigrations(url);
    } finally {
      await admin.query('SELECT pg_advisory_unlock($1)', [TEST_MIGRATION_LOCK_KEY]);
    }
  } finally {
    await admin.end();
  }
}

async function dropDatabase(baseUrl: string, name: string): Promise<void> {
  const admin = new pg.Client({ connectionString: baseUrl });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  } finally {
    await admin.end();
  }
}

/**
 * Optional Testcontainers approach (needs a Docker daemon): starts postgres:18.7 and runs migrations.
 * Loaded lazily so unit test runs never import Docker tooling.
 */
export async function startPostgresContainer(image: string = POSTGRES_IMAGE): Promise<TestDatabase> {
  const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
  const container = await new PostgreSqlContainer(image)
    .withDatabase('sharghi')
    .withUsername('sharghi')
    .withPassword('sharghi')
    .start();
  const url = container.getConnectionUri();
  try {
    await applyMigrations(url);
  } catch (err) {
    await container.stop();
    throw err;
  }
  return { url, drop: async () => void (await container.stop()) };
}

/**
 * Resolve a migrated test database:
 *   USE_TESTCONTAINERS=1  -> Testcontainers (Docker required)
 *   otherwise             -> DATABASE_URL server (default localhost docker-compose Postgres)
 * Returns null when no database is reachable (callers skip their DB suites), unless
 * REQUIRE_TEST_DB=1, which turns that into an error: CI sets it so ledger, race and exit suites
 * can never pass by skipping (brief §16).
 */
export async function resolveTestDatabase(): Promise<TestDatabase | null> {
  if (process.env['USE_TESTCONTAINERS'] === '1') {
    return startPostgresContainer();
  }
  const db = await createTestDatabase();
  if (db === null) {
    if (process.env['REQUIRE_TEST_DB'] === '1') {
      throw new Error(
        '[testing] REQUIRE_TEST_DB=1 but PostgreSQL is not reachable at DATABASE_URL ' +
          '(default postgres://sharghi:sharghi@localhost:5432/sharghi); database suites must not be skipped.',
      );
    }
    console.warn(
      '[testing] PostgreSQL not reachable at DATABASE_URL (default postgres://sharghi:sharghi@localhost:5432/sharghi); ' +
        'skipping database integration tests. Start it with `docker compose -f infra/docker-compose.yml up -d postgres`.',
    );
  }
  return db;
}
