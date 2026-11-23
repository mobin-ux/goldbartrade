import { asPpm, asRial, hedgeAmounts, hedgeEffectivePriceScaled, hedgeEffectivePriceToman, maxHedgeQuantityWithinRial, type QuoteUnit } from '@sharghi/money';
import type { CounterpartyStatus, CounterpartyType, HedgePolicy, MetalUnit, TradeSide } from '../../../../db/types.js';

export interface ProposalCandidate {
  counterpartyId: string;
  name: string;
  type: CounterpartyType;
  status: CounterpartyStatus;
  unit: MetalUnit;
  score: number;
  minLot: bigint;
  maxLot: bigint;
  feePpm: bigint;
  settlementDays: number;
  creditHeadroomIrr: bigint;
  priceToman: bigint;
  /** What the counterparty has ready (defaults to its max lot). */
  availableQty: bigint;
}

export type IneligibleReason = 'NOT_ACTIVE' | 'WRONG_UNIT' | 'BELOW_MIN_LOT' | 'NO_CREDIT';

export interface RankedCandidate extends ProposalCandidate {
  rank: number;
  effectivePriceToman: bigint;
  /** Most this counterparty can take: min(available, max lot, credit headroom). */
  capacity: bigint;
  eligible: boolean;
  ineligibleReason: IneligibleReason | null;
}

export interface ProposalLine extends RankedCandidate {
  suggestedQty: bigint;
  suggestedTotalIrr: bigint;
}

export interface Proposal {
  policy: HedgePolicy;
  lines: ProposalLine[];
  suggestedQty: bigint;
  unfilledQty: bigint;
  suggestedTotalIrr: bigint;
}

const minOf = (...xs: bigint[]): bigint => xs.reduce((a, b) => (b < a ? b : a));
const cmp = (a: bigint, b: bigint): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Ranking (brief §counterparties): effective price after fees (BUY lowest, SELL highest), then
 * ready volume (more first), settlement time (sooner first), credit headroom (more first),
 * score (higher first); id breaks the last tie so the order is deterministic. Eligible
 * counterparties come first.
 */
export function rankCandidates(side: TradeSide, unit: MetalUnit, candidates: readonly ProposalCandidate[]): RankedCandidate[] {
  const qUnit: QuoteUnit = unit === 'XAU750_MG' ? 'GOLD' : 'COIN';
  const enriched = candidates.map((c) => {
    const fee = asPpm(c.feePpm);
    const byCredit = maxHedgeQuantityWithinRial(side, asRial(c.creditHeadroomIrr), c.priceToman, fee, qUnit);
    const capacity = minOf(c.availableQty, c.maxLot, byCredit);
    let ineligibleReason: IneligibleReason | null = null;
    if (c.status !== 'ACTIVE') ineligibleReason = 'NOT_ACTIVE';
    else if (c.unit !== unit) ineligibleReason = 'WRONG_UNIT';
    else if (minOf(c.availableQty, c.maxLot) < c.minLot) ineligibleReason = 'BELOW_MIN_LOT';
    else if (byCredit < c.minLot) ineligibleReason = 'NO_CREDIT';
    return {
      ...c,
      scaled: hedgeEffectivePriceScaled(side, c.priceToman, fee),
      effectivePriceToman: hedgeEffectivePriceToman(side, c.priceToman, fee),
      capacity: capacity < 0n ? 0n : capacity,
      eligible: ineligibleReason === null,
      ineligibleReason,
    };
  });
  enriched.sort(
    (a, b) =>
      Number(b.eligible) - Number(a.eligible) ||
      (side === 'BUY' ? cmp(a.scaled, b.scaled) : cmp(b.scaled, a.scaled)) ||
      cmp(b.availableQty, a.availableQty) ||
      a.settlementDays - b.settlementDays ||
      cmp(b.creditHeadroomIrr, a.creditHeadroomIrr) ||
      b.score - a.score ||
      (a.counterpartyId < b.counterpartyId ? -1 : a.counterpartyId > b.counterpartyId ? 1 : 0),
  );
  return enriched.map(({ scaled: _scaled, ...c }, i) => ({ ...c, rank: i + 1 }));
}

/** P4-6: back-to-back above the gold threshold; coins and smaller gold go through the net band. */
export function suggestedPolicy(unit: MetalUnit, quantity: bigint, backToBackAboveMg: bigint): HedgePolicy {
  return unit === 'XAU750_MG' && quantity > backToBackAboveMg ? 'BACK_TO_BACK' : 'NET';
}

/** Greedy split down the ranking: each eligible counterparty takes what it can, within its lots. */
export function buildProposal(side: TradeSide, unit: MetalUnit, quantity: bigint, backToBackAboveMg: bigint, candidates: readonly ProposalCandidate[]): Proposal {
  const qUnit: QuoteUnit = unit === 'XAU750_MG' ? 'GOLD' : 'COIN';
  let remaining = quantity;
  let total = 0n;
  const lines = rankCandidates(side, unit, candidates).map((c): ProposalLine => {
    let take = 0n;
    if (c.eligible && remaining > 0n) {
      take = minOf(remaining, c.capacity);
      if (take < c.minLot) take = 0n;
    }
    remaining -= take;
    const lineTotal = take > 0n ? hedgeAmounts(side, take, c.priceToman, asPpm(c.feePpm), qUnit).totalIrr : 0n;
    total += lineTotal;
    return { ...c, suggestedQty: take, suggestedTotalIrr: lineTotal };
  });
  return { policy: suggestedPolicy(unit, quantity, backToBackAboveMg), lines, suggestedQty: quantity - remaining, unfilledQty: remaining, suggestedTotalIrr: total };
}
