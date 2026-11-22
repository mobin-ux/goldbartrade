import type { WithdrawalState } from '../../../../db/types.js';
import { defineStateMachine } from '../../common/state-machine.js';

export type WithdrawalEvent = 'hold' | 'clear' | 'release' | 'firstApprove' | 'pay' | 'return' | 'cancel';

export const WITHDRAWAL_STATES: readonly WithdrawalState[] = [
  'REQUESTED',
  'ON_HOLD',
  'READY',
  'SECOND_APPROVAL',
  'PAID',
  'RETURNED',
  'CANCELLED',
];

export const WITHDRAWAL_EVENTS: readonly WithdrawalEvent[] = [
  'hold',
  'clear',
  'release',
  'firstApprove',
  'pay',
  'return',
  'cancel',
];

/**
 * REQUESTED -> ON_HOLD -> READY -> SECOND_APPROVAL -> PAID | RETURNED (brief §10), plus CANCELLED
 * by the customer. `pay` from READY is only allowed at or under the single-approver cap (checked by
 * the service); above it the path goes through SECOND_APPROVAL and a second person.
 */
export const withdrawalMachine = defineStateMachine<WithdrawalState, WithdrawalEvent>('withdrawal', {
  REQUESTED: { hold: 'ON_HOLD', clear: 'READY', cancel: 'CANCELLED' },
  ON_HOLD: { release: 'READY', return: 'RETURNED', cancel: 'CANCELLED' },
  READY: { firstApprove: 'SECOND_APPROVAL', pay: 'PAID', return: 'RETURNED', cancel: 'CANCELLED' },
  SECOND_APPROVAL: { pay: 'PAID', return: 'RETURNED' },
  PAID: {},
  RETURNED: {},
  CANCELLED: {},
});

/** Locked decision P2-6: cancel only in REQUESTED / ON_HOLD / READY and before a payout batch. */
export function customerMayCancel(state: WithdrawalState, payoutBatchId: string | null): boolean {
  return payoutBatchId === null && withdrawalMachine.can(state, 'cancel');
}

export type NoTradeRule = 'manual_review' | 'hold_24h' | 'none';

export function parseNoTradeRule(value: string): NoTradeRule {
  if (value === 'manual_review' || value === 'hold_24h' || value === 'none') {
    return value;
  }
  // Unknown configuration falls back to the safest behaviour.
  return 'manual_review';
}

export type NoTradeDecision =
  | { event: 'clear' }
  | { event: 'hold'; holdReason: 'NO_TRADE_MANUAL_REVIEW' }
  | { event: 'hold'; holdReason: 'NO_TRADE_TIMED_HOLD'; holdHours: number };

/** Deposited funds withdrawn without trading follow the configured rule (brief §10). */
export function decideNoTrade(rule: NoTradeRule, depositedWithoutTrading: boolean, holdHours: number): NoTradeDecision {
  if (!depositedWithoutTrading || rule === 'none') {
    return { event: 'clear' };
  }
  if (rule === 'hold_24h') {
    return { event: 'hold', holdReason: 'NO_TRADE_TIMED_HOLD', holdHours };
  }
  return { event: 'hold', holdReason: 'NO_TRADE_MANUAL_REVIEW' };
}
