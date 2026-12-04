import { describe, expect, it } from 'vitest';
import { asPpm, computeBuyByQuantity, computeSell, customerSpreadRial, grossAtPrice, hedgeImprovementRial, rialToGoldEquivalentMg } from './index.js';

describe('finance figures (P5-11, P5-28)', () => {
  it('measures the customer spread exactly against the trade rounding', () => {
    // 8 g at 24,841,000 Toman locked vs a 24,717,000 mid: a customer BUY
    const buy = computeBuyByQuantity({ quantity: 8_000n, priceTomanPerUnit: 24_841_000n, feePpm: asPpm(0n), unit: 'GOLD' });
    expect(customerSpreadRial('BUY', buy.grossIrr, 8_000n, 24_717_000n, 'GOLD')).toBe(9_920_000n);
    const sell = computeSell({ quantity: 8_000n, priceTomanPerUnit: 24_593_000n, feePpm: asPpm(0n), unit: 'GOLD' });
    expect(customerSpreadRial('SELL', sell.grossIrr, 8_000n, 24_717_000n, 'GOLD')).toBe(9_920_000n);
  });

  it('is signed: a fill worse than the mid lowers income', () => {
    const buy = grossAtPrice('BUY', 1n, 100n, 'COIN');
    expect(customerSpreadRial('BUY', buy, 1n, 110n, 'COIN')).toBe(-100n);
  });

  it('mirrors the spread for counterparty improvement', () => {
    // buying 15 g from a counterparty 1,000 Toman/g under the mid improves by 150,000 IRR
    const notional = grossAtPrice('BUY', 15_000n, 24_716_000n, 'GOLD');
    expect(hedgeImprovementRial('BUY', notional, 15_000n, 24_717_000n, 'GOLD')).toBe(150_000n);
    const sold = grossAtPrice('SELL', 2n, 255_000_000n, 'COIN');
    expect(hedgeImprovementRial('SELL', sold, 2n, 254_000_000n, 'COIN')).toBe(20_000_000n);
  });

  it('converts a result to its gold equivalent, truncated toward zero', () => {
    // 2,208 million Toman at 24,700,000 Toman/g ≈ 89.392 g
    expect(rialToGoldEquivalentMg(22_080_000_000n, 24_700_000n)).toBe(89_392n);
    expect(rialToGoldEquivalentMg(-22_080_000_000n, 24_700_000n)).toBe(-89_392n);
    expect(() => rialToGoldEquivalentMg(1n, 0n)).toThrow();
  });
});
