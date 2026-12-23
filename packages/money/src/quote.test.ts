import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { asPpm, asRial, computeBuyByQuantity, computeBuyByToman, computeSell, feeTomanDisplayFromRial } from './index.js';

const FEE = asPpm(5000n);

describe('feeTomanDisplayFromRial', () => {
  it('rounds up to a whole Toman', () => {
    expect(feeTomanDisplayFromRial(asRial(0n))).toBe(0n);
    expect(feeTomanDisplayFromRial(asRial(1n))).toBe(1n);
    expect(feeTomanDisplayFromRial(asRial(10n))).toBe(1n);
    expect(feeTomanDisplayFromRial(asRial(11n))).toBe(2n);
    expect(feeTomanDisplayFromRial(asRial(6173n))).toBe(618n);
  });
});

describe('computeBuyByToman', () => {
  it('gold: fee on the paid amount, mg floored from what is left', () => {
    // 10,000,000 T -> fee 500,000 R (50,000 T); 9,950,000 T / 24,749,000 T/g = 402.03 mg
    const q = computeBuyByToman({ payToman: 10_000_000n, priceTomanPerUnit: 24_749_000n, feePpm: FEE, unit: 'GOLD' });
    expect(q).toEqual({ quantity: 402n, grossIrr: 99_500_000n, feeIrr: 500_000n, totalIrr: 100_000_000n, feeTomanDisplay: 50_000n });
  });

  it('gold: a fractional-Toman fee is shown rounded up and taken off before the quantity', () => {
    // 1,234,570 R × 0.5% = 6,172.85 -> 6,173 R; shown 618 T; (123,457 − 618) T -> 4 mg
    const q = computeBuyByToman({ payToman: 123_457n, priceTomanPerUnit: 24_749_000n, feePpm: FEE, unit: 'GOLD' });
    expect(q).toEqual({ quantity: 4n, grossIrr: 1_228_397n, feeIrr: 6_173n, totalIrr: 1_234_570n, feeTomanDisplay: 618n });
  });

  it('coin: whole coins only', () => {
    // 200,000,000 T buys 2 coins; the customer pays for 2 coins and their fee, not all of it (P3-21)
    const q = computeBuyByToman({ payToman: 200_000_000n, priceTomanPerUnit: 85_900_000n, feePpm: FEE, unit: 'COIN' });
    expect(q).toEqual({ quantity: 2n, grossIrr: 1_718_000_000n, feeIrr: 8_590_000n, totalIrr: 1_726_590_000n, feeTomanDisplay: 859_000n });
    expect(q).toEqual(computeBuyByQuantity({ quantity: 2n, priceTomanPerUnit: 85_900_000n, feePpm: FEE, unit: 'COIN' }));
    // exactly the cost of two coins with fee still buys two; one Toman less buys one
    const exact = { priceTomanPerUnit: 85_900_000n, feePpm: FEE, unit: 'COIN' as const };
    expect(computeBuyByToman({ payToman: 172_659_000n, ...exact }).quantity).toBe(2n);
    expect(computeBuyByToman({ payToman: 172_658_999n, ...exact }).quantity).toBe(1n);
  });

  it('may yield zero quantity (callers enforce the minimum)', () => {
    expect(computeBuyByToman({ payToman: 50_000_000n, priceTomanPerUnit: 85_900_000n, feePpm: FEE, unit: 'COIN' })).toEqual({
      quantity: 0n,
      grossIrr: 0n,
      feeIrr: 0n,
      totalIrr: 0n,
      feeTomanDisplay: 0n,
    });
  });

  it('with no fee the whole amount is notional', () => {
    const q = computeBuyByToman({ payToman: 24_749_000n, priceTomanPerUnit: 24_749_000n, feePpm: asPpm(0n), unit: 'GOLD' });
    expect(q).toEqual({ quantity: 1000n, grossIrr: 247_490_000n, feeIrr: 0n, totalIrr: 247_490_000n, feeTomanDisplay: 0n });
  });

  it('rejects non-positive amounts and prices, and a fee of 100% or more', () => {
    const base = { payToman: 1_000_000n, priceTomanPerUnit: 24_749_000n, feePpm: FEE, unit: 'GOLD' as const };
    expect(() => computeBuyByToman({ ...base, payToman: 0n })).toThrow();
    expect(() => computeBuyByToman({ ...base, payToman: -1n })).toThrow();
    expect(() => computeBuyByToman({ ...base, priceTomanPerUnit: 0n })).toThrow();
    expect(() => computeBuyByToman({ ...base, feePpm: 1_000_000n as typeof FEE })).toThrow();
  });

  it('gold: total = gross + fee; the quantity is the largest affordable after the shown fee', () => {
    fc.assert(
      fc.property(
        fc.bigInt(1n, 10n ** 11n),
        fc.bigInt(1_000n, 10n ** 9n),
        fc.bigInt(0n, 100_000n),
        (pay, price, ppm) => {
          const q = computeBuyByToman({ payToman: pay, priceTomanPerUnit: price, feePpm: asPpm(ppm), unit: 'GOLD' });
          expect(q.totalIrr).toBe(pay * 10n);
          expect(q.grossIrr + q.feeIrr).toBe(q.totalIrr);
          expect(q.feeTomanDisplay * 10n >= q.feeIrr).toBe(true);
          const net = pay - q.feeTomanDisplay;
          // cost(qty) ≤ net < cost(qty + 1), compared in Toman × 1000 (mg per gram)
          expect(q.quantity * price <= net * 1000n).toBe(true);
          expect((q.quantity + 1n) * price > net * 1000n).toBe(true);
        },
      ),
    );
  });

  it('coins: never more than typed, never more than the coins cost, and not one coin fewer than affordable', () => {
    fc.assert(
      fc.property(fc.bigInt(1n, 10n ** 11n), fc.bigInt(1_000_000n, 10n ** 9n), fc.bigInt(0n, 100_000n), (pay, price, ppm) => {
        const base = { priceTomanPerUnit: price, feePpm: asPpm(ppm), unit: 'COIN' as const };
        const q = computeBuyByToman({ payToman: pay, ...base });
        expect(q.totalIrr <= pay * 10n).toBe(true);
        expect(q.grossIrr).toBe(q.quantity * price * 10n);
        expect(q.grossIrr + q.feeIrr).toBe(q.totalIrr);
        expect(computeBuyByQuantity({ quantity: q.quantity + 1n, ...base }).totalIrr > pay * 10n).toBe(true);
      }),
    );
  });
});

