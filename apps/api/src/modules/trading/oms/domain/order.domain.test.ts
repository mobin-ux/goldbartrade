import { describe, expect, it } from 'vitest';
import type { OrderState } from '../../../../db/types.js';
import { IllegalTransitionError } from '../../../customer-access/common/state-machine.js';
import { cashAfterSale, evaluateAutoApproval, needsOutOfTolerancePermission, type AutoApprovalInput } from './auto-approval.js';
import {
  customerOutcomeReason,
  customerStatus,
  ORDER_EVENTS,
  ORDER_STATES,
  orderHumanCode,
  orderMachine,
  parseExpiryAction,
} from './order.state-machine.js';

describe('order state machine', () => {
  it('walks the desk path PENDING_REVIEW → CLAIMED → APPROVING → COMPLETED', () => {
    let s: OrderState = 'PENDING_REVIEW';
    s = orderMachine.next(s, 'claim');
    expect(s).toBe('CLAIMED');
    s = orderMachine.next(s, 'approve');
    expect(s).toBe('APPROVING');
    expect(orderMachine.next(s, 'complete')).toBe('COMPLETED');
  });

  it('auto-approves straight from the queue and supports release / handover', () => {
    expect(orderMachine.next('PENDING_REVIEW', 'autoApprove')).toBe('APPROVING');
    expect(orderMachine.next('CLAIMED', 'release')).toBe('PENDING_REVIEW');
    expect(orderMachine.next('CLAIMED', 'handover')).toBe('CLAIMED');
  });

  it('only a claimed or manual-review order can be approved or rejected', () => {
    expect(() => orderMachine.next('PENDING_REVIEW', 'approve')).toThrow(IllegalTransitionError);
    expect(() => orderMachine.next('PENDING_REVIEW', 'reject')).toThrow(IllegalTransitionError);
    expect(orderMachine.next('CLAIMED', 'reject')).toBe('REJECTED');
    expect(orderMachine.next('MANUAL_REVIEW', 'approve')).toBe('APPROVING');
    expect(orderMachine.next('MANUAL_REVIEW', 'reject')).toBe('REJECTED');
  });

  it('expiry and escalation apply to queued or claimed orders only', () => {
    for (const s of ['PENDING_REVIEW', 'CLAIMED'] as const) {
      expect(orderMachine.next(s, 'expire')).toBe('EXPIRED');
      expect(orderMachine.next(s, 'escalate')).toBe('MANUAL_REVIEW');
    }
    expect(() => orderMachine.next('APPROVING', 'expire')).toThrow(IllegalTransitionError);
    expect(() => orderMachine.next('MANUAL_REVIEW', 'expire')).toThrow(IllegalTransitionError);
  });

  it('an approval the supervisory check cannot confirm parks in MANUAL_REVIEW (P3-8)', () => {
    expect(orderMachine.next('APPROVING', 'escalate')).toBe('MANUAL_REVIEW');
    expect(() => orderMachine.next('MANUAL_REVIEW', 'escalate')).toThrow(IllegalTransitionError);
  });

  it('cannot claim twice and has no customer cancel (P3-9)', () => {
    expect(() => orderMachine.next('CLAIMED', 'claim')).toThrow(IllegalTransitionError);
    expect((ORDER_EVENTS as readonly string[]).includes('cancel')).toBe(false);
  });

  it('terminal states accept nothing', () => {
    for (const s of ['COMPLETED', 'REJECTED', 'EXPIRED', 'FAILED'] as const) {
      expect(orderMachine.isTerminal(s)).toBe(true);
      for (const e of ORDER_EVENTS) expect(orderMachine.can(s, e)).toBe(false);
    }
    for (const s of ORDER_STATES.filter((x) => !['COMPLETED', 'REJECTED', 'EXPIRED', 'FAILED'].includes(x))) {
      expect(orderMachine.isTerminal(s)).toBe(false);
    }
  });

  it('maps desk-internal states to one customer status and hides fraud reasons', () => {
    expect(['PENDING_REVIEW', 'CLAIMED', 'APPROVING'].map((s) => customerStatus(s as OrderState))).toEqual(['PENDING', 'PENDING', 'PENDING']);
    expect(customerStatus('MANUAL_REVIEW')).toBe('UNDER_REVIEW');
    expect(customerStatus('COMPLETED')).toBe('COMPLETED');
    expect(customerStatus('EXPIRED')).toBe('FAILED');
    expect(customerOutcomeReason('REJECTED', 'PRICE_MOVE')).toBe('PRICE_MOVE');
    expect(customerOutcomeReason('REJECTED', 'CAPACITY_OR_LIQUIDITY')).toBe('CAPACITY');
    expect(customerOutcomeReason('REJECTED', 'SUSPECTED_FRAUD')).toBe('OTHER');
    expect(customerOutcomeReason('REJECTED', 'ACCOUNT_RESTRICTION')).toBe('OTHER');
    expect(customerOutcomeReason('EXPIRED', null)).toBe('EXPIRED');
    expect(customerOutcomeReason('CLAIMED', null)).toBeNull();
  });

  it('falls back to auto_reject for an unknown expiry action and builds SG- codes', () => {
    expect(parseExpiryAction('manual_review')).toBe('manual_review');
    expect(parseExpiryAction('nonsense')).toBe('auto_reject');
    expect(orderHumanCode('0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b')).toBe('SG-0C1D2E3F4A5B');
  });
});

