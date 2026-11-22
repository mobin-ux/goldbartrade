import { describe, expect, it } from 'vitest';
import type { DepositState, WithdrawalState } from '../../../../db/types.js';
import { IllegalTransitionError } from '../../common/state-machine.js';
import {
  combineCardOwnership,
  DEPOSIT_EVENTS,
  DEPOSIT_STATES,
  depositChecksPassed,
  depositMachine,
  requiresSecondApproval,
  type DepositEvent,
} from './deposit.state-machine.js';
import {
  customerMayCancel,
  decideNoTrade,
  parseNoTradeRule,
  WITHDRAWAL_EVENTS,
  WITHDRAWAL_STATES,
  withdrawalMachine,
  type WithdrawalEvent,
} from './withdrawal.state-machine.js';

const DEPOSIT_LEGAL: ReadonlyArray<[DepositState, DepositEvent, DepositState]> = [
  ['SUBMITTED', 'startReview', 'UNDER_REVIEW'],
  ['SUBMITTED', 'reject', 'REJECTED'],
  ['UNDER_REVIEW', 'cardVerified', 'AWAITING_STATEMENT'],
  ['UNDER_REVIEW', 'reject', 'REJECTED'],
  ['AWAITING_STATEMENT', 'firstApprove', 'FIRST_APPROVED'],
  ['AWAITING_STATEMENT', 'approve', 'APPROVED'],
  ['AWAITING_STATEMENT', 'reject', 'REJECTED'],
  ['FIRST_APPROVED', 'secondApprove', 'APPROVED'],
  ['FIRST_APPROVED', 'reject', 'REJECTED'],
];

const WITHDRAWAL_LEGAL: ReadonlyArray<[WithdrawalState, WithdrawalEvent, WithdrawalState]> = [
  ['REQUESTED', 'hold', 'ON_HOLD'],
  ['REQUESTED', 'clear', 'READY'],
  ['REQUESTED', 'cancel', 'CANCELLED'],
  ['ON_HOLD', 'release', 'READY'],
  ['ON_HOLD', 'return', 'RETURNED'],
  ['ON_HOLD', 'cancel', 'CANCELLED'],
  ['READY', 'firstApprove', 'SECOND_APPROVAL'],
  ['READY', 'pay', 'PAID'],
  ['READY', 'return', 'RETURNED'],
  ['READY', 'cancel', 'CANCELLED'],
  ['SECOND_APPROVAL', 'pay', 'PAID'],
  ['SECOND_APPROVAL', 'return', 'RETURNED'],
];

describe('deposit state machine', () => {
  it.each(DEPOSIT_LEGAL)('%s --%s--> %s', (from, event, to) => {
    expect(depositMachine.next(from, event)).toBe(to);
  });

  it('rejects every other (state, event) pair', () => {
    const legal = new Set(DEPOSIT_LEGAL.map(([s, e]) => `${s}:${e}`));
    let illegal = 0;
    for (const s of DEPOSIT_STATES) {
      for (const e of DEPOSIT_EVENTS) {
        if (legal.has(`${s}:${e}`)) continue;
        illegal += 1;
        expect(() => depositMachine.next(s, e), `${s}:${e}`).toThrow(IllegalTransitionError);
      }
    }
    expect(illegal).toBe(DEPOSIT_STATES.length * DEPOSIT_EVENTS.length - DEPOSIT_LEGAL.length);
  });

  it('has APPROVED and REJECTED as the only terminal states', () => {
    expect(DEPOSIT_STATES.filter((s) => depositMachine.isTerminal(s))).toEqual(['APPROVED', 'REJECTED']);
  });

  it('cannot be approved until every check is green', () => {
    expect(depositChecksPassed({ cardCheck: 'PASS', statementCheck: 'MATCHED', statementRowId: 'r' })).toBe(true);
    expect(depositChecksPassed({ cardCheck: 'PASS', statementCheck: 'PENDING', statementRowId: null })).toBe(false);
    expect(depositChecksPassed({ cardCheck: 'UNKNOWN', statementCheck: 'MATCHED', statementRowId: 'r' })).toBe(false);
    expect(depositChecksPassed({ cardCheck: 'PASS', statementCheck: 'AMOUNT_MISMATCH', statementRowId: null })).toBe(false);
  });

  it('needs a second approver strictly above the single-approver cap (Toman -> Rial)', () => {
    expect(requiresSecondApproval(3_000_000_000n, 300_000_000n)).toBe(false);
    expect(requiresSecondApproval(3_000_000_010n, 300_000_000n)).toBe(true);
  });

  it('treats any mismatch as a third-party card and any unknown as manual review', () => {
    expect(combineCardOwnership('match', null)).toBe('match');
    expect(combineCardOwnership('match', 'match')).toBe('match');
    expect(combineCardOwnership('match', 'mismatch')).toBe('mismatch');
    expect(combineCardOwnership('unknown', 'mismatch')).toBe('mismatch');
    expect(combineCardOwnership('match', 'unknown')).toBe('unknown');
  });
});

describe('withdrawal state machine', () => {
  it.each(WITHDRAWAL_LEGAL)('%s --%s--> %s', (from, event, to) => {
    expect(withdrawalMachine.next(from, event)).toBe(to);
  });

  it('rejects every other (state, event) pair', () => {
    const legal = new Set(WITHDRAWAL_LEGAL.map(([s, e]) => `${s}:${e}`));
    for (const s of WITHDRAWAL_STATES) {
      for (const e of WITHDRAWAL_EVENTS) {
        if (legal.has(`${s}:${e}`)) continue;
        expect(() => withdrawalMachine.next(s, e), `${s}:${e}`).toThrow(IllegalTransitionError);
      }
    }
  });

  it('allows customer cancel only in REQUESTED/ON_HOLD/READY and before a payout batch', () => {
    for (const s of WITHDRAWAL_STATES) {
      const expected = s === 'REQUESTED' || s === 'ON_HOLD' || s === 'READY';
      expect(customerMayCancel(s, null), s).toBe(expected);
      expect(customerMayCancel(s, 'batch-1'), `${s} batched`).toBe(false);
    }
  });

  it('applies the deposit-withdraw-without-trading rule', () => {
    expect(decideNoTrade('manual_review', true, 24)).toEqual({ event: 'hold', holdReason: 'NO_TRADE_MANUAL_REVIEW' });
    expect(decideNoTrade('hold_24h', true, 24)).toEqual({ event: 'hold', holdReason: 'NO_TRADE_TIMED_HOLD', holdHours: 24 });
    expect(decideNoTrade('none', true, 24)).toEqual({ event: 'clear' });
    expect(decideNoTrade('manual_review', false, 24)).toEqual({ event: 'clear' });
    expect(parseNoTradeRule('something-else')).toBe('manual_review');
  });
});
