import { tomanToRial } from '@sharghi/money';
import type { DepositCardCheck, DepositRejectReason, DepositState, DepositStatementCheck } from '../../../../db/types.js';
import { defineStateMachine } from '../../common/state-machine.js';

export type DepositEvent =
  | 'startReview'
  | 'cardVerified'
  | 'firstApprove'
  | 'approve'
  | 'secondApprove'
  | 'reject';

export const DEPOSIT_STATES: readonly DepositState[] = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'AWAITING_STATEMENT',
  'FIRST_APPROVED',
  'APPROVED',
  'REJECTED',
];

export const DEPOSIT_EVENTS: readonly DepositEvent[] = [
  'startReview',
  'cardVerified',
  'firstApprove',
  'approve',
  'secondApprove',
  'reject',
];

/**
 * SUBMITTED -> UNDER_REVIEW -> AWAITING_STATEMENT -> FIRST_APPROVED -> APPROVED | REJECTED (brief §10).
 * `approve` (single approver) is legal from AWAITING_STATEMENT only when the amount is at or under the
 * single-approver cap; above it the path must go through FIRST_APPROVED and a second person.
 */
export const depositMachine = defineStateMachine<DepositState, DepositEvent>('deposit', {
  SUBMITTED: { startReview: 'UNDER_REVIEW', reject: 'REJECTED' },
  UNDER_REVIEW: { cardVerified: 'AWAITING_STATEMENT', reject: 'REJECTED' },
  AWAITING_STATEMENT: { firstApprove: 'FIRST_APPROVED', approve: 'APPROVED', reject: 'REJECTED' },
  FIRST_APPROVED: { secondApprove: 'APPROVED', reject: 'REJECTED' },
  APPROVED: {},
  REJECTED: {},
});

/**
 * Approval is impossible until every check is green, including a matched statement row, or a named
 * person's word that there is none (P6-66).
 */
export function depositChecksPassed(d: {
  cardCheck: DepositCardCheck;
  statementCheck: DepositStatementCheck;
  statementRowId: string | null;
}): boolean {
  return d.cardCheck === 'PASS' && (d.statementCheck === 'WAIVED' || (d.statementCheck === 'MATCHED' && d.statementRowId !== null));
}

/** Above the single-approver cap (Toman setting) a second approver is required. */
export function requiresSecondApproval(amountIrr: bigint, singleApproverCapToman: bigint): boolean {
  return amountIrr > tomanToRial(singleApproverCapToman);
}

/**
 * May the customer register the same transfer again after this rejection (brief §10: the customer
 * sees the reason and can correct it)? Not after a third-party payment, which goes back to its
 * card, nor after a duplicate. Migration 035's unique index states the same rule.
 */
export function customerCanCorrect(reason: DepositRejectReason): boolean {
  return reason !== 'CARD_OWNER_MISMATCH' && reason !== 'DUPLICATE_TRACKING';
}

export type CardOwnership = 'match' | 'mismatch' | 'unknown';

/** Combine the ownership answers for the declared card and the card seen on the statement. */
export function combineCardOwnership(source: CardOwnership, counterparty: CardOwnership | null): CardOwnership {
  const all = counterparty === null ? [source] : [source, counterparty];
  if (all.includes('mismatch')) return 'mismatch';
  if (all.includes('unknown')) return 'unknown';
  return 'match';
}
