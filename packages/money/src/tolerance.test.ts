import { describe, expect, it } from 'vitest';
import { adverseMovePpm, asPpm, exceedsTolerance, isPriceSpike } from './index.js';

describe('price tolerance', () => {
  const tol = asPpm(5500n);

  it('BUY is adverse when the mid rises, SELL when it falls', () => {
    expect(adverseMovePpm('BUY', 1_000_000n, 1_006_000n)).toBe(6000n);
    expect(adverseMovePpm('SELL', 1_000_000n, 1_006_000n)).toBe(-6000n);
    expect(adverseMovePpm('SELL', 1_000_000n, 994_000n)).toBe(6000n);
  });

  it('is exact at the boundary', () => {
    expect(exceedsTolerance('BUY', 1_000_000n, 1_005_500n, tol)).toBe(false);
    expect(exceedsTolerance('BUY', 1_000_000n, 1_005_501n, tol)).toBe(true);
    expect(exceedsTolerance('SELL', 1_000_000n, 994_500n, tol)).toBe(false);
    expect(exceedsTolerance('SELL', 1_000_000n, 994_499n, tol)).toBe(true);
    // a favourable move never exceeds
    expect(exceedsTolerance('BUY', 1_000_000n, 900_000n, tol)).toBe(false);
  });

  it('truncates the display value toward zero', () => {
    expect(adverseMovePpm('BUY', 24_700_000n, 24_700_001n)).toBe(0n);
    expect(adverseMovePpm('BUY', 3n, 4n)).toBe(333_333n);
  });

  it('rejects non-positive mids', () => {
    expect(() => adverseMovePpm('BUY', 0n, 1n)).toThrow();
    expect(() => exceedsTolerance('SELL', 1n, 0n, tol)).toThrow();
  });
});

describe('feed spike filter (brief §8)', () => {
  const spike = asPpm(15_000n); // 1.5%

  it('flags a move larger than the limit in either direction, exactly at the boundary', () => {
    expect(isPriceSpike(1_000_000n, 1_015_000n, spike)).toBe(false);
    expect(isPriceSpike(1_000_000n, 1_015_001n, spike)).toBe(true);
    expect(isPriceSpike(1_000_000n, 985_000n, spike)).toBe(false);
    expect(isPriceSpike(1_000_000n, 984_999n, spike)).toBe(true);
    expect(isPriceSpike(24_700_000n, 24_700_000n, spike)).toBe(false);
  });

  it('rejects non-positive mids', () => {
    expect(() => isPriceSpike(0n, 1n, spike)).toThrow();
    expect(() => isPriceSpike(1n, -1n, spike)).toThrow();
  });
});
