/**
 * Test helpers.
 *
 * Database tests: `resolveTestDatabase()` returns a freshly migrated, isolated database
 * (DATABASE_URL server by default, Testcontainers with USE_TESTCONTAINERS=1) or null when
 * nothing is reachable, in which case the calling suite should skip itself.
 */

export * from './database.js';

export function factoryId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export type PostgresFixtureConfig = {
  image?: string;
};

export function postgresImage(config: PostgresFixtureConfig = {}): string {
  return config.image ?? 'postgres:18.7';
}
