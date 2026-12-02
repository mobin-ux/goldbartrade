import { describe, expect, it } from 'vitest';
import { capitalJournalLines, capitalJournalType, capitalWithdrawalAllowed, expenseJournalLines } from './expense.js';

describe('expenses and capital (P5-10, P5-17)', () => {
  it('an expense debits the expenses account and credits the operating bank', () => {
    expect(expenseJournalLines(1_000n, { expenses: 'ex', operatingBank: 'op' })).toEqual([
      { accountId: 'ex', unit: 'IRR', side: 'debit', amount: 1_000n },
      { accountId: 'op', unit: 'IRR', side: 'credit', amount: 1_000n },
    ]);
    expect(() => expenseJournalLines(0n, { expenses: 'ex', operatingBank: 'op' })).toThrow(RangeError);
  });

  it('an injection raises the operating bank against capital; a withdrawal reverses it', () => {
    const accounts = { capital: 'cap', operatingBank: 'op' };
    expect(capitalJournalType('INJECTION')).toBe('CAPITAL_INJECTION');
    expect(capitalJournalLines('INJECTION', 5n, accounts)).toEqual([
      { accountId: 'op', unit: 'IRR', side: 'debit', amount: 5n },
      { accountId: 'cap', unit: 'IRR', side: 'credit', amount: 5n },
    ]);
    expect(capitalJournalType('WITHDRAWAL')).toBe('CAPITAL_WITHDRAWAL');
    expect(capitalJournalLines('WITHDRAWAL', 5n, accounts)).toEqual([
      { accountId: 'cap', unit: 'IRR', side: 'debit', amount: 5n },
      { accountId: 'op', unit: 'IRR', side: 'credit', amount: 5n },
    ]);
    expect(() => capitalJournalLines('WITHDRAWAL', -1n, accounts)).toThrow(RangeError);
  });

  it('a capital withdrawal must fit inside free company cash', () => {
    expect(capitalWithdrawalAllowed(1_000n, 1_000n)).toBe(true);
    expect(capitalWithdrawalAllowed(999n, 1_000n)).toBe(false);
    expect(capitalWithdrawalAllowed(-5n, 1n)).toBe(false);
  });
});
