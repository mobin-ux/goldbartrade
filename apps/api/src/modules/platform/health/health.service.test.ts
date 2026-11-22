import { describe, expect, it } from 'vitest';
import { HealthService } from './health.service.js';

describe('HealthService', () => {
  it('returns ok', () => {
    const svc = new HealthService();
    const health = svc.getHealth();
    expect(health.status).toBe('ok');
    expect(health.service).toBe('api');
  });
});
