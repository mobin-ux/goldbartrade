import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { asPpm, publishCustomerPrices, roundHalfAwayToStepToman } from './index.js';

describe('roundHalfAwayToStepToman', () => {
  it('rounds to the nearest step, ties away from zero', () => {
    expect(roundHalfAwayToStepToman(24_593_499n, 1000n)).toBe(24_593_000n);
    expect(roundHalfAwayToStepToman(24_593_500n, 1000n)).toBe(24_594_000n);
    expect(roundHalfAwayToStepToman(24_594_000n, 1000n)).toBe(24_594_000n);
    expect(roundHalfAwayToStepToman(0n, 1000n)).toBe(0n);
    expect(roundHalfAwayToStepToman(-1500n, 1000n)).toBe(-2000n);
  });

  it('rejects a non-positive step', () => {
    expect(() => roundHalfAwayToStepToman(1n, 0n)).toThrow();
  });

  it('is always a multiple of the step and within half a step', () => {
    fc.assert(
      fc.property(fc.bigInt(0n, 10n ** 12n), fc.bigInt(1n, 200_000n), (toman, step) => {
        const r = roundHalfAwayToStepToman(toman, step);
        expect(r % step).toBe(0n);
        const diff = r > toman ? r - toman : toman - r;
        expect(2n * diff <= step).toBe(true);
      }),
    );
  });
});

describe('publishCustomerPrices', () => {
  it('applies spreads to the mid and rounds to the step', () => {
    // mid 24_700_000, buy +0.2% = 24_749_400 -> 24_749_000; sell -0.2% = 24_650_600 -> 24_651_000
    const p = publishCustomerPrices(24_700_000n, asPpm(2000n), asPpm(2000n), 1000n);
    expect(p.customerBuyToman).toBe(24_749_000n);
    expect(p.customerSellToman).toBe(24_651_000n);
  });

  it('rounds once, exactly (no double rounding)', () => {
    // 1_000_500 * 1.000001 = 1_000_501.0005 -> nearest 1000 = 1_001_000 (single rounding)
    const p = publishCustomerPrices(1_000_500n, asPpm(1n), asPpm(0n), 1000n);
    expect(p.customerBuyToman).toBe(1_001_000n);
    expect(p.customerSellToman).toBe(1_001_000n);
  });

  it('uses the coin step', () => {
    const p = publishCustomerPrices(85_000_000n, asPpm(10_000n), asPpm(10_000n), 100_000n);
    expect(p.customerBuyToman).toBe(85_900_000n);
    expect(p.customerSellToman).toBe(84_200_000n);
  });

  it('never publishes sell above buy and keeps both on the step grid', () => {
    fc.assert(
      fc.property(
        fc.bigInt(1_000_000n, 10n ** 9n),
        fc.bigInt(0n, 100_000n),
        fc.bigInt(0n, 100_000n),
        (mid, b, s) => {
          const p = publishCustomerPrices(mid, asPpm(b), asPpm(s), 1000n);
          expect(p.customerBuyToman % 1000n).toBe(0n);
          expect(p.customerSellToman % 1000n).toBe(0n);
          expect(p.customerSellToman <= p.customerBuyToman).toBe(true);
        },
      ),
    );
  });

  it('rejects invalid inputs', () => {
    expect(() => publishCustomerPrices(0n, asPpm(0n), asPpm(0n), 1000n)).toThrow();
    expect(() => publishCustomerPrices(1000n, asPpm(0n), asPpm(1_000_000n), 1000n)).toThrow();
    expect(() => publishCustomerPrices(1000n, asPpm(0n), asPpm(0n), 0n)).toThrow();
  });
});
