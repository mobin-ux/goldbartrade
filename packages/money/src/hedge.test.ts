import { describe, expect, it } from 'vitest';
import {
  asMilligram,
  asPpm,
  asRial,
  hedgeAmounts,
  hedgeAveragePriceToman,
  hedgeEffectivePriceScaled,
  hedgeEffectivePriceToman,
  maxHedgeQuantityWithinRial,
  weightToleranceMg,
} from './index.js';

describe('hedge money', () => {
  it('BUY pays gross rounded up plus fee; SELL receives gross rounded down minus fee', () => {
    const buy = hedgeAmounts('BUY', 25_001n, 24_640_000n, asPpm(1_000n), 'GOLD');
    // 25001 × 24,640,000 × 10 / 1000 = 6,160,246,400 exactly
    expect(buy.grossIrr).toBe(6_160_246_400n);
    expect(buy.feeIrr).toBe(6_160_247n); // ceil(6,160,246,400 × 0.001)
    expect(buy.totalIrr).toBe(6_166_406_647n);
    const sell = hedgeAmounts('SELL', 3n, 251_900_000n, asPpm(0n), 'COIN');
    expect(sell.totalIrr).toBe(7_557_000_000n);
  });

  it('effective price after fee is exact for ranking and rounded only for display', () => {
    expect(hedgeEffectivePriceScaled('BUY', 24_655_000n, asPpm(500n))).toBe(24_655_000n * 1_000_500n);
    expect(hedgeEffectivePriceToman('BUY', 24_655_000n, asPpm(500n))).toBe(24_667_328n); // 24,667,327.5 → half away
    expect(hedgeEffectivePriceToman('SELL', 24_655_000n, asPpm(500n))).toBe(24_642_673n); // 24,642,672.5
  });

  it('finds the largest quantity within a Rial budget', () => {
    for (const side of ['BUY', 'SELL'] as const) {
      const budget = asRial(1_000_000_000n);
      const q = maxHedgeQuantityWithinRial(side, budget, 24_655_000n, asPpm(1_000n), 'GOLD');
      expect(hedgeAmounts(side, q, 24_655_000n, asPpm(1_000n), 'GOLD').totalIrr <= budget).toBe(true);
      expect(hedgeAmounts(side, q + 1n, 24_655_000n, asPpm(1_000n), 'GOLD').totalIrr > budget).toBe(true);
    }
    expect(maxHedgeQuantityWithinRial('BUY', asRial(0n), 1n, asPpm(0n), 'COIN')).toBe(0n);
    expect(maxHedgeQuantityWithinRial('BUY', asRial(2_519_000_000n), 251_900_000n, asPpm(0n), 'COIN')).toBe(1n);
  });

  it('weight tolerance floors mg per 100 g', () => {
    expect(weightToleranceMg(asMilligram(25_000n), 50n)).toBe(12n);
    expect(weightToleranceMg(asMilligram(99_999n), 50n)).toBe(49n);
    expect(weightToleranceMg(asMilligram(25_000n), 0n)).toBe(0n);
  });

  it('averages a split by quantity, half away from zero, and is null for an empty split', () => {
    expect(
      hedgeAveragePriceToman([
        { priceTomanPerUnit: 24_668_000n, quantity: 12_000n },
        { priceTomanPerUnit: 24_655_000n, quantity: 8_000n },
      ]),
    ).toBe(24_662_800n);
    expect(
      hedgeAveragePriceToman([
        { priceTomanPerUnit: 3n, quantity: 1n },
        { priceTomanPerUnit: 4n, quantity: 1n },
      ]),
    ).toBe(4n);
    expect(hedgeAveragePriceToman([{ priceTomanPerUnit: 24_630_000n, quantity: 0n }])).toBeNull();
    expect(() => hedgeAveragePriceToman([{ priceTomanPerUnit: 1n, quantity: -1n }])).toThrow();
  });
});
