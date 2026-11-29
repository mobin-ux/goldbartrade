import { fileURLToPath } from 'node:url';
import js from '@eslint/js';
import boundaries from 'eslint-plugin-boundaries';
import tseslint from 'typescript-eslint';

const noFloatRule = {
  selector: 'Literal[raw=/^\\d*\\.\\d+$/]',
  message:
    'Floating-point literals are forbidden in money, quantity and price code. Use integer branded types.',
};

// Maps `./x.js` specifiers to `x.ts` so the boundaries rule can see relative imports at all.
const tsJsResolver = fileURLToPath(new URL('./tools/eslint/ts-js-resolver.cjs', import.meta.url));

const noRawHexRule = {
  selector: 'Literal[raw=/^#[0-9a-fA-F]{3,8}$/]',
  message: 'Raw hex colours are forbidden. Use semantic design tokens only.',
};

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/storybook-static/**',
      '**/generated/**',
      'design/**',
      '**/*.dc.html',
      '**/coverage/**',
      'apps/**/dev-dist/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { boundaries },
    settings: {
      'import/resolver': { [tsJsResolver]: {} },
      'boundaries/elements': [
        { type: 'platform', pattern: 'apps/api/src/modules/platform/**' },
        { type: 'money-core', pattern: 'apps/api/src/modules/money-core/**' },
        { type: 'customer-access', pattern: 'apps/api/src/modules/customer-access/**' },
        { type: 'trading', pattern: 'apps/api/src/modules/trading/**' },
        { type: 'company', pattern: 'apps/api/src/modules/company/**' },
        { type: 'control', pattern: 'apps/api/src/modules/control/**' },
        { type: 'package', pattern: 'packages/*/**' },
      ],
    },
    rules: {
      'boundaries/element-types': [
        'error',
        {
          default: 'allow',
          rules: [
            {
              from: 'money-core',
              disallow: ['customer-access', 'trading', 'company', 'control'],
            },
            {
              from: 'customer-access',
              disallow: ['trading', 'company', 'control'],
            },
            {
              from: 'trading',
              disallow: ['company', 'control'],
            },
            {
              from: 'company',
              disallow: ['control'],
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'packages/money/**/*.{ts,tsx}',
      'apps/api/src/modules/money-core/**/*.{ts,tsx}',
      'apps/api/src/modules/trading/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-syntax': ['error', noFloatRule],
    },
  },
  {
    files: [
      'packages/ui/**/*.{ts,tsx}',
      'apps/customer-pwa/**/*.{ts,tsx}',
      'apps/admin/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-syntax': ['error', noRawHexRule],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
    },
  },
  {
    files: ['apps/api/**/*.{ts,tsx}', 'apps/worker/**/*.{ts,tsx}'],
    rules: {
      // Nest/DI needs runtime class imports for emitDecoratorMetadata.
      '@typescript-eslint/consistent-type-imports': 'off',
    },
  },
);
