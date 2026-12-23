export type Rial = bigint & { readonly __brand: 'Rial' };
export type Milligram = bigint & { readonly __brand: 'Milligram' };
export type CoinCount = bigint & { readonly __brand: 'CoinCount' };
/** Parts-per-million (e.g. 5000 = 0.5%). */
export type Ppm = bigint & { readonly __brand: 'Ppm' };

export function asRial(value: bigint): Rial {
  if (value < 0n) {
    throw new Error('Rial cannot be negative');
  }
  return value as Rial;
}

export function asMilligram(value: bigint): Milligram {
  if (value < 0n) {
    throw new Error('Milligram cannot be negative');
  }
  return value as Milligram;
}

export function asCoinCount(value: bigint): CoinCount {
  if (value < 0n) {
    throw new Error('CoinCount cannot be negative');
  }
  return value as CoinCount;
}

export function asPpm(value: bigint): Ppm {
  if (value < 0n) {
    throw new Error('Ppm cannot be negative');
  }
  return value as Ppm;
}

/** 1 Toman = 10 Rial. */
export function tomanToRial(toman: bigint): Rial {
  if (toman < 0n) {
    throw new Error('Toman cannot be negative');
  }
  return asRial(toman * 10n);
}

export function rialToTomanFloor(rial: Rial): bigint {
  return rial / 10n;
}

/** The fewest whole Toman that cover a Rial amount (what is missing from a wallet). */
export function rialToTomanCeil(rial: Rial): bigint {
  return (rial + 9n) / 10n;
}

/**
 * Convert a Toman amount into milligrams of 750-equivalent gold at a Toman-per-gram price.
 * Rounds down to 1 mg (conservative for backing / customer quantity).
 */
export function tomanAmountToMilligrams(tomanAmount: bigint, tomanPerGram: bigint): Milligram {
  if (tomanAmount < 0n || tomanPerGram <= 0n) {
    throw new Error('Invalid amount or price');
  }
  // mg = floor(tomanAmount * 1000 / tomanPerGram)
  return asMilligram((tomanAmount * 1000n) / tomanPerGram);
}

/** Fee = ceil(base * ppm / 1_000_000) in Rial. */
export function feeCeilRial(base: Rial, feePpm: Ppm): Rial {
  if (feePpm === 0n) {
    return asRial(0n);
  }
  const numerator = base * feePpm;
  const denom = 1_000_000n;
  const q = numerator / denom;
  const r = numerator % denom;
  return asRial(r === 0n ? q : q + 1n);
}

/** Round a Toman price down/up to the nearest step (also in Toman). */
export function roundPriceToStepToman(toman: bigint, stepToman: bigint, mode: 'down' | 'up'): bigint {
  if (stepToman <= 0n) {
    throw new Error('Price step must be positive');
  }
  if (toman < 0n) {
    throw new Error('Price cannot be negative');
  }
  if (mode === 'down') {
    return (toman / stepToman) * stepToman;
  }
  const rem = toman % stepToman;
  return rem === 0n ? toman : toman + (stepToman - rem);
}

/** 750-equivalent mg = floor(weightMg * purityPpt / 750). */
export function to750EquivalentMg(weightMg: Milligram, purityPartsPerThousand: bigint): Milligram {
  if (purityPartsPerThousand <= 0n || purityPartsPerThousand > 1000n) {
    throw new Error('Invalid purity');
  }
  return asMilligram((weightMg * purityPartsPerThousand) / 750n);
}

const PPM_DENOMINATOR = 1_000_000n;

/** Integer division of non-negative `num` by positive `den`, rounding half away from zero. */
function divRoundHalfAway(num: bigint, den: bigint): bigint {
  if (den <= 0n) {
    throw new Error('Denominator must be positive');
  }
  const negative = num < 0n;
  const abs = negative ? -num : num;
  const q = (2n * abs + den) / (2n * den);
  return negative ? -q : q;
}

/**
 * Round a Toman amount to the nearest multiple of `stepToman`, ties away from zero
 * (open question P1-3 default; matches the designs' `Math.round` for positive prices).
 */
export function roundHalfAwayToStepToman(toman: bigint, stepToman: bigint): bigint {
  if (stepToman <= 0n) {
    throw new Error('Price step must be positive');
  }
  return divRoundHalfAway(toman, stepToman) * stepToman;
}

