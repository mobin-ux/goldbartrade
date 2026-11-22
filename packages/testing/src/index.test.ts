import { describe, expect, it } from 'vitest';
import { factoryId, postgresImage } from './index.js';

describe('testing helpers', () => {
  it('builds unique-ish factory ids', () => {
    expect(factoryId('cust')).toMatch(/^cust_/);
    expect(factoryId()).not.toEqual(factoryId());
  });

  it('defaults postgres image pin', () => {
    expect(postgresImage()).toBe('postgres:18.7');
  });
});
