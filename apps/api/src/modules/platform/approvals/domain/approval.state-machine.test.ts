import { describe, expect, it } from 'vitest';
import type { ApprovalState } from '../../../../db/types.js';
import {
  IllegalApprovalTransitionError,
  isSelfApproval,
  nextApprovalState,
  type ApprovalEvent,
} from './approval.state-machine.js';

const STATES: ApprovalState[] = ['PENDING', 'APPROVED', 'REJECTED'];
const EVENTS: ApprovalEvent[] = ['approve', 'reject'];

describe('approval state machine', () => {
  it('allows exactly PENDING -> APPROVED and PENDING -> REJECTED', () => {
    expect(nextApprovalState('PENDING', 'approve')).toBe('APPROVED');
    expect(nextApprovalState('PENDING', 'reject')).toBe('REJECTED');
  });

  it('rejects every other transition', () => {
    for (const from of STATES.filter((s) => s !== 'PENDING')) {
      for (const event of EVENTS) {
        expect(() => nextApprovalState(from, event), `${from} --${event}-->`).toThrow(IllegalApprovalTransitionError);
      }
    }
  });

  it('treats maker == checker as self approval', () => {
    expect(isSelfApproval('a', 'a')).toBe(true);
    expect(isSelfApproval('a', 'b')).toBe(false);
  });
});
