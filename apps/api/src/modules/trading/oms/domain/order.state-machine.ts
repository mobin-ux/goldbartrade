import type { CustomerOrderStatus, OrderOutcomeReason } from '@sharghi/contracts';
import type { OrderRejectReason, OrderState } from '../../../../db/types.js';
import { defineStateMachine } from '../../../customer-access/common/state-machine.js';

export type OrderEvent =
  | 'claim'
  | 'release'
  | 'handover'
  | 'approve'
  | 'autoApprove'
  | 'complete'
  | 'fail'
  | 'reject'
  | 'expire'
  | 'escalate';

export const ORDER_STATES: readonly OrderState[] = [
  'PENDING_REVIEW',
  'CLAIMED',
  'APPROVING',
  'COMPLETED',
  'REJECTED',
  'EXPIRED',
  'FAILED',
  'MANUAL_REVIEW',
];

export const ORDER_EVENTS: readonly OrderEvent[] = [
  'claim',
  'release',
  'handover',
  'approve',
  'autoApprove',
  'complete',
  'fail',
  'reject',
  'expire',
  'escalate',
];

/**
 * Order lifecycle (brief §9, plan §2):
 *   PENDING_REVIEW --claim--> CLAIMED --approve--> APPROVING --complete--> COMPLETED
 * - `autoApprove`: all gates green at submit, or the expiry action `auto_approve_in_tolerance`.
 * - `release` hands a claimed order back to the queue; `handover` moves the claim to a colleague.
 * - `reject` needs a claim (only the claimant decides); `expire` / `escalate` are the sweeper's.
 * - APPROVING --escalate--> MANUAL_REVIEW when the supervisory check is enabled and not OK (P3-8).
 * - MANUAL_REVIEW (expiry action `manual_review`, supervisory UNKNOWN) keeps the hold and is
 *   decided by any desk member without a claim: its deadline has already passed.
 * Customer cancel at the desk is forbidden (P3-9): there is no cancel event.
 */
export const orderMachine = defineStateMachine<OrderState, OrderEvent>('order', {
  PENDING_REVIEW: { claim: 'CLAIMED', autoApprove: 'APPROVING', expire: 'EXPIRED', escalate: 'MANUAL_REVIEW' },
  CLAIMED: { release: 'PENDING_REVIEW', handover: 'CLAIMED', approve: 'APPROVING', autoApprove: 'APPROVING', reject: 'REJECTED', expire: 'EXPIRED', escalate: 'MANUAL_REVIEW' },
  APPROVING: { complete: 'COMPLETED', fail: 'FAILED', escalate: 'MANUAL_REVIEW' },
  MANUAL_REVIEW: { approve: 'APPROVING', reject: 'REJECTED' },
  COMPLETED: {},
  REJECTED: {},
  EXPIRED: {},
  FAILED: {},
});

/** States in which the customer's hold is still reserved. */
export const OPEN_ORDER_STATES: readonly OrderState[] = ['PENDING_REVIEW', 'CLAIMED', 'APPROVING', 'MANUAL_REVIEW'];

/** Customer-facing status (plan §2): desk-internal states are one waiting state. */
export function customerStatus(state: OrderState): CustomerOrderStatus {
  switch (state) {
    case 'PENDING_REVIEW':
    case 'CLAIMED':
    case 'APPROVING':
      return 'PENDING';
    case 'COMPLETED':
      return 'COMPLETED';
    case 'MANUAL_REVIEW':
      return 'UNDER_REVIEW';
    case 'REJECTED':
    case 'EXPIRED':
    case 'FAILED':
      return 'FAILED';
  }
}

/**
 * Customer-safe reason family for a failed order. Restriction / fraud codes collapse into OTHER so
 * the customer never learns that a fraud review happened.
 */
export function customerOutcomeReason(state: OrderState, reason: OrderRejectReason | null): OrderOutcomeReason | null {
  if (state === 'EXPIRED') return 'EXPIRED';
  if (state === 'FAILED') return 'OTHER';
  if (state !== 'REJECTED') return null;
  if (reason === 'PRICE_MOVE') return 'PRICE_MOVE';
  if (reason === 'CAPACITY_OR_LIQUIDITY') return 'CAPACITY';
  return 'OTHER';
}

export type ExpiryAction = 'auto_reject' | 'auto_approve_in_tolerance' | 'manual_review';

export function parseExpiryAction(value: unknown): ExpiryAction {
  if (value === 'auto_reject' || value === 'auto_approve_in_tolerance' || value === 'manual_review') {
    return value;
  }
  // Unknown configuration falls back to the safest behaviour: release the hold.
  return 'auto_reject';
}

/** `SG-` + 12 upper-case hex digits taken from the random tail of the UUIDv7 id. */
export function orderHumanCode(id: string): string {
  return `SG-${id.replace(/-/g, '').slice(-12).toUpperCase()}`;
}

/** The order-event kind of an internal staff note (AdminOrderDetail); it never changes state. */
export const NOTE_EVENT = 'note';
