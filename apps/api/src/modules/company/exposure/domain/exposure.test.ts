import { describe, expect, it } from 'vitest';
import { bandOpen, evaluateExposure, inBand } from './exposure.js';

describe('exposure domain', () => {
  it('bandOpen and inBand', () => {
    expect(bandOpen(187_205n, 150_000n)).toBe(37_205n);
    expect(inBand(187_205n, 150_000n, 20_000n)).toBe(false);
    expect(inBand(160_000n, 150_000n, 20_000n)).toBe(true);
  });

  it('breaches on gold band or hedge limits', () => {
    const okLimits = {
      openLong: 0n,
      openShort: 0n,
      openExposureToman: 0n,
      maxOpenAgeHours: 0,
      maxLong: 60_000n,
      maxShort: 60_000n,
      maxExposureToman: 1_500_000_000n,
      maxOpenHours: 4,
    };
    expect(
      evaluateExposure(
        { economicNet: 187_205n, target: 150_000n, band: 20_000n },
        { economicNet: 13n, target: 10n, band: 5n },
        okLimits,
      ),
    ).toMatchObject({ breached: true, reasons: ['GOLD_BAND'], goldInBand: false, coinsInBand: true });

    expect(
      evaluateExposure(
        { economicNet: 150_000n, target: 150_000n, band: 20_000n },
        { economicNet: 10n, target: 10n, band: 5n },
        { ...okLimits, openLong: 70_000n },
      ),
    ).toMatchObject({ breached: true, reasons: ['MAX_LONG'] });
  });
});
