import { describe, expect, it } from 'vitest';
import { financeTotals } from './finance.js';

const MID = 24_717_000n;

describe('finance totals (P5-11, P5-28)', () => {
  it('adds spread, commission and improvement, less expenses, and measures the net in gold', () => {
    const totals = financeTotals({
      orders: [
        // 8 g bought at 24,841,000: 9,920,000 IRR over the mid
        { side: 'BUY', unit: 'XAU750_MG', quantity: 8_000n, notionalIrr: 1_987_280_000n, referenceMidToman: MID },
        // 1 coin sold to us at 252,100,000 against a 253,350,000 mid: 12,500,000 IRR
        { side: 'SELL', unit: 'EMAMI_PC', quantity: 1n, notionalIrr: 2_521_000_000n, referenceMidToman: 253_350_000n },
      ],
      hedges: [
        // 15 g bought 1,000 Toman/g under the mid, 0.1% fee
        { side: 'BUY', unit: 'XAU750_MG', quantity: 15_000n, notionalIrr: 3_707_400_000n, feeIrr: 3_707_400n, referenceMidToman: MID },
        { side: 'SELL', unit: 'XAU750_MG', quantity: 1_000n, notionalIrr: 247_000_000n, feeIrr: 247_000n, referenceMidToman: null },
      ],
      commissionIrr: 5_000_000n,
      expensesIrr: 2_000_000n,
      goldMidToman: MID,
    });
    expect(totals.spreadIrr).toBe(9_920_000n + 12_500_000n);
    expect(totals.counterpartyImprovementIrr).toBe(150_000n);
    expect(totals.counterpartyFeesIrr).toBe(3_954_400n);
    expect(totals.hedgesWithoutMid).toBe(1);
    expect(totals.netBeforeTaxIrr).toBe(22_420_000n + 5_000_000n + 150_000n - 2_000_000n);
    // 25,570,000 IRR at 24,717,000 Toman/g → 103 mg
    expect(totals.goldEquivalentMg).toBe(103n);
  });

  it('has no gold equivalent without a published mid, and a loss stays negative', () => {
    const totals = financeTotals({ orders: [], hedges: [], commissionIrr: 0n, expensesIrr: 10n, goldMidToman: null });
    expect(totals.netBeforeTaxIrr).toBe(-10n);
    expect(totals.goldEquivalentMg).toBeNull();
  });
});
