import { describe, expect, it } from 'vitest';
import { changeHundredthsOfPercent, holdingsEstimateToman } from './index.js';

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
