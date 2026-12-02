import { describe, expect, it } from 'vitest';
import { freeLiquidity, segregationExcess, segregationGap, segregationShortfall, sweepableExcess, type CashPosition } from './cash-position.js';

const pos = (over: Partial<CashPosition> = {}): CashPosition => ({
  customerFundsBank: 1_000n,
  operatingBank: 5_000n,
  customerLiabilities: 1_000n,
  counterpartyCashPayable: 0n,
  ...over,
});

describe('cash position (P5-1)', () => {
  it('balanced: no gap, free liquidity is the operating balance', () => {
    expect(segregationGap(pos())).toBe(0n);
    expect(segregationShortfall(pos())).toBe(0n);
    expect(segregationExcess(pos())).toBe(0n);
    expect(freeLiquidity(pos())).toBe(5_000n);
  });

  it('after customer buys (excess): excess is not free cash until it is swept', () => {
    const p = pos({ customerLiabilities: 700n });
    expect(segregationGap(p)).toBe(300n);
    expect(segregationExcess(p)).toBe(300n);
    expect(freeLiquidity(p)).toBe(5_000n);
  });

  it('after customer sells (shortfall): the operating account owes it', () => {
    const p = pos({ customerLiabilities: 1_400n });
    expect(segregationGap(p)).toBe(-400n);
    expect(segregationShortfall(p)).toBe(400n);
    expect(freeLiquidity(p)).toBe(4_600n);
  });

  it('hedge cash still payable reduces free liquidity', () => {
    expect(freeLiquidity(pos({ counterpartyCashPayable: 1_200n }))).toBe(3_800n);
  });

  it('free liquidity can go negative (the SELL gate then always fails)', () => {
    expect(freeLiquidity(pos({ operatingBank: 100n, customerLiabilities: 1_500n }))).toBe(-400n);
  });

  it('sweepable excess subtracts promised sweeps and never goes negative', () => {
    const p = pos({ customerLiabilities: 700n });
    expect(sweepableExcess(p, 0n)).toBe(300n);
    expect(sweepableExcess(p, 200n)).toBe(100n);
    expect(sweepableExcess(p, 500n)).toBe(0n);
    expect(sweepableExcess(pos({ customerLiabilities: 1_400n }), 0n)).toBe(0n);
  });
});
