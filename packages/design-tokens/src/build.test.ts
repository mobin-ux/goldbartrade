import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';

const pkgRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..');

describe('design-tokens build', () => {
  beforeAll(() => {
    execFileSync('pnpm', ['exec', 'tsx', 'src/build.ts'], {
      cwd: pkgRoot,
      stdio: 'inherit',
      shell: true,
    });
  });

  it('emits CSS variables for semantic tokens', () => {
    const css = readFileSync(join(pkgRoot, 'generated/tokens.css'), 'utf8');
    expect(css).toContain('--bg-page:');
    expect(css).toContain('--action-buy:');
    expect(css).toContain('--hero-bg:');
    expect(existsSync(join(pkgRoot, 'generated/theme.css'))).toBe(true);
  });
});
