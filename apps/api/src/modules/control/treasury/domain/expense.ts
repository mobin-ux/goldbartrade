import type { CapitalDirection } from '../../../../db/types.js';
import type { JournalLine } from '../../../money-core/ledger/domain/ledger.domain.js';

/** Expense (P5-10): the operating bank pays; `expenses` is a debit-normal cost account. */
export function expenseJournalLines(amountIrr: bigint, accounts: { expenses: string; operatingBank: string }): JournalLine[] {
  if (amountIrr <= 0n) throw new RangeError('expense amount must be positive');
  return [
    { accountId: accounts.expenses, unit: 'IRR', side: 'debit', amount: amountIrr },
    { accountId: accounts.operatingBank, unit: 'IRR', side: 'credit', amount: amountIrr },
  ];
}

export function capitalJournalType(direction: CapitalDirection): 'CAPITAL_INJECTION' | 'CAPITAL_WITHDRAWAL' {
  return direction === 'INJECTION' ? 'CAPITAL_INJECTION' : 'CAPITAL_WITHDRAWAL';
}

/** Capital (P5-10): an injection raises the operating bank against `capital`; a withdrawal lowers it. */
export function capitalJournalLines(
  direction: CapitalDirection,
  amountIrr: bigint,
  accounts: { capital: string; operatingBank: string },
): JournalLine[] {
  if (amountIrr <= 0n) throw new RangeError('capital amount must be positive');
  const [debit, credit] = direction === 'INJECTION' ? [accounts.operatingBank, accounts.capital] : [accounts.capital, accounts.operatingBank];
  return [
    { accountId: debit, unit: 'IRR', side: 'debit', amount: amountIrr },
    { accountId: credit, unit: 'IRR', side: 'credit', amount: amountIrr },
  ];
}

/**
 * P5-17: owners may take capital out only from free company cash, i.e. after the operating bank
 * still covers any customer-funds shortfall and hedge cash payable (`freeLiquidity` ≥ amount).
 */
export function capitalWithdrawalAllowed(freeLiquidityIrr: bigint, amountIrr: bigint): boolean {
  return freeLiquidityIrr >= amountIrr;
}
