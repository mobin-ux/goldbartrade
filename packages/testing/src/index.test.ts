import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { factoryId, findMigrationsDir, postgresImage } from './index.js';

describe('testing helpers', () => {
  it('builds unique-ish factory ids', () => {
    expect(factoryId('cust')).toMatch(/^cust_/);
    expect(factoryId()).not.toEqual(factoryId());
  });

  it('defaults postgres image pin', () => {
    expect(postgresImage()).toBe('postgres:18.7');
  });

  it('locates db/migrations above the working directory', () => {
    const dir = findMigrationsDir();
    expect(path.basename(dir)).toBe('migrations');
    expect(existsSync(path.join(dir, '001_roles_and_platform.sql'))).toBe(true);
  });
});