describe('computeBuyByQuantity', () => {
  it('gold: gross = mg × price / 1000, fee ceil, total = gross + fee', () => {
    const q = computeBuyByQuantity({ quantity: 1000n, priceTomanPerUnit: 24_749_000n, feePpm: FEE, unit: 'GOLD' });
    expect(q).toEqual({ quantity: 1000n, grossIrr: 247_490_000n, feeIrr: 1_237_450n, totalIrr: 248_727_450n, feeTomanDisplay: 123_745n });
  });

  it('gold: a price off the step rounds the notional up to 1 Rial', () => {
    // 1 mg × 24,749,001 T/g = 24,749.001 T = 247,490.01 R -> 247,491 R
    const q = computeBuyByQuantity({ quantity: 1n, priceTomanPerUnit: 24_749_001n, feePpm: FEE, unit: 'GOLD' });
    expect(q.grossIrr).toBe(247_491n);
    expect(q.feeIrr).toBe(1_238n);
    expect(q.totalIrr).toBe(248_729n);
  });

  it('coin', () => {
    const q = computeBuyByQuantity({ quantity: 2n, priceTomanPerUnit: 85_900_000n, feePpm: FEE, unit: 'COIN' });
    expect(q).toEqual({ quantity: 2n, grossIrr: 1_718_000_000n, feeIrr: 8_590_000n, totalIrr: 1_726_590_000n, feeTomanDisplay: 859_000n });
  });

  it('rejects a non-positive quantity', () => {
    expect(() => computeBuyByQuantity({ quantity: 0n, priceTomanPerUnit: 1000n, feePpm: FEE, unit: 'GOLD' })).toThrow();
    expect(() => computeBuyByQuantity({ quantity: -5n, priceTomanPerUnit: 1000n, feePpm: FEE, unit: 'COIN' })).toThrow();
    expect(() => computeBuyByQuantity({ quantity: 1n, priceTomanPerUnit: 0n, feePpm: FEE, unit: 'COIN' })).toThrow();
  });

  it('never undercharges: gross ≥ exact notional and fee ≥ exact fee', () => {
    fc.assert(
      fc.property(fc.bigInt(1n, 10n ** 7n), fc.bigInt(1n, 10n ** 9n), fc.bigInt(0n, 100_000n), (mg, price, ppm) => {
        const q = computeBuyByQuantity({ quantity: mg, priceTomanPerUnit: price, feePpm: asPpm(ppm), unit: 'GOLD' });
        expect(q.grossIrr * 1000n >= mg * price * 10n).toBe(true);
        expect((q.grossIrr - 1n) * 1000n < mg * price * 10n).toBe(true);
        expect(q.feeIrr * 1_000_000n >= q.grossIrr * ppm).toBe(true);
        expect(q.totalIrr).toBe(q.grossIrr + q.feeIrr);
      }),
    );
  });
});

