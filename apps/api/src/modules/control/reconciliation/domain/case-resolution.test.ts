import { describe, expect, it } from 'vitest';
import {
  blockingTotal,
  carryForwardCheck,
  correctionBankKind,
  correctionLines,
  correctionTemplate,
  daysBetween,
  isOverdue,
  transferCovers,
} from './case-resolution.js';

const line = (amount: bigint, state: 'OPEN' | 'CARRIED_FORWARD' | 'RESOLVED' = 'OPEN') => ({ kind: 'BANK_UNMATCHED_LINE' as const, state, amount });

describe('bank correction templates (P5-25)', () => {
  it('books money in against suspense only', () => {
    expect(correctionTemplate(line(500n), 'suspense')).toEqual({ template: 'BANK_IN_TO_SUSPENSE', bankNetIrr: 500n });
    expect(correctionTemplate(line(500n), 'expenses')).toHaveProperty('refused');
  });

  it('books money out as an expense or as clearing suspense', () => {
    expect(correctionTemplate(line(-50n), 'expenses')).toEqual({ template: 'BANK_OUT_TO_EXPENSES', bankNetIrr: -50n });
    expect(correctionTemplate(line(-50n), 'suspense')).toEqual({ template: 'BANK_OUT_FROM_SUSPENSE', bankNetIrr: -50n });
  });

  it('covers balance differences, and nothing that is not a bank difference', () => {
    expect(correctionTemplate({ kind: 'BANK_BALANCE_DIFF', state: 'OPEN', amount: -1_000n }, 'expenses')).toMatchObject({ bankNetIrr: -1_000n });
    for (const kind of ['BANK_UNMATCHED_JOURNAL', 'SEGREGATION_SHORTFALL', 'VAULT_COUNT_MISSING', 'LEDGER_SNAPSHOT_DIFF'] as const) {
      expect(correctionTemplate({ kind, state: 'OPEN', amount: -1n }, 'expenses')).toHaveProperty('refused');
    }
    expect(correctionTemplate(line(-5n, 'RESOLVED'), 'expenses')).toHaveProperty('refused');
    expect(correctionTemplate(line(-5n, 'CARRIED_FORWARD'), 'expenses')).not.toHaveProperty('refused');
  });

  it('moves the bank by exactly the figure and balances', () => {
    expect(correctionLines(-50n, { bank: 'B', counter: 'E' })).toEqual([
      { accountId: 'E', unit: 'IRR', side: 'debit', amount: 50n },
      { accountId: 'B', unit: 'IRR', side: 'credit', amount: 50n },
    ]);
    expect(correctionLines(7n, { bank: 'B', counter: 'S' }).map((l) => [l.accountId, l.side])).toEqual([
      ['B', 'debit'],
      ['S', 'credit'],
    ]);
    expect(() => correctionLines(0n, { bank: 'B', counter: 'S' })).toThrow(RangeError);
  });

  it('knows which bank a case concerns', () => {
    expect(correctionBankKind('BANK_UNMATCHED_LINE', 'line-id', 'customer_funds_bank')).toBe('customer_funds_bank');
    expect(correctionBankKind('BANK_BALANCE_DIFF', 'operating_bank', null)).toBe('operating_bank');
    expect(correctionBankKind('BANK_BALANCE_DIFF', 'something', null)).toBeNull();
  });
});

