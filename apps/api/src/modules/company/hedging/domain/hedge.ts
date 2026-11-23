import type { QuoteUnit } from '@sharghi/money';
import type { HedgeCashLegState, HedgeGoldLegState, HedgeTradeState, MetalUnit, TradeSide } from '../../../../db/types.js';
import { defineStateMachine } from '../../../customer-access/common/state-machine.js';
import type { JournalLine } from '../../../money-core/ledger/domain/ledger.domain.js';

/** Hedge trade (plan §2): settles when both legs are done; cancel only before either leg moved. */
export const hedgeTradeStateMachine = defineStateMachine<HedgeTradeState, 'settle' | 'discrepancy' | 'cancel'>('hedge_trade', {
  OPEN: { settle: 'SETTLED', discrepancy: 'DISCREPANCY', cancel: 'CANCELLED' },
  DISCREPANCY: { settle: 'SETTLED' },
  SETTLED: {},
  CANCELLED: {},
});

export const cashLegStateMachine = defineStateMachine<HedgeCashLegState, 'pay' | 'receive' | 'cancel'>('hedge_cash_leg', {
  PENDING: { pay: 'PAID', receive: 'RECEIVED', cancel: 'CANCELLED' },
  PAID: {},
  RECEIVED: {},
  CANCELLED: {},
});

export const goldLegStateMachine = defineStateMachine<HedgeGoldLegState, 'deliver' | 'discrepancy' | 'settle_discrepancy' | 'cancel'>('hedge_gold_leg', {
  PENDING_DELIVERY: { deliver: 'DELIVERED', discrepancy: 'DISCREPANCY', cancel: 'CANCELLED' },
  DISCREPANCY: { settle_discrepancy: 'DISCREPANCY_SETTLED' },
  DELIVERED: {},
  DISCREPANCY_SETTLED: {},
  CANCELLED: {},
});

/** Trade state implied by its legs (OPEN until cash is done and metal has arrived / left). */
export function tradeStateFromLegs(cash: HedgeCashLegState, gold: HedgeGoldLegState): HedgeTradeState {
  const cashDone = cash === 'PAID' || cash === 'RECEIVED';
  if (cash === 'CANCELLED' || gold === 'CANCELLED') return 'CANCELLED';
  if (!cashDone) return 'OPEN';
  if (gold === 'DELIVERED' || gold === 'DISCREPANCY_SETTLED') return 'SETTLED';
  if (gold === 'DISCREPANCY') return 'DISCREPANCY';
  return 'OPEN';
}

export const quoteUnitOf = (unit: MetalUnit): QuoteUnit => (unit === 'XAU750_MG' ? 'GOLD' : 'COIN');
export const positionAccountOf = (unit: MetalUnit): 'trading_position_xau' | 'trading_position_emami' =>
  unit === 'XAU750_MG' ? 'trading_position_xau' : 'trading_position_emami';
export const vaultAccountOfUnit = (unit: MetalUnit): 'vault_gold' | 'vault_coin' => (unit === 'XAU750_MG' ? 'vault_gold' : 'vault_coin');

/** Resolves a company account kind/unit to its id. */
export type AccountIdOf = (kind: string, unit: 'IRR' | MetalUnit) => string;

/**
 * Opening journal: the commitment on both units through the trading positions.
 * BUY: we are owed metal and owe cash. SELL: we owe metal and are owed cash.
 */
export function openJournalLines(side: TradeSide, unit: MetalUnit, quantity: bigint, totalIrr: bigint, acc: AccountIdOf): JournalLine[] {
  const pos = acc(positionAccountOf(unit), unit);
  const posIrr = acc('trading_position_irr', 'IRR');
  if (side === 'BUY') {
    return [
      { accountId: acc('counterparty_gold_receivable', unit), unit, side: 'debit', amount: quantity },
      { accountId: pos, unit, side: 'credit', amount: quantity },
      { accountId: posIrr, unit: 'IRR', side: 'debit', amount: totalIrr },
      { accountId: acc('counterparty_cash_payable', 'IRR'), unit: 'IRR', side: 'credit', amount: totalIrr },
    ];
  }
  return [
    { accountId: pos, unit, side: 'debit', amount: quantity },
    { accountId: acc('counterparty_gold_payable', unit), unit, side: 'credit', amount: quantity },
    { accountId: acc('counterparty_cash_receivable', 'IRR'), unit: 'IRR', side: 'debit', amount: totalIrr },
    { accountId: posIrr, unit: 'IRR', side: 'credit', amount: totalIrr },
  ];
}

/** Cash leg: pay what we owe (BUY) or collect what we are owed (SELL). */
export function cashLegLines(side: TradeSide, totalIrr: bigint, acc: AccountIdOf): JournalLine[] {
  const bank = acc('operating_bank', 'IRR');
  return side === 'BUY'
    ? [
        { accountId: acc('counterparty_cash_payable', 'IRR'), unit: 'IRR', side: 'debit', amount: totalIrr },
        { accountId: bank, unit: 'IRR', side: 'credit', amount: totalIrr },
      ]
    : [
        { accountId: bank, unit: 'IRR', side: 'debit', amount: totalIrr },
        { accountId: acc('counterparty_cash_receivable', 'IRR'), unit: 'IRR', side: 'credit', amount: totalIrr },
      ];
}

/**
 * Gold leg: the vault moves by what was actually weighed (`actual`), the receivable / payable
 * clears the expected quantity, and the difference goes to the trading position (it is settled in
 * Rial later, P4-9).
 */
export function goldLegLines(side: TradeSide, unit: MetalUnit, expected: bigint, actual: bigint, acc: AccountIdOf): JournalLine[] {
  const vault = acc(vaultAccountOfUnit(unit), unit);
  const pos = acc(positionAccountOf(unit), unit);
  const diff = actual - expected;
  const lines: JournalLine[] =
    side === 'BUY'
      ? [
          { accountId: vault, unit, side: 'debit', amount: actual },
          { accountId: acc('counterparty_gold_receivable', unit), unit, side: 'credit', amount: expected },
        ]
      : [
          { accountId: acc('counterparty_gold_payable', unit), unit, side: 'debit', amount: expected },
          { accountId: vault, unit, side: 'credit', amount: actual },
        ];
  if (diff !== 0n) {
    // BUY: more metal in than owed → credit the position. SELL: more metal out than owed → debit it.
    const extraIsCredit = side === 'BUY' ? diff > 0n : diff < 0n;
    lines.push({ accountId: pos, unit, side: extraIsCredit ? 'credit' : 'debit', amount: diff < 0n ? -diff : diff });
  }
  return lines;
}

export interface DeliveryCheck {
  discrepancy: bigint;
  withinTolerance: boolean;
}

/** |actual − expected| ≤ tolerance → DELIVERED (difference noted); beyond → DISCREPANCY. */
export function checkDelivery(expected: bigint, actual: bigint, tolerance: bigint): DeliveryCheck {
  const discrepancy = actual - expected;
  const abs = discrepancy < 0n ? -discrepancy : discrepancy;
  return { discrepancy, withinTolerance: abs <= tolerance };
}
