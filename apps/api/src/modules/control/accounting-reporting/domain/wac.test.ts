import { describe, expect, it } from 'vitest';
import { applyWacEvent, replayWac, type WacEvent } from './wac.js';

const D = (day: number): Date => new Date(Date.UTC(2026, 0, day));
let n = 0n;
const ev = (day: number, kind: WacEvent['kind'], quantity: bigint, valueIrr: bigint, unit: WacEvent['unit'] = 'XAU750_MG'): WacEvent => {
  n += 1n;
  return { number: n, at: D(day), unit, kind, quantity, valueIrr };
};

describe('weighted average cost replay (P5-12)', () => {
  it('replays a fixed history: buys average, sales realise against the average', () => {
    const events = [
      // owners bring 10 g valued at 2,000,000 IRR/g
      ev(1, 'CAPITAL', 10_000n, 20_000_000n),
      // bought 10 g from a customer for 22,000,000 IRR → 20 g at 42,000,000
      ev(2, 'TRADE', 10_000n, 22_000_000n),
      // sold 5 g to a customer for 12,000,000 IRR: releases 10,500,000, realises 1,500,000
      ev(3, 'TRADE', -5_000n, -12_000_000n),
      // a delivery 100 mg heavy: free metal lowers the average
      ev(4, 'WEIGHT', 100n, 0n),
      // sold 15,100 mg (all of it) for 33,000,000: releases 31,500,000, realises 1,500,000
      ev(5, 'TRADE', -15_100n, -33_000_000n),
      // coins never mix with gold
      ev(5, 'TRADE', 2n, 5_000_000_000n, 'EMAMI_PC'),
    ];
    const r = replayWac(events, D(3), D(5));
    expect(r.XAU750_MG).toEqual({ quantity: 0n, basisIrr: 0n, realisedIrr: 1_500_000n, realisedToDateIrr: 3_000_000n, events: 5 });
    expect(r.EMAMI_PC).toMatchObject({ quantity: 2n, basisIrr: 5_000_000_000n, realisedToDateIrr: 0n });
  });

  it('never realises a result on owners’ metal leaving', () => {
    const s = applyWacEvent({ quantity: 4_000n, basisIrr: 9_000_000n }, ev(1, 'CAPITAL', -1_000n, 0n));
    expect(s).toEqual({ quantity: 3_000n, basisIrr: 6_750_000n, realisedIrr: 0n });
  });

  it('a short position averages what it was paid, and a buy that crosses zero opens the rest at its price', () => {
    // sold 2 g it did not hold for 5,000,000; then 2 g more for 4,000,000
    let p = applyWacEvent({ quantity: 0n, basisIrr: 0n }, ev(1, 'TRADE', -2_000n, -5_000_000n));
    p = applyWacEvent(p, ev(1, 'TRADE', -2_000n, -4_000_000n));
    expect(p).toEqual({ quantity: -4_000n, basisIrr: -9_000_000n, realisedIrr: 0n });
    // bought 6 g for 12,000,000: 4 g close the short at 8,000,000 (realises 1,000,000), 2 g open at 4,000,000
    const s = applyWacEvent(p, ev(2, 'TRADE', 6_000n, 12_000_000n));
    expect(s).toEqual({ quantity: 2_000n, basisIrr: 4_000_000n, realisedIrr: 1_000_000n });
  });

  it('rounds the released basis half away from zero and keeps the remainder in the basis', () => {
    // 3 mg cost 100 IRR; selling 1 mg for 40 releases 33 (realises 7), 67 stays
    const s = applyWacEvent({ quantity: 3n, basisIrr: 100n }, ev(1, 'TRADE', -1n, -40n));
    expect(s).toEqual({ quantity: 2n, basisIrr: 67n, realisedIrr: 7n });
  });

  it('counts Rial without metal as realised and refuses events out of order', () => {
    expect(applyWacEvent({ quantity: 1n, basisIrr: 10n }, ev(1, 'TRADE', 0n, -5n))).toEqual({ quantity: 1n, basisIrr: 10n, realisedIrr: 5n });
    const a = ev(1, 'TRADE', 1n, 1n);
    const b = ev(1, 'TRADE', 1n, 1n);
    expect(() => replayWac([b, a], D(1), D(2))).toThrow(RangeError);
  });
});
