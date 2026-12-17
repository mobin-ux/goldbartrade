import { tomanToRial } from '@sharghi/money';
import type { DeliveryStatusDb, JsonValue } from '../../../../db/types.js';
import { defineStateMachine } from '../../../customer-access/common/state-machine.js';

export type DeliveryEvent = 'prepare' | 'hand_over' | 'cancel';

/**
 * Delivery state machine (brief §12, mirrored by the `deliveries_guard` trigger).
 *   REQUESTED → READY (bars / coins set aside, code sent) → DELIVERED (at the counter)
 *   REQUESTED | READY → CANCELLED (reservation released, fee refunded)
 */
export const deliveryStateMachine = defineStateMachine<DeliveryStatusDb, DeliveryEvent>('delivery', {
  REQUESTED: { prepare: 'READY', cancel: 'CANCELLED' },
  READY: { hand_over: 'DELIVERED', cancel: 'CANCELLED' },
  DELIVERED: {},
  CANCELLED: {},
});

export function deliveryCode(number: bigint): string {
  return `SG-D-${number.toString()}`;
}

const isWhole = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

/** `delivery.bar_sizes_mg`: the sizes on offer, ascending, without duplicates. */
export function parseBarSizes(raw: JsonValue): bigint[] {
  if (!Array.isArray(raw)) return [];
  const sizes = raw.filter((x): x is number => isWhole(x) && x > 0).map((x) => BigInt(x));
  return [...new Set(sizes)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export interface DeliveryFees {
  /** Toman per bar, by size in mg; null = not set yet. */
  bars: ReadonlyMap<string, bigint | null>;
  /** Toman per coin; null = not set yet. */
  coin: bigint | null;
  /** True when the coin and every size on offer have a fee (P6-2: booking is closed until then). */
  complete: boolean;
}

/** `delivery.fees_toman` = `{ bars: { "<mg>": toman | null }, coin: toman | null }`. */
export function parseFees(raw: JsonValue, sizes: readonly bigint[]): DeliveryFees {
  const obj = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const barsRaw = obj['bars'];
  const barsObj = barsRaw !== null && typeof barsRaw === 'object' && !Array.isArray(barsRaw) && barsRaw !== undefined ? barsRaw : {};
  const bars = new Map<string, bigint | null>();
  for (const size of sizes) {
    const v = barsObj[size.toString()];
    bars.set(size.toString(), isWhole(v) ? BigInt(v) : null);
  }
  const coinRaw = obj['coin'];
  const coin = isWhole(coinRaw) ? BigInt(coinRaw) : null;
  const complete = coin !== null && sizes.length > 0 && [...bars.values()].every((v) => v !== null);
  return { bars, coin, complete };
}

/** The fee in Rial for `count` items at `perItemToman` (P6-2: whole Toman per bar / coin). */
export function deliveryFeeIrr(perItemToman: bigint, count: number): bigint {
  return tomanToRial(perItemToman * BigInt(count));
}

export interface SlotTemplate {
  start: string;
  end: string;
}

const HHMM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** `delivery.slots` = `[{ start: "HH:MM", end: "HH:MM" }]`; malformed or empty entries are dropped. */
export function parseSlots(raw: JsonValue): SlotTemplate[] {
  if (!Array.isArray(raw)) return [];
  const out: SlotTemplate[] = [];
  for (const x of raw) {
    if (x === null || typeof x !== 'object' || Array.isArray(x)) continue;
    const start = x['start'];
    const end = x['end'];
    if (typeof start === 'string' && typeof end === 'string' && HHMM.test(start) && HHMM.test(end) && start < end) {
      out.push({ start, end });
    }
  }
  return out;
}

/** `delivery.open_weekdays`: PostgreSQL day-of-week numbers (0 = Sunday … 6 = Saturday). */
export function parseWeekdays(raw: JsonValue): number[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is number => isWhole(x) && x <= 6))];
}

export interface GalleryInfo {
  name: string;
  address: string | null;
  hours: string | null;
}

export function parseGallery(raw: JsonValue): GalleryInfo {
  const obj = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const text = (v: JsonValue | undefined): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
  return { name: text(obj['name']) ?? '', address: text(obj['address']), hours: text(obj['hours']) };
}

export type CoinTakePlan =
  | { ok: true; whole: string[]; split: { id: string; take: bigint; remainder: bigint } | null }
  | { ok: false; reason: 'TOO_FEW' | 'TOO_MANY' };

/**
 * P6-12: which sealed batches give exactly `need` coins, in the order staff chose them. Batches
 * are taken whole until fewer coins are still needed than the next batch holds; that batch is
 * split. A batch left over after the need is met is refused (TOO_MANY), as are too few coins.
 */
export function planCoinTake(batches: ReadonlyArray<{ id: string; count: bigint }>, need: bigint): CoinTakePlan {
  let remaining = need;
  const whole: string[] = [];
  let split: { id: string; take: bigint; remainder: bigint } | null = null;
  for (const b of batches) {
    if (remaining === 0n) return { ok: false, reason: 'TOO_MANY' };
    if (b.count <= remaining) {
      whole.push(b.id);
      remaining -= b.count;
    } else {
      split = { id: b.id, take: remaining, remainder: b.count - remaining };
      remaining = 0n;
    }
  }
  if (remaining > 0n) return { ok: false, reason: 'TOO_FEW' };
  return { ok: true, whole, split };
}
