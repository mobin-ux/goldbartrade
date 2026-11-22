import { describe, expect, it } from 'vitest';
import { healthResponseSchema } from './index.js';

describe('contracts', () => {
  it('parses health response', () => {
    const parsed = healthResponseSchema.parse({
      status: 'ok',
      service: 'api',
      version: '0.0.0',
      time: new Date().toISOString(),
      checks: { database: 'skipped', cache: 'skipped' },
    });
    expect(parsed.status).toBe('ok');
  });
});
