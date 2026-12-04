import { describe, expect, it } from 'vitest';
import { averageCostToman, proRataRial, valueAtMidRial } from './index.js';

describe('weighted average cost helpers (P5-12)', () => {
  it('releases a share of a cost basis, half away from zero, keeping its sign', () => {
    expect(proRataRial(100n, 1n, 3n)).toBe(33n);
    expect(proRataRial(100n, 2n, 3n)).toBe(67n);
    expect(proRataRial(-100n, 2n, 3n)).toBe(-67n);
    expect(proRataRial(5n, 1n, 2n)).toBe(3n);
    expect(proRataRial(-5n, 1n, 2n)).toBe(-3n);
    expect(proRataRial(100n, 3n, 3n)).toBe(100n);
    expect(() => proRataRial(100n, 4n, 3n)).toThrow();
    expect(() => proRataRial(100n, 1n, 0n)).toThrow();
  });

  it('values a signed quantity at the mid', () => {
    // 1,500 mg at 24,717,000 Toman/g = 370,755,000 IRR
    expect(valueAtMidRial(1_500n, 24_717_000n, 'GOLD')).toBe(370_755_000n);
    expect(valueAtMidRial(-1_500n, 24_717_000n, 'GOLD')).toBe(-370_755_000n);
    // 1 mg at 1,234 Toman/g = 12.34 IRR → 12
    expect(valueAtMidRial(1n, 1_234n, 'GOLD')).toBe(12n);
    expect(valueAtMidRial(2n, 253_350_000n, 'COIN')).toBe(5_067_000_000n);
  });

  it('states the average cost per gram or per coin, none when flat', () => {
    // 370,755,000 IRR for 1,500 mg → 24,717,000 Toman/g
    expect(averageCostToman(370_755_000n, 1_500n, 'GOLD')).toBe(24_717_000n);
    expect(averageCostToman(-370_755_000n, -1_500n, 'GOLD')).toBe(24_717_000n);
    expect(averageCostToman(5_067_000_000n, 2n, 'COIN')).toBe(253_350_000n);
    expect(averageCostToman(10n, 0n, 'GOLD')).toBeNull();
  });
});