export interface CustomerPrices {
  /** Price the customer pays (UI «قیمت خرید»), Toman per gram / per coin. */
  customerBuyToman: bigint;
  /** Price the customer receives (UI «قیمت فروش»), Toman per gram / per coin. */
  customerSellToman: bigint;
}

/**
 * customerBuy  = roundToStep(mid * (1 + buySpread))
 * customerSell = roundToStep(mid * (1 - sellSpread))
 * Computed exactly in integers and rounded ONCE (half away from zero) so there is no double
 * rounding. Commission is separate and not part of the published price.
 */
export function publishCustomerPrices(
  mid: bigint,
  buySpreadPpm: Ppm,
  sellSpreadPpm: Ppm,
  stepToman: bigint,
): CustomerPrices {
  if (mid <= 0n) {
    throw new Error('Mid price must be positive');
  }
  if (stepToman <= 0n) {
    throw new Error('Price step must be positive');
  }
  if (sellSpreadPpm >= PPM_DENOMINATOR) {
    throw new Error('Sell spread must be below 100%');
  }
  const den = PPM_DENOMINATOR * stepToman;
  const customerBuyToman = divRoundHalfAway(mid * (PPM_DENOMINATOR + buySpreadPpm), den) * stepToman;
  const customerSellToman = divRoundHalfAway(mid * (PPM_DENOMINATOR - sellSpreadPpm), den) * stepToman;
  if (customerSellToman <= 0n) {
    throw new Error('Customer sell price rounds to zero');
  }
  return { customerBuyToman, customerSellToman };
}

// ---------------------------------------------------------------------------
// Quote amounts (Phase 3). Prices are Toman per gram (GOLD) or per coin (COIN);
// quantities are mg of 750-equivalent gold or whole coins; fee / gross / total are Rial.
// ---------------------------------------------------------------------------

export type QuoteUnit = 'GOLD' | 'COIN';

export interface QuoteAmounts {
  /** Milligrams (GOLD) or coins (COIN). */
  quantity: bigint;
  /** Notional applied to the metal. BUY by Toman: total − fee; otherwise quantity × price. */
  grossIrr: Rial;
  feeIrr: Rial;
  /** BUY: what the customer pays (gross + fee). SELL: what the customer receives (gross − fee). */
  totalIrr: Rial;
  /** Fee for customer-facing Toman lines, never a half Toman (P3-2). */
  feeTomanDisplay: bigint;
}

export interface BuyByTomanInput {
  payToman: bigint;
  priceTomanPerUnit: bigint;
  feePpm: Ppm;
  unit: QuoteUnit;
}

export interface QuantityQuoteInput {
  quantity: bigint;
  priceTomanPerUnit: bigint;
  feePpm: Ppm;
  unit: QuoteUnit;
}

/** ceil(feeIrr / 10): the whole-Toman fee shown to customers (P3-2). */
export function feeTomanDisplayFromRial(feeIrr: Rial): bigint {
  return (feeIrr + 9n) / 10n;
}

function assertQuoteInputs(priceTomanPerUnit: bigint, feePpm: Ppm): void {
  if (priceTomanPerUnit <= 0n) {
    throw new Error('Price must be positive');
  }
  if (feePpm < 0n || feePpm >= PPM_DENOMINATOR) {
    throw new Error('Fee must be at least 0% and below 100%');
  }
}

/** quantity × price in Rial. Gold: mg × Toman/g ÷ 1000, rounded to 1 Rial in `mode` direction. */
function notionalRial(quantity: bigint, priceTomanPerUnit: bigint, unit: QuoteUnit, mode: 'down' | 'up'): Rial {
  if (unit === 'COIN') {
    return tomanToRial(quantity * priceTomanPerUnit);
  }
  const num = quantity * priceTomanPerUnit * 10n;
  const q = num / 1000n;
  return asRial(mode === 'up' && num % 1000n !== 0n ? q + 1n : q);
}

/**
 * BUY by amount. Gold: the customer pays exactly `payToman`; fee = ceil(pay × feePpm) in Rial and
 * quantity = floor((pay − displayed fee) / price) in whole mg. The flooring residual (less than one
 * mg of value) stays inside the notional so total = gross + fee holds exactly.
 * Coins: the most whole coins whose cost with fee fits in `payToman`, charged at exactly
 * coins × price + fee: the rest can be worth almost a whole coin, so it is never charged (P3-21).
 * Quantity may be 0 — callers enforce the instrument minimum.
 */
