import { describe, expect, it } from 'vitest';
import {
  asPpm,
  asRial,
  changeHundredthsOfPercent,
  computeBuyByQuantity,
  holdingsBreakdownToman,
  holdingsEstimateToman,
  maxBuyQuantity,
  quantityValueTomanFloor,
  wholePercent,
} from './index.js';

describe('customer display estimates', () => {
  it('reproduces the home board total (cash + 6.200 g + 1 coin at the buy prices)', () => {
    expect(
      holdingsEstimateToman({
        cashIrr: 2_864_058_000n,
        goldMg: 6_200n,
        coins: 1n,
        goldTomanPerGram: 24_841_000n,
        coinTomanPerCoin: 254_600_000n,
      }),
    ).toBe(695_020_000n);
  });

  it('floors each part (a part-Toman of cash or gold never rounds the total up)', () => {
    expect(
      holdingsEstimateToman({
        cashIrr: 19n,
        goldMg: 1n,
        coins: 0n,
        goldTomanPerGram: 999n,
        coinTomanPerCoin: 1n,
      }),
    ).toBe(1n);
  });

  it('refuses negative inputs', () => {
    expect(() =>
      holdingsEstimateToman({
        cashIrr: -1n,
        goldMg: 0n,
        coins: 0n,
        goldTomanPerGram: 1n,
        coinTomanPerCoin: 1n,
      }),
    ).toThrow();
  });

  it('measures a change against the earlier price, half away from zero', () => {
    expect(changeHundredthsOfPercent(24_841_000n, 202_000n)).toBe(82n);
    expect(changeHundredthsOfPercent(254_600_000n, -792_000n)).toBe(-31n);
    expect(changeHundredthsOfPercent(100n, 0n)).toBe(0n);
    expect(changeHundredthsOfPercent(100n, 100n)).toBeNull();
  });
});

describe('assets screen estimates', () => {
  it('splits the board total into cash, gold and coins', () => {
    expect(
      holdingsBreakdownToman({
        cashIrr: 2_864_058_000n,
        goldMg: 6_200n,
        coins: 1n,
        goldTomanPerGram: 24_841_000n,
        coinTomanPerCoin: 254_600_000n,
      }),
    ).toEqual({ cash: 286_405_800n, gold: 154_014_200n, coins: 254_600_000n, total: 695_020_000n });
  });

  it('gives the composition as whole percents, half away from zero', () => {
    expect(wholePercent(286_405_800n, 695_020_000n)).toBe(41n);
    expect(wholePercent(1n, 2n)).toBe(50n);
    expect(wholePercent(1n, 200n)).toBe(1n);
    expect(wholePercent(1n, 201n)).toBe(0n);
    expect(wholePercent(5n, 0n)).toBeNull();
  });
});

describe('order form helpers', () => {
  it('values a quantity in whole Toman, rounded down', () => {
    expect(quantityValueTomanFloor(1550n, 24_593_000n, 'GOLD')).toBe(38_119_150n);
    expect(quantityValueTomanFloor(1n, 24_593_999n, 'GOLD')).toBe(24_593n);
    expect(quantityValueTomanFloor(2n, 254_600_000n, 'COIN')).toBe(509_200_000n);
    expect(() => quantityValueTomanFloor(1n, 0n, 'GOLD')).toThrow();
  });

  it('finds the largest affordable BUY quantity, fee included', () => {
    const fee = asPpm(5000n);
    const cash = asRial(2_864_058_000n);
    expect(maxBuyQuantity(cash, 254_600_000n, fee, 'COIN')).toBe(1n);
    const mg = maxBuyQuantity(cash, 24_841_000n, fee, 'GOLD');
    expect(computeBuyByQuantity({ quantity: mg, priceTomanPerUnit: 24_841_000n, feePpm: fee, unit: 'GOLD' }).totalIrr <= cash).toBe(true);
    expect(computeBuyByQuantity({ quantity: mg + 1n, priceTomanPerUnit: 24_841_000n, feePpm: fee, unit: 'GOLD' }).totalIrr > cash).toBe(true);
    expect(maxBuyQuantity(asRial(0n), 254_600_000n, fee, 'COIN')).toBe(0n);
    expect(maxBuyQuantity(asRial(100n), 254_600_000n, fee, 'COIN')).toBe(0n);
  });
});
