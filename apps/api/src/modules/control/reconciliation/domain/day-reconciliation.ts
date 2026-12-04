import type { BusinessDayState, LedgerUnit, ReconciliationCaseKind } from '../../../../db/types.js';

/**
 * Pure rules of the nightly reconciliation (P5-4…P5-6, ADR 0010). The run gathers facts at the
 * day's cutoff; these functions turn them into findings and the day's state.
 */

/** A problem the run found on a day; `refKey` identifies it within the day and kind. */
export interface Finding {
  kind: ReconciliationCaseKind;
  refKey: string;
  unit: LedgerUnit;
  amount: bigint;
}

export interface LiveCase {
  id: string;
  kind: ReconciliationCaseKind;
  refKey: string;
  state: 'OPEN' | 'CARRIED_FORWARD';
  amount: bigint;
}

export const findingKey = (f: Pick<Finding, 'kind' | 'refKey'>): string => `${f.kind}|${f.refKey}`;

/** A case a person resolved with evidence (ADR 0011): the same figure found again stays settled. */
export interface SettledCase {
  kind: ReconciliationCaseKind;
  refKey: string;
  amount: bigint;
}

/**
 * What a run changes (ADR 0011): findings without a live case are opened, unless a person already
 * settled that very problem with the same figure; live cases (OPEN or carried forward) the run no
 * longer finds are resolved. A finding that already has a live case with the same figure is not
 * repeated; one whose figure changed (a revised counterparty statement, a new balance difference)
 * replaces it, so a case never shows a stale amount. Resolutions are applied before openings.
 */
export function planCaseChanges(
  findings: readonly Finding[],
  live: readonly LiveCase[],
  settled: readonly SettledCase[] = [],
): { open: Finding[]; resolve: LiveCase[] } {
  const withFigure = (c: Pick<Finding, 'kind' | 'refKey' | 'amount'>): string => `${findingKey(c)}|${c.amount.toString()}`;
  const liveFigures = new Set(live.map(withFigure));
  const settledFigures = new Set(settled.map(withFigure));
  const foundFigures = new Set(findings.map(withFigure));
  const open: Finding[] = [];
  const seen = new Set<string>();
  for (const f of findings) {
    const key = findingKey(f);
    if (liveFigures.has(withFigure(f)) || seen.has(key) || settledFigures.has(withFigure(f))) continue;
    seen.add(key);
    open.push(f);
  }
  return { open, resolve: live.filter((c) => !foundFigures.has(withFigure(c))) };
}

/**
 * Segregation at the cutoff (P5-1, P5-3): gap = customer-funds bank − customer Rial liabilities.
 * Below zero is a shortfall; above the allowed excess is an excess. Both are signed by the gap.
 */
export function segregationFindings(gapIrr: bigint, maxExcessIrr: bigint): Finding[] {
  if (maxExcessIrr < 0n) throw new RangeError('the allowed excess cannot be negative');
  if (gapIrr < 0n) return [{ kind: 'SEGREGATION_SHORTFALL', refKey: 'customer_funds', unit: 'IRR', amount: gapIrr }];
  if (gapIrr > maxExcessIrr) return [{ kind: 'SEGREGATION_EXCESS', refKey: 'customer_funds', unit: 'IRR', amount: gapIrr }];
  return [];
}

/**
 * Level-based bank proof for one ledger kind at the cutoff (ADR 0010): what the bank holds, less what
 * the ledger holds, must be explained by lines without a journal yet and journals without a line yet.
 * `unmatchedLinesIrr` is signed (credit +); `unmatchedJournalsIrr` is the journals' net on the bank
 * account (debit +). The result is the unexplained remainder; zero means the account is proven.
 */
export function bankUnexplained(f: { bankIrr: bigint; ledgerIrr: bigint; unmatchedLinesIrr: bigint; unmatchedJournalsIrr: bigint }): bigint {
  return f.bankIrr - f.ledgerIrr - f.unmatchedLinesIrr + f.unmatchedJournalsIrr;
}

/**
 * Milliseconds of `[from, to)` not covered by any of the periods (which never overlap for one
 * account, P5-20). Zero means the window is fully covered by statements.
 */
export function uncoveredMs(window: { from: Date; to: Date }, periods: ReadonlyArray<{ from: Date; to: Date }>): number {
  const start = window.from.getTime();
  const end = window.to.getTime();
  if (start >= end) throw new RangeError('empty window');
  const clipped = periods
    .map((p) => ({ from: Math.max(start, p.from.getTime()), to: Math.min(end, p.to.getTime()) }))
    .filter((p) => p.from < p.to)
    .sort((a, b) => a.from - b.from);
  let cursor = start;
  let gap = 0;
  for (const p of clipped) {
    if (p.from > cursor) gap += p.from - cursor;
    cursor = Math.max(cursor, p.to);
  }
  return gap + Math.max(0, end - cursor);
}

/**
 * The day's state after a run (ADR 0010): nothing blocking reconciles an OPEN day; anything blocking
 * reopens a RECONCILED or CLOSE_REQUESTED day. A CLOSED day never reaches a run.
 */
export function dayStateAfterRun(state: Exclude<BusinessDayState, 'CLOSED'>, blocking: number): Exclude<BusinessDayState, 'CLOSED'> {
  if (blocking < 0) throw new RangeError('blocking count cannot be negative');
  if (blocking > 0) return 'OPEN';
  return state === 'OPEN' ? 'RECONCILED' : state;
}