export function computeBuyByToman(input: BuyByTomanInput): QuoteAmounts {
  const { payToman, priceTomanPerUnit, feePpm, unit } = input;
  if (payToman <= 0n) {
    throw new Error('Pay amount must be positive');
  }
  assertQuoteInputs(priceTomanPerUnit, feePpm);
  const totalIrr = tomanToRial(payToman);
  if (unit === 'COIN') {
    const coins = maxBuyQuantity(totalIrr, priceTomanPerUnit, feePpm, unit);
    if (coins > 0n) return computeBuyByQuantity({ quantity: coins, priceTomanPerUnit, feePpm, unit });
    return { quantity: 0n, grossIrr: asRial(0n), feeIrr: asRial(0n), totalIrr: asRial(0n), feeTomanDisplay: 0n };
  }
  const feeIrr = feeCeilRial(totalIrr, feePpm);
  const feeTomanDisplay = feeTomanDisplayFromRial(feeIrr);
  const netToman = payToman - feeTomanDisplay;
  const quantity = tomanAmountToMilligrams(netToman, priceTomanPerUnit);
  return { quantity, grossIrr: asRial(totalIrr - feeIrr), feeIrr, totalIrr, feeTomanDisplay };
}

/** BUY by quantity: gross = qty × price (rounded up to 1 Rial), fee = ceil(gross × feePpm), total = gross + fee. */
export function computeBuyByQuantity(input: QuantityQuoteInput): QuoteAmounts {
  const { quantity, priceTomanPerUnit, feePpm, unit } = input;
  if (quantity <= 0n) {
    throw new Error('Quantity must be positive');
  }
  assertQuoteInputs(priceTomanPerUnit, feePpm);
  const grossIrr = notionalRial(quantity, priceTomanPerUnit, unit, 'up');
  const feeIrr = feeCeilRial(grossIrr, feePpm);
  return { quantity, grossIrr, feeIrr, totalIrr: asRial(grossIrr + feeIrr), feeTomanDisplay: feeTomanDisplayFromRial(feeIrr) };
}

/** SELL by quantity: gross = qty × price (rounded down to 1 Rial), fee = ceil(gross × feePpm), net = gross − fee. */
export function computeSell(input: QuantityQuoteInput): QuoteAmounts {
  const { quantity, priceTomanPerUnit, feePpm, unit } = input;
  if (quantity <= 0n) {
    throw new Error('Quantity must be positive');
  }
  assertQuoteInputs(priceTomanPerUnit, feePpm);
  const grossIrr = notionalRial(quantity, priceTomanPerUnit, unit, 'down');
  const feeIrr = feeCeilRial(grossIrr, feePpm);
  return { quantity, grossIrr, feeIrr, totalIrr: asRial(grossIrr - feeIrr), feeTomanDisplay: feeTomanDisplayFromRial(feeIrr) };
}

/**
 * Whole-Toman value of `quantity` (mg or coins) at a unit price, rounded down. For converting an
 * order-form input between units and for previews; quotes use the compute functions above.
 */
export function quantityValueTomanFloor(quantity: bigint, priceTomanPerUnit: bigint, unit: QuoteUnit): bigint {
  if (quantity < 0n || priceTomanPerUnit <= 0n) {
    throw new Error('Invalid quantity or price');
  }
  return unit === 'GOLD' ? (quantity * priceTomanPerUnit) / 1000n : quantity * priceTomanPerUnit;
}

/** Largest BUY quantity (mg or coins) whose total (gross + fee) fits in `cashIrr`; 0 when none does. */
export function maxBuyQuantity(cashIrr: Rial, priceTomanPerUnit: bigint, feePpm: Ppm, unit: QuoteUnit): bigint {
  assertQuoteInputs(priceTomanPerUnit, feePpm);
  if (cashIrr <= 0n) {
    return 0n;
  }
  const perUnitScale = unit === 'GOLD' ? 1000n : 1n;
  // Estimate ignoring rounding, then settle on the exact boundary with the real computation.
  let q = (cashIrr * PPM_DENOMINATOR * perUnitScale) / (priceTomanPerUnit * 10n * (PPM_DENOMINATOR + feePpm));
  const fits = (n: bigint) => n === 0n || computeBuyByQuantity({ quantity: n, priceTomanPerUnit, feePpm, unit }).totalIrr <= cashIrr;
  while (q > 0n && !fits(q)) q -= 1n;
  while (fits(q + 1n)) q += 1n;
  return q;
}

