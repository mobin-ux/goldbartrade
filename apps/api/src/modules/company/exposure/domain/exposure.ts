/**
 * Exposure and hedge-limit evaluation (Phase 4 / brief §12, P4-7).
 * Pure bigint math — no I/O.
 */

export interface ExposureUnitInput {
  /** Economic net position (T + receivables − payables − L). */
  economicNet: bigint;
  target: bigint | null;
  band: bigint | null;
}

export interface HedgeLimitInput {
  /** Signed open hedge metal: BUY pending = long, SELL pending = short (mg or coins). */
  openLong: bigint;
  openShort: bigint;
  /** Open hedge notional in Toman (absolute). */
  openExposureToman: bigint;
  /** Oldest open hedge age in hours (fractional ok as integer hours ceil). */
  maxOpenAgeHours: number;
  maxLong: bigint;
  maxShort: bigint;
  maxExposureToman: bigint;
  maxOpenHours: number;
}

export type ExposureBreachReason =
  | 'GOLD_BAND'
  | 'COIN_BAND'
  | 'MAX_LONG'
  | 'MAX_SHORT'
  | 'MAX_EXPOSURE_TOMAN'
  | 'MAX_OPEN_HOURS';

export interface ExposureEvaluation {
  breached: boolean;
  reasons: ExposureBreachReason[];
  goldInBand: boolean | null;
  coinsInBand: boolean | null;
}

export function bandOpen(economicNet: bigint, target: bigint): bigint {
  return economicNet - target;
}

export function inBand(economicNet: bigint, target: bigint, band: bigint): boolean {
  const open = bandOpen(economicNet, target);
  const abs = open < 0n ? -open : open;
  return abs <= band;
}

/** Evaluate band + hedge-book limits. Any failure → breached (stops OMS auto-approval). */
export function evaluateExposure(gold: ExposureUnitInput, coins: ExposureUnitInput, limits: HedgeLimitInput): ExposureEvaluation {
  const reasons: ExposureBreachReason[] = [];
  let goldInBand: boolean | null = null;
  let coinsInBand: boolean | null = null;

  if (gold.target !== null && gold.band !== null) {
    goldInBand = inBand(gold.economicNet, gold.target, gold.band);
    if (!goldInBand) reasons.push('GOLD_BAND');
  }
  if (coins.target !== null && coins.band !== null) {
    coinsInBand = inBand(coins.economicNet, coins.target, coins.band);
    if (!coinsInBand) reasons.push('COIN_BAND');
  }

  if (limits.openLong > limits.maxLong) reasons.push('MAX_LONG');
  if (limits.openShort > limits.maxShort) reasons.push('MAX_SHORT');
  if (limits.openExposureToman > limits.maxExposureToman) reasons.push('MAX_EXPOSURE_TOMAN');
  if (limits.maxOpenAgeHours > limits.maxOpenHours) reasons.push('MAX_OPEN_HOURS');

  return { breached: reasons.length > 0, reasons, goldInBand, coinsInBand };
}
