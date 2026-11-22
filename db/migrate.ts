/**
 * Forward-only SQL migration runner.
 *
 * Applies `db/migrations/*.sql` in lexical order, each inside its own transaction,
 * recording the file name in `schema_migrations`. Already-applied files are skipped.
 * There is deliberately no "down" support.
 *
 *   pnpm db:migrate
 *
 * Env: DATABASE_URL (default postgres://sharghi:sharghi@localhost:5432/sharghi).
 * In shared environments run this under the migrator role, not the application role.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export const DEFAULT_DATABASE_URL = 'postgres://sharghi:sharghi@localhost:5432/sharghi';

const here = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = path.join(here, 'migrations');

/** Arbitrary but stable key so concurrent runners serialise. */
const MIGRATION_LOCK_KEY = 7_267_001;

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export async function listMigrationFiles(dir: string = MIGRATIONS_DIR): Promise<string[]> {
  const names = await readdir(dir);
  return names.filter((n) => n.endsWith('.sql')).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export async function runMigrations(
  pool: pg.Pool,
  dir: string = MIGRATIONS_DIR,
  log: (msg: string) => void = () => undefined,
): Promise<MigrationResult> {
  const files = await listMigrationFiles(dir);
  const client = await pool.connect();
  const result: MigrationResult = { applied: [], skipped: [] };
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);
    const done = await client.query<{ id: string }>('SELECT id FROM schema_migrations');
    const applied = new Set(done.rows.map((r) => r.id));

    for (const file of files) {
      if (applied.has(file)) {
        result.skipped.push(file);
        continue;
      }
      const sql = await readFile(path.join(dir, file), 'utf8');
      log(`applying ${file}`);
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      result.applied.push(file);
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
    } finally {
      client.release();
    }
  }
  return result;
}

async function main(): Promise<void> {
  const connectionString = process.env['DATABASE_URL'] ?? DEFAULT_DATABASE_URL;
  const pool = new pg.Pool({ connectionString, max: 1 });
  try {
    const { applied, skipped } = await runMigrations(pool, MIGRATIONS_DIR, (m) => console.log(m));
    console.log(`done: ${applied.length} applied, ${skipped.length} already applied`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
