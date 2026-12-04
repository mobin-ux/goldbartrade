import { describe, expect, it } from 'vitest';
import { bankUnexplained, dayStateAfterRun, planCaseChanges, segregationFindings, uncoveredMs, type Finding, type LiveCase } from './day-reconciliation.js';

const line = (refKey: string, amount = -5n): Finding => ({ kind: 'BANK_UNMATCHED_LINE', refKey, unit: 'IRR', amount });
const live = (id: string, refKey: string, state: LiveCase['state'] = 'OPEN', amount = -5n): LiveCase => ({ id, kind: 'BANK_UNMATCHED_LINE', refKey, state, amount });

describe('reconciliation case changes', () => {
  it('opens new problems once and resolves open cases no longer found', () => {
    const plan = planCaseChanges([line('a'), line('b'), line('b')], [live('1', 'a'), live('2', 'gone')]);
    expect(plan.open.map((f) => f.refKey)).toEqual(['b']);
    expect(plan.resolve.map((c) => c.id)).toEqual(['2']);
  });

  it('keeps a carried-forward case still found, and resolves one whose item has arrived (ADR 0011)', () => {
    const plan = planCaseChanges([line('c')], [live('3', 'c', 'CARRIED_FORWARD'), live('4', 'd', 'CARRIED_FORWARD')]);
    expect(plan.open).toEqual([]);
    expect(plan.resolve.map((c) => c.id)).toEqual(['4']);
  });

  it('never reopens what a person settled with the same figure, but a new figure is a new problem', () => {
    const settled = [{ kind: 'BANK_BALANCE_DIFF' as const, refKey: 'operating_bank', amount: -1_000n }];
    const same: Finding = { kind: 'BANK_BALANCE_DIFF', refKey: 'operating_bank', unit: 'IRR', amount: -1_000n };
    expect(planCaseChanges([same], [], settled).open).toEqual([]);
    expect(planCaseChanges([{ ...same, amount: -1_001n }], [], settled).open).toHaveLength(1);
  });

  it('replaces a live case whose figure changed', () => {
    const plan = planCaseChanges([line('a', -7n)], [live('1', 'a')]);
    expect(plan.resolve.map((c) => c.id)).toEqual(['1']);
    expect(plan.open.map((f) => f.amount)).toEqual([-7n]);
  });

  it('tells kinds apart for the same reference', () => {
    const plan = planCaseChanges([{ kind: 'BANK_UNMATCHED_JOURNAL', refKey: 'a', unit: 'IRR', amount: 1n }], [live('1', 'a')]);
    expect(plan.open).toHaveLength(1);
    expect(plan.resolve.map((c) => c.id)).toEqual(['1']);
  });
});

describe('segregation at the cutoff (P5-1, P5-3)', () => {
  it.each([
    [-1n, 0n, 'SEGREGATION_SHORTFALL'],
    [1n, 0n, 'SEGREGATION_EXCESS'],
    [100n, 99n, 'SEGREGATION_EXCESS'],
  ] as const)('gap %s with excess allowance %s → %s', (gap, max, kind) => {
    expect(segregationFindings(gap, max)).toEqual([{ kind, refKey: 'customer_funds', unit: 'IRR', amount: gap }]);
  });

  it('is clean at zero or within the allowance', () => {
    expect(segregationFindings(0n, 0n)).toEqual([]);
    expect(segregationFindings(99n, 99n)).toEqual([]);
  });

  it('refuses a negative allowance', () => {
    expect(() => segregationFindings(0n, -1n)).toThrow(RangeError);
  });
});

describe('bank proof (ADR 0010)', () => {
  it('is zero when timing items explain the difference', () => {
    // bank paid a 50 payout the ledger has not posted (line −50), ledger posted a 30 expense the bank has not shown (journal −30)
    expect(bankUnexplained({ bankIrr: 1_000n - 50n, ledgerIrr: 1_000n - 30n, unmatchedLinesIrr: -50n, unmatchedJournalsIrr: -30n })).toBe(0n);
  });

  it('reports what nothing explains, signed bank minus ledger', () => {
    expect(bankUnexplained({ bankIrr: 990n, ledgerIrr: 1_000n, unmatchedLinesIrr: 0n, unmatchedJournalsIrr: 0n })).toBe(-10n);
  });
});

describe('statement coverage', () => {
  const day = { from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-02T00:00:00Z') };
  const at = (h: number) => new Date(Date.UTC(2026, 11, 1, h));

  it('is fully covered by one or several adjacent statements', () => {
    expect(uncoveredMs(day, [{ from: at(-24), to: at(48) }])).toBe(0);
    expect(uncoveredMs(day, [{ from: at(12), to: at(24) }, { from: at(0), to: at(12) }])).toBe(0);
  });

  it('measures gaps at the start, middle and end', () => {
    expect(uncoveredMs(day, [{ from: at(1), to: at(10) }, { from: at(12), to: at(23) }])).toBe(4 * 3_600_000);
    expect(uncoveredMs(day, [])).toBe(24 * 3_600_000);
  });
});

describe('day state after a run', () => {
  it('reconciles an open day with nothing blocking, and reopens on anything blocking', () => {
    expect(dayStateAfterRun('OPEN', 0)).toBe('RECONCILED');
    expect(dayStateAfterRun('RECONCILED', 0)).toBe('RECONCILED');
    expect(dayStateAfterRun('CLOSE_REQUESTED', 0)).toBe('CLOSE_REQUESTED');
    expect(dayStateAfterRun('RECONCILED', 2)).toBe('OPEN');
    expect(dayStateAfterRun('CLOSE_REQUESTED', 1)).toBe('OPEN');
  });
});
