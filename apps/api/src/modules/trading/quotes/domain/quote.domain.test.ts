import { asPpm, publishCustomerPrices } from '@sharghi/money';
import { describe, expect, it } from 'vitest';
import {
  computeQuoteAmounts,
  lockedPriceToman,
  meetsMinimums,
  QuoteInputError,
  quoteHumanCode,
  quoteStatusAt,
} from './quote.domain.js';

const FEE = 5000n;
/** Published from mid 24,700,000 with ±0.2%: buy 24,749,000 / sell 24,651,000. */
const GOLD = { midToman: 24_700_000n, buySpreadPpm: 2000n, sellSpreadPpm: 2000n, customerBuyToman: 24_749_000n, customerSellToman: 24_651_000n };
const COIN = { midToman: 85_000_000n, buySpreadPpm: 10_000n, sellSpreadPpm: 10_000n, customerBuyToman: 85_900_000n, customerSellToman: 84_200_000n };

describe('lockedPriceToman', () => {
  it('is the published side price when there is no calendar extra', () => {
    expect(lockedPriceToman(GOLD, 'BUY', 0n, 1000n)).toBe(24_749_000n);
    expect(lockedPriceToman(GOLD, 'SELL', 0n, 1000n)).toBe(24_651_000n);
  });

  it('adds the calendar extra to the quoted side spread only, rounding once', () => {
    // Friday +0.2%: buy = mid × 1.004 -> 24,798,800 -> 24,799,000; sell = mid × 0.996 -> 24,601,200 -> 24,601,000
    expect(lockedPriceToman(GOLD, 'BUY', 2000n, 1000n)).toBe(24_799_000n);
    expect(lockedPriceToman(GOLD, 'SELL', 2000n, 1000n)).toBe(24_601_000n);
    const expected = publishCustomerPrices(COIN.midToman, asPpm(12_000n), asPpm(10_000n), 100_000n);
    expect(lockedPriceToman(COIN, 'BUY', 2000n, 100_000n)).toBe(expected.customerBuyToman);
  });

  it('refuses an extra that pushes the sell spread to 100%', () => {
    expect(() => lockedPriceToman(GOLD, 'SELL', 998_000n, 1000n)).toThrow(QuoteInputError);
    expect(() => lockedPriceToman(GOLD, 'BUY', -1n, 1000n)).toThrow(QuoteInputError);
  });
});

describe('computeQuoteAmounts', () => {
  it('BUY gold by Toman', () => {
    const q = computeQuoteAmounts({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'TOMAN', amountToman: 10_000_000n }, 24_749_000n, FEE);
    expect(q).toMatchObject({ quantity: 402n, grossIrr: 99_500_000n, feeIrr: 500_000n, totalIrr: 100_000_000n });
  });

  it('BUY gold by quantity', () => {
    const q = computeQuoteAmounts({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: 1000n }, 24_749_000n, FEE);
    expect(q).toMatchObject({ quantity: 1000n, grossIrr: 247_490_000n, feeIrr: 1_237_450n, totalIrr: 248_727_450n });
  });

  it('BUY coin by Toman and by quantity', () => {
    const byToman = computeQuoteAmounts({ instrument: 'EMAMI_COIN', side: 'BUY', inputMode: 'TOMAN', amountToman: 200_000_000n }, 85_900_000n, FEE);
    // two coins with their fee, not the whole 200,000,000 Toman typed (P3-21)
    expect(byToman).toMatchObject({ quantity: 2n, grossIrr: 1_718_000_000n, feeIrr: 8_590_000n, totalIrr: 1_726_590_000n });
    const byQty = computeQuoteAmounts({ instrument: 'EMAMI_COIN', side: 'BUY', inputMode: 'QUANTITY', quantity: 2n }, 85_900_000n, FEE);
    expect(byQty).toMatchObject({ quantity: 2n, grossIrr: 1_718_000_000n, feeIrr: 8_590_000n, totalIrr: 1_726_590_000n });
  });

  it('SELL gold and coin by quantity (net of fee)', () => {
    const gold = computeQuoteAmounts({ instrument: 'GOLD_750', side: 'SELL', inputMode: 'QUANTITY', quantity: 1000n }, 24_651_000n, FEE);
    expect(gold).toMatchObject({ grossIrr: 246_510_000n, feeIrr: 1_232_550n, totalIrr: 245_277_450n });
    const coin = computeQuoteAmounts({ instrument: 'EMAMI_COIN', side: 'SELL', inputMode: 'QUANTITY', quantity: 1n }, 84_200_000n, FEE);
    expect(coin).toMatchObject({ grossIrr: 842_000_000n, feeIrr: 4_210_000n, totalIrr: 837_790_000n });
  });

  it('refuses SELL by Toman and non-positive inputs', () => {
    expect(() => computeQuoteAmounts({ instrument: 'GOLD_750', side: 'SELL', inputMode: 'TOMAN', amountToman: 1_000_000n }, 24_651_000n, FEE)).toThrow(
      QuoteInputError,
    );
    expect(() => computeQuoteAmounts({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: 0n }, 24_749_000n, FEE)).toThrow(QuoteInputError);
    expect(() => computeQuoteAmounts({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'TOMAN', amountToman: 0n }, 24_749_000n, FEE)).toThrow(QuoteInputError);
  });
});

describe('meetsMinimums', () => {
  const gold = (mg: bigint) => computeQuoteAmounts({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: mg }, 24_749_000n, FEE);

  it('requires both the instrument minimum and the minimum notional', () => {
    // 100 mg = 2,474,900 T notional
    expect(meetsMinimums(gold(100n), 100n, 100_000n)).toBe(true);
    expect(meetsMinimums(gold(99n), 100n, 100_000n)).toBe(false);
    expect(meetsMinimums(gold(100n), 100n, 2_474_901n)).toBe(false);
    expect(meetsMinimums(gold(100n), 100n, 2_474_900n)).toBe(true);
  });

  it('rejects a Toman amount too small to buy anything', () => {
    const coin = computeQuoteAmounts({ instrument: 'EMAMI_COIN', side: 'BUY', inputMode: 'TOMAN', amountToman: 50_000_000n }, 85_900_000n, FEE);
    expect(coin.quantity).toBe(0n);
    expect(meetsMinimums(coin, 1n, 100_000n)).toBe(false);
  });
});

describe('quote status and code', () => {
  const expiresAt = new Date('2026-11-23T10:00:30Z');

  it('is ISSUED until expires_at, then EXPIRED; CONSUMED wins', () => {
    expect(quoteStatusAt({ consumedOrderId: null, expiresAt }, new Date('2026-11-23T10:00:29.999Z'))).toBe('ISSUED');
    expect(quoteStatusAt({ consumedOrderId: null, expiresAt }, expiresAt)).toBe('EXPIRED');
    expect(quoteStatusAt({ consumedOrderId: 'o', expiresAt }, new Date('2026-11-23T10:00:00Z'))).toBe('CONSUMED');
  });

  it('builds Q- codes from the random tail of the id', () => {
    expect(quoteHumanCode('01938a4e-7c3b-7d2e-9f1a-0b2c3d4e5f60')).toBe('Q-0B2C3D4E5F60');
  });
});