describe('computeSell', () => {
  it('gold: net = gross − fee', () => {
    const q = computeSell({ quantity: 1000n, priceTomanPerUnit: 24_651_000n, feePpm: FEE, unit: 'GOLD' });
    expect(q).toEqual({ quantity: 1000n, grossIrr: 246_510_000n, feeIrr: 1_232_550n, totalIrr: 245_277_450n, feeTomanDisplay: 123_255n });
  });

  it('gold: a price off the step rounds the notional down to 1 Rial', () => {
    const q = computeSell({ quantity: 1n, priceTomanPerUnit: 24_749_001n, feePpm: FEE, unit: 'GOLD' });
    expect(q.grossIrr).toBe(247_490n);
    expect(q.feeIrr).toBe(1_238n);
    expect(q.totalIrr).toBe(246_252n);
  });

  it('coin', () => {
    const q = computeSell({ quantity: 1n, priceTomanPerUnit: 84_200_000n, feePpm: FEE, unit: 'COIN' });
    expect(q).toEqual({ quantity: 1n, grossIrr: 842_000_000n, feeIrr: 4_210_000n, totalIrr: 837_790_000n, feeTomanDisplay: 421_000n });
  });

  it('rejects a non-positive quantity', () => {
    expect(() => computeSell({ quantity: 0n, priceTomanPerUnit: 1000n, feePpm: FEE, unit: 'GOLD' })).toThrow();
  });

  it('never overpays: gross ≤ exact notional, net + fee = gross, net ≥ 0', () => {
    fc.assert(
      fc.property(
        fc.bigInt(1n, 10n ** 7n),
        fc.bigInt(1n, 10n ** 9n),
        fc.bigInt(0n, 999_999n),
        fc.constantFrom('GOLD' as const, 'COIN' as const),
        (qty, price, ppm, unit) => {
          const q = computeSell({ quantity: qty, priceTomanPerUnit: price, feePpm: asPpm(ppm), unit });
          const exactTimes1000 = qty * price * 10n * (unit === 'GOLD' ? 1n : 1000n);
          expect(q.grossIrr * 1000n <= exactTimes1000).toBe(true);
          expect(q.totalIrr + q.feeIrr).toBe(q.grossIrr);
          expect(q.totalIrr >= 0n).toBe(true);
        },
      ),
    );
  });
});