/**
 * Move of the market mid against the company since the quote locked `referenceMid`, in ppm.
 * Customer BUY (company sells metal): adverse when the mid rises. Customer SELL: when it falls.
 * Negative = the market moved in the company's favour. Truncated toward zero (display only;
 * gate decisions use `exceedsTolerance`, which is exact).
 */
export function adverseMovePpm(side: 'BUY' | 'SELL', referenceMid: bigint, currentMid: bigint): bigint {
  if (referenceMid <= 0n || currentMid <= 0n) {
    throw new Error('Mid prices must be positive');
  }
  const delta = side === 'BUY' ? currentMid - referenceMid : referenceMid - currentMid;
  return (delta * 1_000_000n) / referenceMid;
}

/** Exact check: adverse move strictly greater than `tolerancePpm` (no rounding). */
export function exceedsTolerance(side: 'BUY' | 'SELL', referenceMid: bigint, currentMid: bigint, tolerancePpm: Ppm): boolean {
  if (referenceMid <= 0n || currentMid <= 0n) {
    throw new Error('Mid prices must be positive');
  }
  const delta = side === 'BUY' ? currentMid - referenceMid : referenceMid - currentMid;
  return delta * 1_000_000n > tolerancePpm * referenceMid;
}

/**
 * Feed spike filter (brief §8): the new mid moved, in either direction, strictly more than
 * `maxMovePpm` from the last accepted mid. Exact (no rounding).
 */
export function isPriceSpike(acceptedMid: bigint, newMid: bigint, maxMovePpm: Ppm): boolean {
  if (acceptedMid <= 0n || newMid <= 0n) {
    throw new Error('Mid prices must be positive');
  }
  const delta = newMid > acceptedMid ? newMid - acceptedMid : acceptedMid - newMid;
  return delta * 1_000_000n > maxMovePpm * acceptedMid;
}

/** Signed move from one mid to another in ppm, truncated toward zero. Display only: limits use `isPriceSpike`, which is exact. */
export function priceMovePpm(fromMid: bigint, toMid: bigint): bigint {
  if (fromMid <= 0n || toMid <= 0n) {
    throw new Error('Mid prices must be positive');
  }
  return ((toMid - fromMid) * 1_000_000n) / fromMid;
}

// ---------------------------------------------------------------------------
// Hedging (Phase 4). `side` is the COMPANY's side against the counterparty: BUY = the company
// buys metal and pays (gross rounded up + fee), SELL = it sells and receives (gross rounded
// down − fee). Fee is the counterparty's fee from its settlement terms.
// ---------------------------------------------------------------------------

export type HedgeSide = 'BUY' | 'SELL';

/** Cash-leg amounts for a hedge trade (same rounding as customer quotes, seen from the company). */
export function hedgeAmounts(side: HedgeSide, quantity: bigint, priceTomanPerUnit: bigint, feePpm: Ppm, unit: QuoteUnit): QuoteAmounts {
  const input = { quantity, priceTomanPerUnit, feePpm, unit };
  return side === 'BUY' ? computeBuyByQuantity(input) : computeSell(input);
}

/**
 * Effective price after the counterparty fee, scaled by 1,000,000 (exact, for ranking):
 * BUY price × (1 + fee), SELL price × (1 − fee). Lower is better for BUY, higher for SELL.
 */
export function hedgeEffectivePriceScaled(side: HedgeSide, priceTomanPerUnit: bigint, feePpm: Ppm): bigint {
  assertQuoteInputs(priceTomanPerUnit, feePpm);
  return priceTomanPerUnit * (side === 'BUY' ? PPM_DENOMINATOR + feePpm : PPM_DENOMINATOR - feePpm);
}

/** Display value of `hedgeEffectivePriceScaled`: whole Toman, half away from zero. */
export function hedgeEffectivePriceToman(side: HedgeSide, priceTomanPerUnit: bigint, feePpm: Ppm): bigint {
  return divRoundHalfAway(hedgeEffectivePriceScaled(side, priceTomanPerUnit, feePpm), PPM_DENOMINATOR);
}

/**
 * Quantity-weighted average of hedge prices (Toman per unit), half away from zero, as the desk reads
 * a split across counterparties. Null when the quantities add up to nothing.
 */
