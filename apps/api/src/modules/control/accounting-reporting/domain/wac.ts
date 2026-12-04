import { proRataRial } from '@sharghi/money';

/**
 * Weighted average cost of company-owned gold and coins (P5-12, P5-29): a deterministic replay, in
 * journal order, of every journal that changes the company's metal. Read model only; nothing here is
 * posted to `trading_result`.
 *
 * Position and basis carry the same sign: a long position has a positive basis (what it cost); a short
 * one, after the company sold metal it did not hold, a negative basis (what it was paid). A trade that
 * adds to the position adds its value to the basis. A trade that reduces it releases the average share
 * of the basis, and the difference from the trade's value is realised. A trade that crosses zero closes
 * the old position and opens the rest at its own price.
 */
export type MetalUnit = 'XAU750_MG' | 'EMAMI_PC';

/**
 * - `TRADE`: the trading position moved metal against Rial (customer orders, hedge trades).
 * - `CAPITAL`: owners' metal entered or left (vault intake); it changes the stock, never the result.
 * - `WEIGHT`: metal without Rial (a delivered weight above or below the trade, P4-9).
 */
export type WacEventKind = 'TRADE' | 'CAPITAL' | 'WEIGHT';

export interface WacEvent {
  /** Journal number: replay order. */
  number: bigint;
  at: Date;
  unit: MetalUnit;
  kind: WacEventKind;
  /** Signed metal: positive when the company receives it. */
  quantity: bigint;
  /**
   * Signed Rial: positive when the company gave Rial for metal (a cost), negative when it received
   * Rial (proceeds). A `CAPITAL` intake carries its value at the mid; a `WEIGHT` event carries 0.
   */
  valueIrr: bigint;
}

export interface WacPosition {
  quantity: bigint;
  basisIrr: bigint;
}

export interface WacStep extends WacPosition {
  realisedIrr: bigint;
}

const sign = (n: bigint): number => (n > 0n ? 1 : n < 0n ? -1 : 0);
const abs = (n: bigint): bigint => (n < 0n ? -n : n);

/** One event applied to a position. */
export function applyWacEvent(p: WacPosition, e: WacEvent): WacStep {
  const q = e.quantity;
  const v = e.valueIrr;
  // Rial against the position without metal: a pure gain or loss.
  if (q === 0n) return { ...p, realisedIrr: -v };
  // Opening, or adding on the same side.
  if (p.quantity === 0n || sign(q) === sign(p.quantity)) {
    return { quantity: p.quantity + q, basisIrr: p.basisIrr + v, realisedIrr: 0n };
  }
  const held = abs(p.quantity);
  const moving = abs(q);
  const capital = e.kind === 'CAPITAL';
  if (moving <= held) {
    const released = proRataRial(p.basisIrr, moving, held);
    return { quantity: p.quantity + q, basisIrr: p.basisIrr - released, realisedIrr: capital ? 0n : -(v + released) };
  }
  // Crosses zero: close the whole position, open the remainder at the event's own price.
  if (capital) return { quantity: p.quantity + q, basisIrr: 0n, realisedIrr: 0n };
  const closing = proRataRial(v, held, moving);
  return { quantity: p.quantity + q, basisIrr: v - closing, realisedIrr: -(closing + p.basisIrr) };
}

export interface WacUnitResult extends WacPosition {
  /** Realised result of events inside the window. */
  realisedIrr: bigint;
  /** Realised result of every event replayed. */
  realisedToDateIrr: bigint;
  events: number;
}

/** Replays events (already in journal order) and sums the realised result inside `[starts, ends)`. */
export function replayWac(events: readonly WacEvent[], starts: Date, ends: Date): Record<MetalUnit, WacUnitResult> {
  const empty = (): WacUnitResult => ({ quantity: 0n, basisIrr: 0n, realisedIrr: 0n, realisedToDateIrr: 0n, events: 0 });
  const out: Record<MetalUnit, WacUnitResult> = { XAU750_MG: empty(), EMAMI_PC: empty() };
  let last: bigint | null = null;
  for (const e of events) {
    if (last !== null && e.number < last) throw new RangeError('events must be in journal order');
    last = e.number;
    const r = out[e.unit];
    const step = applyWacEvent(r, e);
    r.quantity = step.quantity;
    r.basisIrr = step.basisIrr;
    r.realisedToDateIrr += step.realisedIrr;
    if (e.at >= starts && e.at < ends) r.realisedIrr += step.realisedIrr;
    r.events += 1;
  }
  return out;
}
