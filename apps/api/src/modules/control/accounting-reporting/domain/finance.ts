import { customerSpreadRial, hedgeImprovementRial, rialToGoldEquivalentMg, type QuoteUnit } from '@sharghi/money';
import type { LedgerUnit } from '../../../../db/types.js';

/**
 * The finance figures of a period (P5-11, P5-28), from facts the service reads. Integer Rial and mg
 * throughout; rounding happens only in `@sharghi/money`.
 */
export interface CompletedOrder {
  side: 'BUY' | 'SELL';
  unit: LedgerUnit;
  quantity: bigint;
  notionalIrr: bigint;
  referenceMidToman: bigint;
}

export interface HedgeTrade {
  side: 'BUY' | 'SELL';
  unit: LedgerUnit;
  quantity: bigint;
  notionalIrr: bigint;
  feeIrr: bigint;
  referenceMidToman: bigint | null;
}

export interface FinanceTotals {
  spreadIrr: bigint;
  counterpartyImprovementIrr: bigint;
  counterpartyFeesIrr: bigint;
  hedgesWithoutMid: number;
  netBeforeTaxIrr: bigint;
  goldEquivalentMg: bigint | null;
}

export function quoteUnitOf(unit: LedgerUnit): QuoteUnit {
  if (unit === 'IRR') throw new RangeError('a trade is in metal');
  return unit === 'XAU750_MG' ? 'GOLD' : 'COIN';
}

export function financeTotals(f: {
  orders: readonly CompletedOrder[];
  hedges: readonly HedgeTrade[];
  commissionIrr: bigint;
  /** `delivery_fee_revenue` credited in the period, net of refunds (P6-2). */
  deliveryFeesIrr?: bigint;
  expensesIrr: bigint;
  /** The gold mid at the period end, Toman per gram; null when none was published. */
  goldMidToman: bigint | null;
}): FinanceTotals {
  let spread = 0n;
  for (const o of f.orders) spread += customerSpreadRial(o.side, o.notionalIrr, o.quantity, o.referenceMidToman, quoteUnitOf(o.unit));
  let improvement = 0n;
  let fees = 0n;
  let withoutMid = 0;
  for (const h of f.hedges) {
    fees += h.feeIrr;
    if (h.referenceMidToman === null) {
      withoutMid += 1;
      continue;
    }
    improvement += hedgeImprovementRial(h.side, h.notionalIrr, h.quantity, h.referenceMidToman, quoteUnitOf(h.unit));
  }
  const net = spread + f.commissionIrr + (f.deliveryFeesIrr ?? 0n) + improvement - f.expensesIrr;
  return {
    spreadIrr: spread,
    counterpartyImprovementIrr: improvement,
    counterpartyFeesIrr: fees,
    hedgesWithoutMid: withoutMid,
    netBeforeTaxIrr: net,
    goldEquivalentMg: f.goldMidToman === null ? null : rialToGoldEquivalentMg(net, f.goldMidToman),
  };
}