export function hedgeAveragePriceToman(
  lines: ReadonlyArray<{ priceTomanPerUnit: bigint; quantity: bigint }>,
): bigint | null {
  let qty = 0n;
  let weighted = 0n;
  for (const l of lines) {
    if (l.quantity < 0n || l.priceTomanPerUnit < 0n)
      throw new Error('Hedge average needs non-negative prices and quantities');
    qty += l.quantity;
    weighted += l.priceTomanPerUnit * l.quantity;
  }
  return qty === 0n ? null : divRoundHalfAway(weighted, qty);
}

/** Largest quantity whose cash-leg total fits in `budget` (credit headroom). 0 when none fits. */
export function maxHedgeQuantityWithinRial(side: HedgeSide, budget: Rial, priceTomanPerUnit: bigint, feePpm: Ppm, unit: QuoteUnit): bigint {
  assertQuoteInputs(priceTomanPerUnit, feePpm);
  if (budget <= 0n) {
    return 0n;
  }
  const perUnitScale = unit === 'GOLD' ? 1000n : 1n;
  const effective = hedgeEffectivePriceScaled(side, priceTomanPerUnit, feePpm) * 10n;
  let q = (budget * perUnitScale * PPM_DENOMINATOR) / effective;
  const total = (n: bigint): bigint => hedgeAmounts(side, n, priceTomanPerUnit, feePpm, unit).totalIrr;
  while (q > 0n && total(q) > budget) {
    q -= 1n;
  }
  while (total(q + 1n) <= budget) {
    q += 1n;
  }
  return q;
}

/**
 * Weight tolerance for a delivery: floor(quantity × tolerance per 100 g ÷ 100,000 mg).
 * Coins have no weight tolerance (pass 0).
 */
export function weightToleranceMg(quantityMg: Milligram, tolerancePer100gMg: bigint): Milligram {
  if (tolerancePer100gMg < 0n) {
    throw new Error('Tolerance cannot be negative');
  }
  return asMilligram((quantityMg * tolerancePer100gMg) / 100_000n);
}

// ---------------------------------------------------------------------------
// Finance read model (Phase 5 slice 5a, P5-11, P5-28)
// ---------------------------------------------------------------------------

/** Gross notional of `quantity` at a price, rounded the way a trade on that side is (BUY up, SELL down). */
export function grossAtPrice(side: HedgeSide, quantity: bigint, priceTomanPerUnit: bigint, unit: QuoteUnit): Rial {
  if (quantity <= 0n || priceTomanPerUnit <= 0n) {
    throw new Error('Quantity and price must be positive');
  }
  return notionalRial(quantity, priceTomanPerUnit, unit, side === 'BUY' ? 'up' : 'down');
}

/**
 * Customer spread earned by the company (P5-28 a), signed: a customer BUY pays its notional for metal
 * worth the notional at the reference mid; a customer SELL is paid its notional for metal worth more.
 * Negative when the fill was worse than the mid for the company.
 */
export function customerSpreadRial(side: HedgeSide, notionalIrr: bigint, quantity: bigint, midTomanPerUnit: bigint, unit: QuoteUnit): bigint {
  const atMid = grossAtPrice(side, quantity, midTomanPerUnit, unit);
  return side === 'BUY' ? notionalIrr - atMid : atMid - notionalIrr;
}

/**
 * Counterparty price improvement (P5-11, P5-28 a), signed: the company buying below the mid, or
 * selling above it, on a hedge trade. `side` is the company's side of the hedge.
 */
export function hedgeImprovementRial(side: HedgeSide, notionalIrr: bigint, quantity: bigint, midTomanPerUnit: bigint, unit: QuoteUnit): bigint {
  const atMid = grossAtPrice(side, quantity, midTomanPerUnit, unit);
  return side === 'BUY' ? atMid - notionalIrr : notionalIrr - atMid;
}

/** Gold equivalent of a Rial amount at a Toman-per-gram mid, in mg, truncated toward zero (measurement only). */
export function rialToGoldEquivalentMg(rial: bigint, midTomanPerGram: bigint): bigint {
  if (midTomanPerGram <= 0n) {
    throw new Error('Mid price must be positive');
  }
  const abs = rial < 0n ? -rial : rial;
  const mg = (abs * 1000n) / (midTomanPerGram * 10n);
  return rial < 0n ? -mg : mg;
}

