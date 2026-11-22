/**
 * Test helpers for later phases.
 * Postgres Testcontainers helpers will be added when integration tests land;
 * keep this package free of mandatory Docker imports in unit CI.
 */

export function factoryId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export type PostgresFixtureConfig = {
  image?: string;
};

/** Placeholder contract for Phase 1+ Testcontainers wiring. */
export function postgresImage(config: PostgresFixtureConfig = {}): string {
  return config.image ?? 'postgres:18.7';
}