describe('auto-approval gates', () => {
  const base: AutoApprovalInput = {
    instrument: 'GOLD_750',
    side: 'BUY',
    quantity: 2_000n,
    totalIrr: 500_000_000n,
    autoCapMg: 5_000n,
    autoCapCoins: 1n,
    sessionOrderCapMg: null,
    tolerancePpm: 5_500n,
    referenceMid: 24_700_000n,
    currentMid: 24_700_000n,
    capacity: 900_000n,
    minCompanyGoldMg: 100_000n,
    freeLiquidityIrr: 0n,
    liquidityFloorIrr: 10_000_000_000n,
    customerWatched: false,
    countOpenDiff: false,
    ledgerOpenDiff: false,
    exposureBreached: false,
  };

  it('approves a small in-tolerance BUY with capacity above the treasury floor', () => {
    expect(evaluateAutoApproval(base)).toEqual({ approve: true, flags: { adverseMovePpm: '0' } });
  });

  it('an open vault-count difference stops auto-approval (P4-4)', () => {
    const d = evaluateAutoApproval({ ...base, countOpenDiff: true });
    expect(d.approve).toBe(false);
    expect(d.flags).toMatchObject({ COUNT_OPEN_DIFF: true });
  });

  it('an open ledger verification finding stops auto-approval (W-1)', () => {
    const d = evaluateAutoApproval({ ...base, ledgerOpenDiff: true });
    expect(d.approve).toBe(false);
    expect(d.flags).toMatchObject({ LEDGER_DIFF: true });
  });

  it('an exposure / hedge-limit breach stops auto-approval (P4-7)', () => {
    const d = evaluateAutoApproval({ ...base, exposureBreached: true });
    expect(d.approve).toBe(false);
    expect(d.flags).toMatchObject({ EXPOSURE_LIMIT: true });
  });

  it('a watched customer never auto-approves, even for a tiny order', () => {
    const d = evaluateAutoApproval({ ...base, quantity: 100n, customerWatched: true });
    expect(d).toEqual({ approve: false, flags: { CUSTOMER_WATCH: true, adverseMovePpm: '0' } });
  });

  it('flags every failed gate', () => {
    const d = evaluateAutoApproval({ ...base, quantity: 6_000n, sessionOrderCapMg: 5_500n, currentMid: 24_900_000n, capacity: -1n });
    expect(d.approve).toBe(false);
    expect(d.flags).toMatchObject({ OVER_AUTO_CAP: true, OVER_SESSION_CAP: true, PRICE_MOVE: true, CAPACITY: true });
    expect(evaluateAutoApproval({ ...base, capacity: 50_000n }).flags).toMatchObject({ TREASURY_FLOOR: true });
    expect(evaluateAutoApproval({ ...base, currentMid: null }).flags).toMatchObject({ NO_CURRENT_MID: true });
  });

  it('coins use the coin cap; SELL needs free liquidity above the floor', () => {
    expect(evaluateAutoApproval({ ...base, instrument: 'EMAMI_COIN', quantity: 2n }).flags).toMatchObject({ OVER_AUTO_CAP: true });
    expect(evaluateAutoApproval({ ...base, instrument: 'EMAMI_COIN', quantity: 1n }).approve).toBe(true);
    const sell = { ...base, side: 'SELL' as const, capacity: -5n };
    expect(evaluateAutoApproval(sell).flags).toMatchObject({ LIQUIDITY: true });
    expect(evaluateAutoApproval({ ...sell, freeLiquidityIrr: 10_500_000_000n }).approve).toBe(true);
  });

  it('cash after a sale: exactly at the floor is fine, one Rial less is not, and no one spends cash that is not there', () => {
    const after = (freeLiquidityIrr: bigint, total: bigint, customerFundsExcessIrr = 0n, floorIrr = 100n) => cashAfterSale({ freeLiquidityIrr, customerFundsExcessIrr, floorIrr }, total);
    expect(after(110n, 10n)).toBe('ABOVE_FLOOR');
    expect(after(109n, 10n)).toBe('BELOW_FLOOR');
    expect(after(10n, 10n)).toBe('BELOW_FLOOR');
    expect(after(9n, 10n)).toBe('SHORT');
    expect(after(-5n, 10n, 0n, 0n)).toBe('SHORT');
    // company money still in the customer-funds account pays first
    expect(after(0n, 10n, 10n)).toBe('ABOVE_FLOOR');
    expect(after(0n, 10n, 9n)).toBe('SHORT');
    expect(after(105n, 10n, 5n)).toBe('ABOVE_FLOOR');
    expect(after(104n, 10n, 5n)).toBe('BELOW_FLOOR');
  });

  it('price tolerance: mid up hurts a BUY, mid down hurts a SELL', () => {
    expect(needsOutOfTolerancePermission('BUY', 1_000_000n, 1_006_000n, 5_500n)).toBe(true);
    expect(needsOutOfTolerancePermission('SELL', 1_000_000n, 1_006_000n, 5_500n)).toBe(false);
    expect(needsOutOfTolerancePermission('SELL', 1_000_000n, null, 5_500n)).toBe(true);
  });
});
