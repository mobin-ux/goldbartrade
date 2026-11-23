import { asPpm, publishCustomerPrices } from '@sharghi/money';
import { describe, expect, it } from 'vitest';
import { isStaleAt } from './application/pricing.service.js';
import { SetManualPriceHandler } from './application/set-manual-price.handler.js';
import { UpdateSpreadFeeHandler } from './application/update-spread-fee.handler.js';
import type { PricingService } from './application/pricing.service.js';
import type { SettingsService } from '../../platform/settings/settings.service.js';

describe('pricing publish path (pure parts)', () => {
  it('reproduces the AdminPricing artboard with 0.5% spreads (P3-4 dev seed)', () => {
    // gold: mid 24,717,000 per gram, step 1,000
    expect(publishCustomerPrices(24_717_000n, asPpm(5000n), asPpm(5000n), 1000n)).toEqual({
      customerBuyToman: 24_841_000n,
      customerSellToman: 24_593_000n,
    });
    // coin: manual mid 253,350,000, step 100,000
    expect(publishCustomerPrices(253_350_000n, asPpm(5000n), asPpm(5000n), 100_000n)).toEqual({
      customerBuyToman: 254_600_000n,
      customerSellToman: 252_100_000n,
    });
  });

  it('flags a price stale strictly after the staleness window', () => {
    const published = new Date('2026-11-23T10:00:00Z');
    expect(isStaleAt(published, new Date('2026-11-23T10:01:00Z'), 60)).toBe(false);
    expect(isStaleAt(published, new Date('2026-11-23T10:01:00.001Z'), 60)).toBe(true);
  });

  it('validates approval payloads without touching the database', () => {
    const spread = new UpdateSpreadFeeHandler({} as SettingsService, {} as PricingService);
    expect(spread.validatePayload({ buySpreadPpm: '4500' })).toBeUndefined();
    expect(spread.validatePayload({ feePpm: '5000', instrumentCode: 'GOLD_750' })).toBeUndefined();
    expect(spread.validatePayload({})).toBeDefined();
    expect(spread.validatePayload({ buySpreadPpm: 4500 })).toBeDefined();
    expect(spread.validatePayload({ sellSpreadPpm: '1000000' })).toBeDefined();
    expect(spread.validatePayload({ buySpreadPpm: '0.5' })).toBeDefined();

    const manual = new SetManualPriceHandler({} as PricingService);
    expect(manual.validatePayload({ instrumentCode: 'EMAMI_COIN', midToman: '253350000', effectiveUntil: '2026-11-23T20:00:00+03:30' })).toBeUndefined();
    expect(manual.validatePayload({ instrumentCode: 'EMAMI_COIN', midToman: '-1', effectiveUntil: '2026-11-23T20:00:00Z' })).toBeDefined();
    expect(manual.validatePayload({ instrumentCode: 'SILVER', midToman: '1', effectiveUntil: '2026-11-23T20:00:00Z' })).toBeDefined();
  });
});
