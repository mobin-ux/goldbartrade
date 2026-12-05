import { describe, expect, it } from 'vitest';
import {
  changeHundredthsOfPercent,
  holdingsBreakdownToman,
  holdingsEstimateToman,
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
