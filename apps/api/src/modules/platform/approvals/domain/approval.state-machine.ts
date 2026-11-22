import type { ApprovalState } from '../../../../db/types.js';

export type ApprovalEvent = 'approve' | 'reject';

/** Guarded transition table: the only legal moves of an approval request. */
export const APPROVAL_TRANSITIONS: Readonly<Record<ApprovalState, Partial<Record<ApprovalEvent, ApprovalState>>>> = {
  PENDING: { approve: 'APPROVED', reject: 'REJECTED' },
  APPROVED: {},
  REJECTED: {},
};

export class IllegalApprovalTransitionError extends Error {
  constructor(
    readonly from: ApprovalState,
    readonly event: ApprovalEvent,
  ) {
    super(`Illegal approval transition: ${from} --${event}-->`);
    this.name = 'IllegalApprovalTransitionError';
  }
}

export function nextApprovalState(from: ApprovalState, event: ApprovalEvent): ApprovalState {
  const to = APPROVAL_TRANSITIONS[from][event];
  if (to === undefined) {
    throw new IllegalApprovalTransitionError(from, event);
  }
  return to;
}

/**
 * Maker-checker: the checker may never be the maker. Also enforced by the
 * `approval_maker_not_checker` CHECK constraint in the database.
 */
export function isSelfApproval(makerId: string, checkerId: string): boolean {
  return makerId === checkerId;
}
