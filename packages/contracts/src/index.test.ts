import { describe, expect, it } from 'vitest';
import {
  bankInstrumentAddSchema,
  depositSubmitSchema,
  healthResponseSchema,
  idempotencyKeySchema,
  newIdempotencyKey,
  tomanAmountSchema,
  withdrawRequestSchema,
} from './index.js';

describe('phase 2 contracts', () => {
  it('generates UUIDv7 idempotency keys accepted by the header schema', () => {
    const a = newIdempotencyKey();
    expect(idempotencyKeySchema.safeParse(a).success).toBe(true);
    expect(newIdempotencyKey()).not.toBe(a);
  });

  it('accepts integer Toman strings only', () => {
    expect(tomanAmountSchema.safeParse('1500000').success).toBe(true);
    for (const bad of ['0', '-5', '1.5', '1e6', '01']) {
      expect(tomanAmountSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('validates deposit, withdrawal and bank-account payloads', () => {
    const id = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
    expect(
      depositSubmitSchema.safeParse({ amountToman: '100000', sourceCardId: id, receivingAccountId: id, trackingNumber: 'TRK-1234', paidAt: '2026-11-21T08:30:00+03:30' }).success,
    ).toBe(true);
    expect(withdrawRequestSchema.safeParse({ amountToman: '100000', ibanId: id, challengeId: id, code: '12345' }).success).toBe(false);
    expect(bankInstrumentAddSchema.safeParse({ kind: 'IBAN', number: '6037990000000006' }).success).toBe(false);
    expect(bankInstrumentAddSchema.safeParse({ kind: 'CARD', number: '6037990000000006' }).success).toBe(true);
  });
});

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
