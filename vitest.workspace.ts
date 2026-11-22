import { defineWorkspace } from 'vitest/config';

export default defineWorkspace([
  'packages/*/vitest.config.ts',
  'packages/*/vite.config.ts',
  'apps/*/vitest.config.ts',
  'apps/*/vite.config.ts',
  {
    test: {
      name: 'packages-default',
      include: [
        'packages/money/src/**/*.test.ts',
        'packages/i18n/src/**/*.test.ts',
        'packages/contracts/src/**/*.test.ts',
        'packages/testing/src/**/*.test.ts',
        'packages/design-tokens/src/**/*.test.ts',
        'apps/api/src/**/*.test.ts',
        'apps/worker/src/**/*.test.ts',
      ],
    },
  },
]);
