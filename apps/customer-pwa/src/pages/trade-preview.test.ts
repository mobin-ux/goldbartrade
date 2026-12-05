import { describe, expect, it } from 'vitest';
import { convertRaw, maxCoins, minimumToman, previewForm, shareOfGold, type Holdings, type Terms } from './trade-preview.js';

// Figures from the BuyGold.dc.html family of boards.
const GOLD_BUY: Terms = { priceToman: 24_841_000n, feePpm: 5000n, minQuantity: 100n, minNotionalToman: 100_000n };
const GOLD_SELL: Terms = { ...GOLD_BUY, priceToman: 24_593_000n };
const COIN_BUY: Terms = { priceToman: 254_600_000n, feePpm: 5000n, minQuantity: 1n, minNotionalToman: 100_000n };
const HOLDINGS: Holdings = { cashIrr: 2_864_058_000n, goldMg: 6200n, coins: 1n };

describe('order form preview', () => {
  it('BUY gold by Toman: 10,000,000 → fee 50,000 and 0.400 g, sent as a TOMAN quote', () => {
    const p = previewForm({ side: 'BUY', instrument: 'GOLD_750', unit: 'toman', raw: '10000000', coins: 0n }, GOLD_BUY, HOLDINGS);
    expect(p.error).toBeNull();
    expect(p.amounts?.quantity).toBe(400n);
    expect(p.amounts?.feeTomanDisplay).toBe(50_000n);
    expect(p.amounts?.totalIrr).toBe(100_000_000n);
    expect(p.request).toEqual({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'TOMAN', amountToman: '10000000' });
  });

  it('BUY beyond the cash wallet reports the shortfall and sends nothing', () => {
    const p = previewForm({ side: 'BUY', instrument: 'GOLD_750', unit: 'toman', raw: '300000000', coins: 0n }, GOLD_BUY, HOLDINGS);
    expect(p.error).toEqual({ kind: 'cash', shortIrr: 135_942_000n });
    expect(p.request).toBeNull();
  });

  it('below the minimum names the larger of the notional floor and the minimum quantity value', () => {
    const p = previewForm({ side: 'BUY', instrument: 'GOLD_750', unit: 'toman', raw: '50000', coins: 0n }, GOLD_BUY, HOLDINGS);
    expect(p.error).toEqual({ kind: 'min', minToman: 2_484_100n });
    expect(minimumToman('EMAMI_COIN', COIN_BUY)).toBe(254_600_000n);
  });

  it('BUY one coin: fee 1,273,000 and 255,873,000 in total', () => {
    const p = previewForm({ side: 'BUY', instrument: 'EMAMI_COIN', unit: 'toman', raw: '', coins: 1n }, COIN_BUY, HOLDINGS);
    expect(p.error).toBeNull();
    expect(p.amounts?.feeTomanDisplay).toBe(1_273_000n);
    expect(p.amounts?.totalIrr).toBe(2_558_730_000n);
    expect(p.request).toEqual({ instrument: 'EMAMI_COIN', side: 'BUY', inputMode: 'QUANTITY', quantity: '1' });
  });

  it('SELL 1.55 g: fee 190,596 and 37,928,554 received', () => {
    const p = previewForm({ side: 'SELL', instrument: 'GOLD_750', unit: 'gram', raw: '1.55', coins: 0n }, GOLD_SELL, HOLDINGS);
    expect(p.error).toBeNull();
    expect(p.amounts?.feeTomanDisplay).toBe(190_596n);
    expect(p.amounts!.totalIrr / 10n).toBe(37_928_554n);
    expect(p.request).toEqual({ instrument: 'GOLD_750', side: 'SELL', inputMode: 'QUANTITY', quantity: '1550' });
  });

  it('SELL entered in Toman is still sent by quantity', () => {
    const p = previewForm({ side: 'SELL', instrument: 'GOLD_750', unit: 'toman', raw: '38119150', coins: 0n }, GOLD_SELL, HOLDINGS);
    expect(p.request).toEqual({ instrument: 'GOLD_750', side: 'SELL', inputMode: 'QUANTITY', quantity: '1550' });
  });

  it('SELL more than held is refused', () => {
    const gold = previewForm({ side: 'SELL', instrument: 'GOLD_750', unit: 'gram', raw: '7', coins: 0n }, GOLD_SELL, HOLDINGS);
    expect(gold.error).toEqual({ kind: 'gold' });
    const coins = previewForm({ side: 'SELL', instrument: 'EMAMI_COIN', unit: 'toman', raw: '', coins: 2n }, { ...COIN_BUY, priceToman: 252_100_000n }, HOLDINGS);
    expect(coins.error).toEqual({ kind: 'coins' });
  });

  it('nothing entered is neither an error nor a request', () => {
    const p = previewForm({ side: 'BUY', instrument: 'GOLD_750', unit: 'toman', raw: '', coins: 0n }, GOLD_BUY, HOLDINGS);
    expect(p).toEqual({ entered: false, amounts: null, request: null, error: null });
  });
});

describe('order form helpers', () => {
  it('converts the amount box between Toman and grams, rounding down', () => {
    expect(convertRaw('10000000', 'toman', 24_841_000n)).toBe('0.402');
    expect(convertRaw('1.55', 'gram', 24_593_000n)).toBe('38119150');
    expect(convertRaw('', 'toman', 24_841_000n)).toBe('');
  });

  it('caps coins at what the cash wallet buys, fee included', () => {
    expect(maxCoins(HOLDINGS, COIN_BUY)).toBe(1n);
  });

  it('takes a share of the gold holding in whole mg', () => {
    expect(shareOfGold(6200n, 25n)).toBe(1550n);
    expect(shareOfGold(6201n, 50n)).toBe(3100n);
  });
});