describe('carry-forward of timing items (P5-22)', () => {
  const item = { kind: 'BANK_UNMATCHED_JOURNAL' as const, state: 'OPEN' as const, businessDate: '2025-01-30', refKey: 'j:operating_bank' };

  it('accepts a date after the day within the limit, across a month end', () => {
    expect(daysBetween('2025-01-30', '2025-02-02')).toBe(3);
    expect(carryForwardCheck(item, '2025-02-02', 3)).toBeNull();
    expect(carryForwardCheck({ ...item, state: 'CARRIED_FORWARD' }, '2025-01-31', 3)).toBeNull();
  });

  it('refuses the same day, a date past the limit, a resolved case and anything but a timing item', () => {
    expect(carryForwardCheck(item, '2025-01-30', 3)).toHaveProperty('refused');
    expect(carryForwardCheck(item, '2025-02-03', 3)).toHaveProperty('refused');
    expect(carryForwardCheck({ ...item, state: 'RESOLVED' }, '2025-01-31', 3)).toHaveProperty('refused');
    expect(carryForwardCheck({ ...item, kind: 'BANK_BALANCE_DIFF' }, '2025-01-31', 3)).toHaveProperty('refused');
  });

  it('carries a counterparty difference, never an unattributed one (P5-26)', () => {
    expect(carryForwardCheck({ ...item, kind: 'COUNTERPARTY_DIFF', refKey: 'cp:XAU750_MG' }, '2025-01-31', 3)).toBeNull();
    expect(carryForwardCheck({ ...item, kind: 'COUNTERPARTY_DIFF', refKey: 'unattributed:IRR' }, '2025-01-31', 3)).toHaveProperty('refused');
    expect(carryForwardCheck({ ...item, kind: 'COUNTERPARTY_STATEMENT_MISSING', refKey: 'cp:IRR' }, '2025-01-31', 3)).toHaveProperty('refused');
  });

  it('is overdue from its expected date on', () => {
    expect(isOverdue('CARRIED_FORWARD', '2025-02-01', '2025-01-31')).toBe(false);
    expect(isOverdue('CARRIED_FORWARD', '2025-02-01', '2025-02-01')).toBe(true);
    expect(isOverdue('OPEN', null, '2025-02-01')).toBe(false);
  });
});

describe('segregation settled by a transfer (P5-24)', () => {
  const shortfall = { kind: 'SEGREGATION_SHORTFALL' as const, state: 'OPEN' as const, amount: -100n };
  const excess = { kind: 'SEGREGATION_EXCESS' as const, state: 'OPEN' as const, amount: 100n };
  const topUp = { direction: 'TOP_UP_CUSTOMER_FUNDS' as const, amountIrr: 100n, executed: true, afterCutoff: true };

  it('a top-up of at least the shortfall covers it', () => {
    expect(transferCovers(shortfall, topUp, 0n)).toBeNull();
    expect(transferCovers(shortfall, { ...topUp, amountIrr: 99n }, 0n)).toHaveProperty('refused');
    expect(transferCovers(shortfall, { ...topUp, direction: 'SWEEP_TO_OPERATING' }, 0n)).toHaveProperty('refused');
  });

  it('a sweep of at least the excess above the allowance covers it', () => {
    const sweep = { ...topUp, direction: 'SWEEP_TO_OPERATING' as const, amountIrr: 60n };
    expect(transferCovers(excess, sweep, 40n)).toBeNull();
    expect(transferCovers(excess, { ...sweep, amountIrr: 59n }, 40n)).toHaveProperty('refused');
  });

  it('needs an executed transfer after the cutoff, on a live segregation case', () => {
    expect(transferCovers(shortfall, { ...topUp, executed: false }, 0n)).toHaveProperty('refused');
    expect(transferCovers(shortfall, { ...topUp, afterCutoff: false }, 0n)).toHaveProperty('refused');
    expect(transferCovers({ ...shortfall, state: 'RESOLVED' }, topUp, 0n)).toHaveProperty('refused');
    expect(transferCovers({ ...shortfall, kind: 'BANK_BALANCE_DIFF' }, topUp, 0n)).toHaveProperty('refused');
  });
});

describe('day close blockers (P5-6)', () => {
  it('adds every source', () => {
    expect(blockingTotal({ openCases: 1, overdueCarried: 2, ledgerFindings: 3, inventoryItems: 4 })).toBe(10);
    expect(blockingTotal({ openCases: 0, overdueCarried: 0, ledgerFindings: 0, inventoryItems: 0 })).toBe(0);
  });
});
