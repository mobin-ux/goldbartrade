import type { CounterpartyMetrics, SettlementTerms } from '@sharghi/contracts';
import { counterpartyMetricsSchema, settlementTermsSchema } from '@sharghi/contracts';
import type { CounterpartyStatus, CounterpartyType, JsonValue, MetalUnit } from '../../../../db/types.js';

const PPM = 1_000_000n;

/** P4-12 tunables (setting `counterparties.score`). Weights in ppm; caps normalise delay / assay rate. */
export interface ScoreTunables {
  fillWeightPpm: number;
  delayWeightPpm: number;
  assayWeightPpm: number;
  maxDelayHours: number;
  maxAssayDiffRatePpm: number;
}

export const DEFAULT_SCORE_TUNABLES: ScoreTunables = {
  fillWeightPpm: 500_000,
  delayWeightPpm: 300_000,
  assayWeightPpm: 200_000,
  maxDelayHours: 72,
  maxAssayDiffRatePpm: 100_000,
};

/** A counterparty with no track record: full fill, no delay, no assay differences. */
export const DEFAULT_METRICS: CounterpartyMetrics = { fillRatePpm: 1_000_000, avgDelayHours: 0, assayDiffRatePpm: 0, trades: 0 };

const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const clampPpm = (v: bigint): bigint => (v < 0n ? 0n : min(v, PPM));

/** `value / cap` in ppm, capped at 1; a non-positive cap means the factor is ignored (0). */
function normalise(value: number, cap: number): bigint {
  if (cap <= 0) return 0n;
  return clampPpm((BigInt(value) * PPM) / BigInt(cap));
}

/**
 * P4-12: fillRate × w_fill + (1 − delayNorm) × w_delay + (1 − assayDiffNorm) × w_assay,
 * divided by the weight sum, as an integer 0–100 (floor). Integer arithmetic only.
 */
export function computeScore(m: CounterpartyMetrics, t: ScoreTunables = DEFAULT_SCORE_TUNABLES): number {
  const weights = [t.fillWeightPpm, t.delayWeightPpm, t.assayWeightPpm].map((w) => BigInt(Math.max(0, w)));
  const [wf, wd, wa] = weights as [bigint, bigint, bigint];
  const total = wf + wd + wa;
  if (total === 0n) return 0;
  const fill = clampPpm(BigInt(m.fillRatePpm));
  const delay = PPM - normalise(m.avgDelayHours, t.maxDelayHours);
  const assay = PPM - normalise(m.assayDiffRatePpm, t.maxAssayDiffRatePpm);
  const weighted = wf * fill + wd * delay + wa * assay;
  return Number((weighted * 100n) / (total * PPM));
}

export function parseTunables(value: JsonValue | undefined): ScoreTunables {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return DEFAULT_SCORE_TUNABLES;
  const out = { ...DEFAULT_SCORE_TUNABLES };
  for (const k of Object.keys(out) as (keyof ScoreTunables)[]) {
    const v = value[k];
    if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) out[k] = v;
  }
  return out;
}

/** Defaults overlaid with whatever metrics are present. */
export function mergeMetrics(partial: Partial<Record<keyof CounterpartyMetrics, number | undefined>> | undefined): CounterpartyMetrics {
  const out = { ...DEFAULT_METRICS };
  for (const k of Object.keys(out) as (keyof CounterpartyMetrics)[]) {
    const v = partial?.[k];
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export function parseMetrics(value: JsonValue): CounterpartyMetrics {
  const parsed = counterpartyMetricsSchema.partial().safeParse(value);
  return mergeMetrics(parsed.success ? parsed.data : undefined);
}

export function parseTerms(value: JsonValue): SettlementTerms {
  return settlementTermsSchema.parse(value);
}

/** Track record derived from terminal hedge trades (P4-12 inputs). */
export interface TradeHistory {
  /** Trades that reached SETTLED / DISCREPANCY (the counterparty delivered). */
  filled: number;
  cancelled: number;
  /** Gold legs delivered (in or out of tolerance) and the total hours late past the due time. */
  delivered: number;
  lateHoursTotal: number;
  /** Gold legs beyond weight tolerance. */
  discrepancies: number;
}

export function metricsFromHistory(h: TradeHistory): CounterpartyMetrics | null {
  const terminal = h.filled + h.cancelled;
  if (terminal === 0) return null;
  return {
    fillRatePpm: Math.floor((h.filled * 1_000_000) / terminal),
    avgDelayHours: h.delivered === 0 ? 0 : Math.floor(h.lateHoursTotal / h.delivered),
    assayDiffRatePpm: h.delivered === 0 ? 0 : Math.floor((h.discrepancies * 1_000_000) / h.delivered),
    trades: terminal,
  };
}

/** Lots trade in mg 750-eq for gold counterparties, whole coins for coin dealers. */
export function unitOfType(type: CounterpartyType): MetalUnit {
  return type === 'COIN' ? 'EMAMI_PC' : 'XAU750_MG';
}

/** ACTIVE and LIMITED may trade (LIMITED is a warning; proposals skip it); SUSPENDED may not. */
export function canTrade(status: CounterpartyStatus): boolean {
  return status !== 'SUSPENDED';
}

export function creditHeadroom(limit: bigint, used: bigint): bigint {
  return limit > used ? limit - used : 0n;
}
