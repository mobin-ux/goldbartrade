import { describe, expect, it } from 'vitest';
import {
  asPpm,
  asRial,
  feeCeilRial,
  rialToTomanCeil,
  rialToTomanFloor,
  tomanAmountToMilligrams,
  tomanToRial,
  to750EquivalentMg,
  asMilligram,
  roundPriceToStepToman,
} from './index.js';

describe('money', () => {
  it('converts toman and rial', () => {
    expect(tomanToRial(1n)).toBe(10n);
    expect(rialToTomanFloor(asRial(19n))).toBe(1n);
    expect([0n, 1n, 10n, 11n].map((r) => rialToTomanCeil(asRial(r)))).toEqual([0n, 1n, 1n, 2n]);
  });

  it('floors gold weight from toman amount', () => {
    // 24_593_000 Toman/g → 8_000 mg for 196_744_000 Toman value? designs use grams.
    // 8.000 g at 24_593_000 T/g = 196_744_000 Toman
    const mg = tomanAmountToMilligrams(196_744_000n, 24_593_000n);
    expect(mg).toBe(8000n);
  });

  it('ceils fee in rial (golden sell commission 0.5%)', () => {
    const valueIrr = asRial(1_967_440_000n);
    const fee = feeCeilRial(valueIrr, asPpm(5_000n));
    expect(fee).toBe(9_837_200n);
  });

  it('computes 750-equivalent weight floored', () => {
    expect(to750EquivalentMg(asMilligram(1000n), 750n)).toBe(1000n);
    expect(to750EquivalentMg(asMilligram(1000n), 740n)).toBe(986n);
  });

  it('rounds prices to step', () => {
    expect(roundPriceToStepToman(24_593_499n, 1000n, 'down')).toBe(24_593_000n);
    expect(roundPriceToStepToman(24_593_001n, 1000n, 'up')).toBe(24_594_000n);
  });
});
