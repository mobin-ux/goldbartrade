import { describe, expect, it } from 'vitest';
import {
  APPROVAL_TYPES,
  counterpartyCreateSchema,
  hedgeReceivedPieceSchema,
  hedgeTradeCreateSchema,
  updateCounterpartyCreditPayloadSchema,
  bankInstrumentAddSchema,
  createQuoteSchema,
  depositSubmitSchema,
  healthResponseSchema,
  idempotencyKeySchema,
  newIdempotencyKey,
  setKillSwitchSchema,
  specialDayUpsertSchema,
  businessDateSchema,
  staffOrderListQuerySchema,
  staffMarketPatchSchema,
  tomanAmountSchema,
  updateSpreadFeePayloadSchema,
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

describe('phase 4 counterparty / hedging contracts', () => {
  const id = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
  const terms = { mode: 'PREPAY', settlementDays: 1, feePpm: 1000 };

  it('counterparty lots must be ordered integers; terms are bounded', () => {
    expect(counterpartyCreateSchema.safeParse({ name: 'زرگری امین', type: 'WHOLESALE', settlementTerms: terms, minLot: '1000', maxLot: '50000' }).success).toBe(true);
    expect(counterpartyCreateSchema.safeParse({ name: 'x', type: 'WHOLESALE', settlementTerms: terms, minLot: '5000', maxLot: '1000' }).success).toBe(false);
    expect(counterpartyCreateSchema.safeParse({ name: 'x', type: 'WHOLESALE', settlementTerms: { ...terms, feePpm: 0.5 }, minLot: '1', maxLot: '2' }).success).toBe(false);
    expect(updateCounterpartyCreditPayloadSchema.safeParse({ counterpartyId: id, creditLimitIrr: '1.5', reason: 'x' }).success).toBe(false);
    expect(APPROVAL_TYPES).toContain('SUSPEND_COUNTERPARTY');
  });

  it('a hedge without allocations needs a purpose code (P4-5); amounts are never accepted', () => {
    const base = { counterpartyId: id, side: 'BUY', instrument: 'GOLD_750', quantity: '25000', priceToman: '24640000' };
    expect(hedgeTradeCreateSchema.safeParse(base).success).toBe(false);
    expect(hedgeTradeCreateSchema.safeParse({ ...base, purposeCode: 'BAND_REBALANCE' }).success).toBe(true);
    expect(hedgeTradeCreateSchema.safeParse({ ...base, allocations: [{ orderId: id, quantity: '1000' }] }).success).toBe(true);
    const parsed = hedgeTradeCreateSchema.parse({ ...base, purposeCode: 'OTHER', totalIrr: '1' });
    expect('totalIrr' in parsed).toBe(false);
  });

  it('received gold needs an assay; coin batches a seal', () => {
    expect(hedgeReceivedPieceSchema.safeParse({ kind: 'MELTED', scaleWeightMg: '12500', location: 'x' }).success).toBe(false);
    expect(hedgeReceivedPieceSchema.safeParse({ kind: 'MELTED', scaleWeightMg: '12500', purityPpt: '750', assayCode: 'a', location: 'x' }).success).toBe(true);
    expect(hedgeReceivedPieceSchema.safeParse({ kind: 'COIN_BATCH', coinCount: '3', location: 'x' }).success).toBe(false);
  });
});

describe('phase 3 contracts', () => {
  it('accepts integer ppm strings below 100% only', () => {
    expect(updateSpreadFeePayloadSchema.safeParse({ buySpreadPpm: '4500', instrumentCode: 'GOLD_750' }).success).toBe(true);
    for (const bad of [{}, { feePpm: 5000 }, { sellSpreadPpm: '1000000' }, { buySpreadPpm: '0.5' }, { buySpreadPpm: '01' }]) {
      expect(updateSpreadFeePayloadSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('shapes kill switches by scope and validates special days', () => {
    expect(setKillSwitchSchema.safeParse({ scope: 'GLOBAL', enabled: true }).success).toBe(true);
    expect(setKillSwitchSchema.safeParse({ scope: 'INSTRUMENT_SIDE', instrument: 'GOLD_750', enabled: true }).success).toBe(false);
    expect(staffMarketPatchSchema.safeParse({}).success).toBe(false);
    expect(specialDayUpsertSchema.safeParse({ day: '2026-11-30', kind: 'SPECIAL', openTime: '09:00', closeTime: '14:00' }).success).toBe(true);
    expect(specialDayUpsertSchema.safeParse({ day: '2026-11-30', kind: 'SPECIAL', openTime: '14:00', closeTime: '09:00' }).success).toBe(false);
    expect(specialDayUpsertSchema.safeParse({ day: '2026-11-30', kind: 'SPECIAL', openTime: '09:00' }).success).toBe(false);
  });

  it('accepts quote inputs by Toman (BUY only) or by quantity, never client figures', () => {
    expect(createQuoteSchema.safeParse({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'TOMAN', amountToman: '10000000' }).success).toBe(true);
    expect(createQuoteSchema.safeParse({ instrument: 'EMAMI_COIN', side: 'SELL', inputMode: 'QUANTITY', quantity: '2' }).success).toBe(true);
    const withTotal = createQuoteSchema.parse({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '1000', totalIrr: '1' });
    expect(withTotal).not.toHaveProperty('totalIrr');
    for (const bad of [
      { instrument: 'GOLD_750', side: 'SELL', inputMode: 'TOMAN', amountToman: '1000000' },
      { instrument: 'GOLD_750', side: 'BUY', inputMode: 'TOMAN', quantity: '1000' },
      { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '0' },
      { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '1.5' },
      { instrument: 'SILVER', side: 'BUY', inputMode: 'QUANTITY', quantity: '1' },
    ]) {
      expect(createQuoteSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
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

describe('calendar days', () => {
  it('takes only days that exist, which PostgreSQL would otherwise refuse', () => {
    for (const ok of ['2026-02-28', '2028-02-29', '2026-12-31']) expect(businessDateSchema.safeParse(ok).success, ok).toBe(true);
    for (const bad of ['2026-02-31', '2026-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '0000-01-01', '2026-2-1', ' 2026-02-01']) {
      expect(businessDateSchema.safeParse(bad).success, bad).toBe(false);
      expect(staffOrderListQuerySchema.safeParse({ from: bad }).success, bad).toBe(false);
      expect(specialDayUpsertSchema.safeParse({ day: bad, kind: 'HOLIDAY' }).success, bad).toBe(false);
    }
  });
});
