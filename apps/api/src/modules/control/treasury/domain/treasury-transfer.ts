import type { TreasuryTransferDirection, TreasuryTransferState } from '../../../../db/types.js';
import { defineStateMachine } from '../../../customer-access/common/state-machine.js';
import type { JournalLine } from '../../../money-core/ledger/domain/ledger.domain.js';

export type TreasuryTransferEvent = 'execute' | 'cancel';

/**
 * Treasury transfer between the two real company bank accounts (P5-1). REQUESTED is the PENDING
 * TREASURY_TRANSFER approval; the row exists from approval on.
 */
export const treasuryTransferMachine = defineStateMachine<TreasuryTransferState, TreasuryTransferEvent>('treasury_transfer', {
  APPROVED: { execute: 'EXECUTED', cancel: 'CANCELLED' },
  EXECUTED: {},
  CANCELLED: {},
});

/** Ledger kind the money leaves. */
export function sourceLedgerKind(direction: TreasuryTransferDirection): 'customer_funds_bank' | 'operating_bank' {
  return direction === 'SWEEP_TO_OPERATING' ? 'customer_funds_bank' : 'operating_bank';
}

/**
 * Both bank accounts are debit-normal assets: debit the receiving account, credit the source.
 * The journal never touches a customer account or any revenue / result account.
 */
export function transferJournalLines(
  direction: TreasuryTransferDirection,
  amountIrr: bigint,
  accounts: { customerFundsBank: string; operatingBank: string },
): JournalLine[] {
  if (amountIrr <= 0n) {
    throw new RangeError('transfer amount must be positive');
  }
  const [to, from] =
    direction === 'SWEEP_TO_OPERATING'
      ? [accounts.operatingBank, accounts.customerFundsBank]
      : [accounts.customerFundsBank, accounts.operatingBank];
  return [
    { accountId: to, unit: 'IRR', side: 'debit', amount: amountIrr },
    { accountId: from, unit: 'IRR', side: 'credit', amount: amountIrr },
  ];
}
