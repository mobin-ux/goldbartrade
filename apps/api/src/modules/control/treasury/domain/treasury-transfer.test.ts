import { describe, expect, it } from 'vitest';
import { IllegalTransitionError } from '../../../customer-access/common/state-machine.js';
import { sourceLedgerKind, transferJournalLines, treasuryTransferMachine } from './treasury-transfer.js';

const accounts = { customerFundsBank: 'cf', operatingBank: 'op' };

describe('treasury transfer (P5-1)', () => {
  it('APPROVED may execute or cancel; terminal states accept nothing', () => {
    expect(treasuryTransferMachine.next('APPROVED', 'execute')).toBe('EXECUTED');
    expect(treasuryTransferMachine.next('APPROVED', 'cancel')).toBe('CANCELLED');
    for (const state of ['EXECUTED', 'CANCELLED'] as const) {
      expect(treasuryTransferMachine.isTerminal(state)).toBe(true);
      for (const event of ['execute', 'cancel'] as const) {
        expect(() => treasuryTransferMachine.next(state, event)).toThrow(IllegalTransitionError);
      }
    }
  });

  it('a sweep moves money from the customer-funds bank to the operating bank', () => {
    expect(sourceLedgerKind('SWEEP_TO_OPERATING')).toBe('customer_funds_bank');
    expect(transferJournalLines('SWEEP_TO_OPERATING', 500n, accounts)).toEqual([
      { accountId: 'op', unit: 'IRR', side: 'debit', amount: 500n },
      { accountId: 'cf', unit: 'IRR', side: 'credit', amount: 500n },
    ]);
  });

  it('a top-up moves money from the operating bank to the customer-funds bank', () => {
    expect(sourceLedgerKind('TOP_UP_CUSTOMER_FUNDS')).toBe('operating_bank');
    expect(transferJournalLines('TOP_UP_CUSTOMER_FUNDS', 500n, accounts)).toEqual([
      { accountId: 'cf', unit: 'IRR', side: 'debit', amount: 500n },
      { accountId: 'op', unit: 'IRR', side: 'credit', amount: 500n },
    ]);
  });

  it('refuses a non-positive amount', () => {
    expect(() => transferJournalLines('SWEEP_TO_OPERATING', 0n, accounts)).toThrow(RangeError);
  });
});
