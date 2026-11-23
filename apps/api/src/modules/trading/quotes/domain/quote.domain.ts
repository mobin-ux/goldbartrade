import {
  asPpm,
  computeBuyByQuantity,
  computeBuyByToman,
  computeSell,
  publishCustomerPrices,
  tomanToRial,
  type QuoteAmounts,
  type QuoteUnit,
} from '@sharghi/money';
import type { InstrumentCode, TradeSide } from '../../../../db/types.js';

export type QuoteRequest =
  | { instrument: InstrumentCode; side: TradeSide; inputMode: 'TOMAN'; amountToman: bigint }
  | { instrument: InstrumentCode; side: TradeSide; inputMode: 'QUANTITY'; quantity: bigint };

export interface PublishedInputs {
  midToman: bigint;
  buySpreadPpm: bigint;
  sellSpreadPpm: bigint;
  customerBuyToman: bigint;
  customerSellToman: bigint;
}

export class QuoteInputError extends Error {}

export function quoteUnitOf(instrument: InstrumentCode): QuoteUnit {
  return instrument === 'GOLD_750' ? 'GOLD' : 'COIN';
}

/**
 * Customer price locked on the quote. Without a calendar extra this is exactly the published
 * side price; with one (e.g. Friday, P3-12) the extra is added to that side's spread and the
 * price is re-derived from the published mid with the same single rounding.
 */
export function lockedPriceToman(published: PublishedInputs, side: TradeSide, extraPpm: bigint, stepToman: bigint): bigint {
  if (extraPpm < 0n) {
    throw new QuoteInputError('Calendar extra spread cannot be negative');
  }
  if (extraPpm === 0n) {
    return side === 'BUY' ? published.customerBuyToman : published.customerSellToman;
  }
  const buy = published.buySpreadPpm + (side === 'BUY' ? extraPpm : 0n);
  const sell = published.sellSpreadPpm + (side === 'SELL' ? extraPpm : 0n);
  try {
    const prices = publishCustomerPrices(published.midToman, asPpm(buy), asPpm(sell), stepToman);
    return side === 'BUY' ? prices.customerBuyToman : prices.customerSellToman;
  } catch (err) {
    throw new QuoteInputError(err instanceof Error ? err.message : 'invalid price inputs');
  }
}

/** Server-side amounts for a quote request (all rounding in `@sharghi/money`). */
export function computeQuoteAmounts(req: QuoteRequest, priceToman: bigint, feePpm: bigint): QuoteAmounts {
  const unit = quoteUnitOf(req.instrument);
  const fee = asPpm(feePpm);
  try {
    if (req.inputMode === 'TOMAN') {
      if (req.side !== 'BUY') {
        throw new QuoteInputError('SELL quotes are by quantity');
      }
      return computeBuyByToman({ payToman: req.amountToman, priceTomanPerUnit: priceToman, feePpm: fee, unit });
    }
    const input = { quantity: req.quantity, priceTomanPerUnit: priceToman, feePpm: fee, unit };
    return req.side === 'BUY' ? computeBuyByQuantity(input) : computeSell(input);
  } catch (err) {
    if (err instanceof QuoteInputError) throw err;
    throw new QuoteInputError(err instanceof Error ? err.message : 'invalid quote inputs');
  }
}

/**
 * Both minimums must hold (P3-5): quantity ≥ `instruments.min_order` and the notional
 * (quantity × locked price, before fee) ≥ `trading.min_notional_toman`.
 */
export function meetsMinimums(amounts: QuoteAmounts, minOrder: bigint, minNotionalToman: bigint): boolean {
  return amounts.quantity >= minOrder && amounts.grossIrr >= tomanToRial(minNotionalToman);
}

export type QuoteStatus = 'ISSUED' | 'CONSUMED' | 'EXPIRED';

export function quoteStatusAt(q: { consumedOrderId: string | null; expiresAt: Date }, now: Date): QuoteStatus {
  if (q.consumedOrderId !== null) return 'CONSUMED';
  return now.getTime() >= q.expiresAt.getTime() ? 'EXPIRED' : 'ISSUED';
}

/** `Q-` + 12 upper-case hex digits taken from the random tail of the UUIDv7 id. */
export function quoteHumanCode(id: string): string {
  return `Q-${id.replace(/-/g, '').slice(-12).toUpperCase()}`;
}
