import type { CreateQuote, InstrumentCode, TradeSide, TradeTermsView } from '@sharghi/contracts';
import {
  asPpm,
  asRial,
  computeBuyByQuantity,
  computeBuyByToman,
  computeSell,
  maxBuyQuantity,
  quantityValueTomanFloor,
  tomanAmountToMilligrams,
  type QuoteAmounts,
  type QuoteUnit,
} from '@sharghi/money';

/**
 * Order-form preview (BuyGold.dc.html family). Every figure comes from the server's trade terms
 * and `@sharghi/money`; the quote issued at confirm is what the customer actually gets.
 */

export type AmountUnit = 'toman' | 'gram';

export interface Holdings {
  cashIrr: bigint;
  goldMg: bigint;
  coins: bigint;
}

export interface FormInput {
  side: TradeSide;
  instrument: InstrumentCode;
  /** Gold only: what the amount box holds. */
  unit: AmountUnit;
  /** Gold only: ASCII digits, grams with up to three decimals. */
  raw: string;
  /** Coins only. */
  coins: bigint;
}

export type FormError =
  | { kind: 'min'; minToman: bigint }
  | { kind: 'cash'; shortIrr: bigint }
  | { kind: 'gold' }
  | { kind: 'coins' };

export interface FormPreview {
  /** Something above zero was entered. */
  entered: boolean;
  amounts: QuoteAmounts | null;
  /** What to send to `POST /v1/quotes` (preview inputs only). */
  request: CreateQuote | null;
  error: FormError | null;
}

export interface Terms {
  priceToman: bigint;
  feePpm: bigint;
  minQuantity: bigint;
  minNotionalToman: bigint;
}

export function termsOf(view: TradeTermsView): Terms {
  return {
    priceToman: BigInt(view.priceToman),
    feePpm: BigInt(view.feePpm),
    minQuantity: BigInt(view.minQuantity),
    minNotionalToman: BigInt(view.minNotionalToman),
  };
}

export function unitOf(instrument: InstrumentCode): QuoteUnit {
  return instrument === 'GOLD_750' ? 'GOLD' : 'COIN';
}

/** "8.5" grams → 8500 mg, by string arithmetic only (no floating point). */
export function gramsToMg(value: string): bigint | null {
  const m = /^(\d+)(?:\.(\d{0,3}))?$/.exec(value);
  if (!m) return null;
  return BigInt(m[1]!) * 1000n + BigInt((m[2] ?? '').padEnd(3, '0'));
}

/** 8500 mg → "8.5" (ASCII, for the amount box). */
export function mgToGrams(mg: bigint): string {
  const frac = (mg % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return frac === '' ? (mg / 1000n).toString() : `${(mg / 1000n).toString()}.${frac}`;
}

function wholeToman(raw: string): bigint {
  return /^\d+$/.test(raw) ? BigInt(raw) : 0n;
}

/** The smallest order in Toman: the minimum notional, or the minimum quantity's value if larger. */
export function minimumToman(instrument: InstrumentCode, terms: Terms): bigint {
  const unit = unitOf(instrument);
  const minQty = unit === 'GOLD' ? (terms.minQuantity * terms.priceToman + 999n) / 1000n : terms.minQuantity * terms.priceToman;
  return minQty > terms.minNotionalToman ? minQty : terms.minNotionalToman;
}

/** Preview of one form state; `null` amounts when nothing (or nothing tradable) is entered. */
export function previewForm(input: FormInput, terms: Terms, holdings: Holdings): FormPreview {
  const { side, instrument } = input;
  const unit = unitOf(instrument);
  const fee = asPpm(terms.feePpm);
  const price = terms.priceToman;

  let quantity = 0n;
  let amounts: QuoteAmounts | null = null;
  let request: CreateQuote | null = null;
  let entered = false;

  if (unit === 'COIN') {
    quantity = input.coins;
    entered = quantity > 0n;
  } else if (side === 'BUY' && input.unit === 'toman') {
    const pay = wholeToman(input.raw);
    entered = pay > 0n;
    if (entered) {
      amounts = computeBuyByToman({ payToman: pay, priceTomanPerUnit: price, feePpm: fee, unit });
      request = { instrument, side, inputMode: 'TOMAN', amountToman: pay.toString() };
    }
  } else if (input.unit === 'gram') {
    quantity = gramsToMg(input.raw) ?? 0n;
    entered = quantity > 0n;
  } else {
    // SELL gold entered in Toman: sold by quantity, the grams that value buys at the sell price.
    const value = wholeToman(input.raw);
    entered = value > 0n;
    quantity = entered ? tomanAmountToMilligrams(value, price) : 0n;
  }

  if (!amounts && quantity > 0n) {
    const q = { quantity, priceTomanPerUnit: price, feePpm: fee, unit };
    amounts = side === 'BUY' ? computeBuyByQuantity(q) : computeSell(q);
    request = { instrument, side, inputMode: 'QUANTITY', quantity: quantity.toString() };
  }

  let error: FormError | null = null;
  if (entered) {
    const tooSmall = !amounts || amounts.quantity < terms.minQuantity || amounts.grossIrr < terms.minNotionalToman * 10n;
    if (tooSmall) error = { kind: 'min', minToman: minimumToman(instrument, terms) };
    else if (side === 'BUY' && amounts!.totalIrr > holdings.cashIrr) error = { kind: 'cash', shortIrr: amounts!.totalIrr - holdings.cashIrr };
    else if (side === 'SELL' && unit === 'GOLD' && amounts!.quantity > holdings.goldMg) error = { kind: 'gold' };
    else if (side === 'SELL' && unit === 'COIN' && amounts!.quantity > holdings.coins) error = { kind: 'coins' };
  }
  return { entered, amounts, request: error ? null : request, error };
}

/** Converts the amount box between Toman and grams at the current price (rounded down). */
export function convertRaw(raw: string, from: AmountUnit, price: bigint): string {
  if (from === 'toman') {
    const mg = tomanAmountToMilligrams(wholeToman(raw), price);
    return mg === 0n ? '' : mgToGrams(mg);
  }
  const value = quantityValueTomanFloor(gramsToMg(raw) ?? 0n, price, 'GOLD');
  return value === 0n ? '' : value.toString();
}

/** Coins the cash wallet can buy, fee included. */
export function maxCoins(holdings: Holdings, terms: Terms): bigint {
  return maxBuyQuantity(asRial(holdings.cashIrr), terms.priceToman, asPpm(terms.feePpm), 'COIN');
}

/** A share of the gold holding, in whole mg rounded down (sell presets). */
export function shareOfGold(goldMg: bigint, percent: bigint): bigint {
  return (goldMg * percent) / 100n;
}