// ---------------------------------------------------------------------------
// Weighted average cost replay (Phase 5 slice 5b, P5-12, P5-29)
// ---------------------------------------------------------------------------

/** `amount × part ÷ whole`, half away from zero: the share of a cost basis released with part of a position. */
export function proRataRial(amount: bigint, part: bigint, whole: bigint): bigint {
  if (part < 0n || whole <= 0n || part > whole) {
    throw new Error('Part must be between 0 and a positive whole');
  }
  return divRoundHalfAway(amount * part, whole);
}

/** Value of a signed quantity at a Toman mid, in Rial, half away from zero (measurement only). */
export function valueAtMidRial(quantity: bigint, midTomanPerUnit: bigint, unit: QuoteUnit): bigint {
  if (midTomanPerUnit <= 0n) {
    throw new Error('Mid price must be positive');
  }
  const scaled = quantity * midTomanPerUnit * 10n;
  return unit === 'COIN' ? scaled : divRoundHalfAway(scaled, 1000n);
}

/** Average cost of a position, Toman per gram (gold) or per coin, half away from zero; null when flat. */
export function averageCostToman(basisIrr: bigint, quantity: bigint, unit: QuoteUnit): bigint | null {
  if (quantity === 0n) {
    return null;
  }
  const basis = basisIrr < 0n ? -basisIrr : basisIrr;
  const qty = quantity < 0n ? -quantity : quantity;
  return unit === 'COIN' ? divRoundHalfAway(basis, qty * 10n) : divRoundHalfAway(basis * 100n, qty);
}

// ---------------------------------------------------------------------------
// Customer display estimates (UI fidelity slice 1; OPEN_QUESTIONS UI-1)
// ---------------------------------------------------------------------------

export interface HoldingsEstimateInput {
  cashIrr: bigint;
  goldMg: bigint;
  coins: bigint;
  /** Published customer price per gram of 750 gold, Toman. */
  goldTomanPerGram: bigint;
  /** Published customer price per Emami coin, Toman. */
  coinTomanPerCoin: bigint;
}

/**
 * The home card's "≈ total" in whole Toman: cash plus gold and coins at the given published prices,
 * each part floored. Display only — never an input to a money transaction.
 */
export function holdingsEstimateToman(input: HoldingsEstimateInput): bigint {
  const { cashIrr, goldMg, coins, goldTomanPerGram, coinTomanPerCoin } = input;
  if (cashIrr < 0n || goldMg < 0n || coins < 0n || goldTomanPerGram < 0n || coinTomanPerCoin < 0n) {
    throw new Error('Holdings and prices cannot be negative');
  }
  return cashIrr / 10n + (goldMg * goldTomanPerGram) / 1000n + coins * coinTomanPerCoin;
}

/**
 * A price change as hundredths of a percent of the earlier price (`price − change`), half away from
 * zero: 203,000 on 24,841,000 → 82 (0.82%). Null when the earlier price is not positive.
 */
export function changeHundredthsOfPercent(priceToman: bigint, changeToman: bigint): bigint | null {
  const previous = priceToman - changeToman;
  if (previous <= 0n) {
    return null;
  }
  return divRoundHalfAway(changeToman * 10_000n, previous);
}

/** Each holding's display estimate in Toman (floored), and their sum — the same figure as `holdingsEstimateToman`. */
export function holdingsBreakdownToman(input: HoldingsEstimateInput): {
  cash: bigint;
  gold: bigint;
  coins: bigint;
  total: bigint;
} {
  const { cashIrr, goldMg, coins, goldTomanPerGram, coinTomanPerCoin } = input;
  if (cashIrr < 0n || goldMg < 0n || coins < 0n || goldTomanPerGram < 0n || coinTomanPerCoin < 0n) {
    throw new Error('Holdings and prices cannot be negative');
  }
  const cash = cashIrr / 10n;
  const gold = (goldMg * goldTomanPerGram) / 1000n;
  const coinValue = coins * coinTomanPerCoin;
  return { cash, gold, coins: coinValue, total: cash + gold + coinValue };
}

/** `part` as a whole percent of `total`, half away from zero: 286,405,800 of 695,020,000 → 41. Null when total ≤ 0. */
export function wholePercent(part: bigint, total: bigint): bigint | null {
  if (total <= 0n) {
    return null;
  }
  return divRoundHalfAway(part * 100n, total);
}
