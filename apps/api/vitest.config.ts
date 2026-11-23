import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Real-PostgreSQL suites run in parallel with the whole monorepo under turbo.
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
