import { describe, expect, it } from 'vitest';
import { IllegalTransitionError } from '../../../customer-access/common/state-machine.js';
import { backingTotals, countDiff, isBacking, pieceCode, pieceEq750, pieceStateMachine, type BackingPiece } from './piece.js';
import { canConfirm, checkSafeSession } from './safe.js';

const gold = (over: Partial<BackingPiece> = {}): BackingPiece => ({
  kind: 'MELTED',
  status: 'FREE',
  eq750_mg: 110_842n,
  coin_count: null,
  purity_ppt: 740n,
  assay_code: '88120',
  seal_number: null,
  ...over,
});

describe('piece state machine', () => {
  it('allows the planned transitions', () => {
    expect(pieceStateMachine.next('IN_TRANSIT', 'receive')).toBe('FREE');
    expect(pieceStateMachine.next('FREE', 'reserve')).toBe('RESERVED_DELIVERY');
    expect(pieceStateMachine.next('RESERVED_DELIVERY', 'unreserve')).toBe('FREE');
    expect(pieceStateMachine.next('RESERVED_DELIVERY', 'deliver')).toBe('DELIVERED');
    expect(pieceStateMachine.next('FREE', 'convert')).toBe('CONVERTED');
  });

  it('refuses illegal moves and freezes terminal states', () => {
    expect(() => pieceStateMachine.next('IN_TRANSIT', 'reserve')).toThrow(IllegalTransitionError);
    expect(() => pieceStateMachine.next('FREE', 'deliver')).toThrow(IllegalTransitionError);
    expect(() => pieceStateMachine.next('FREE', 'receive')).toThrow(IllegalTransitionError);
    expect(() => pieceStateMachine.next('RESERVED_DELIVERY', 'convert')).toThrow(IllegalTransitionError);
    expect(pieceStateMachine.isTerminal('DELIVERED')).toBe(true);
    expect(pieceStateMachine.isTerminal('CONVERTED')).toBe(true);
    expect(pieceStateMachine.isTerminal('FREE')).toBe(false);
  });
});

describe('eq750 (P4-2: floor)', () => {
  it('matches the design pieces with floor rounding', () => {
    expect(pieceEq750(112_340n, 740n)).toBe(110_842n); // P-0412: 112.340 g × 740 / 750
    expect(pieceEq750(98_115n, 745n)).toBe(97_460n); // design shows 97.461 (display noise, P4-2)
    expect(pieceEq750(150_002n, 750n)).toBe(150_002n);
    expect(pieceEq750(61_480n, 738n)).toBe(60_496n);
    expect(pieceEq750(2_500n, 995n)).toBe(3_316n);
  });

  it('rejects impossible purities', () => {
    expect(() => pieceEq750(1_000n, 0n)).toThrow();
    expect(() => pieceEq750(1_000n, 1001n)).toThrow();
  });
});

describe('backing rule (P4-1)', () => {
  it('counts only assayed gold and sealed coins in the safe', () => {
    expect(isBacking(gold())).toBe(true);
    expect(isBacking(gold({ status: 'RESERVED_DELIVERY' }))).toBe(true);
    expect(isBacking(gold({ status: 'IN_TRANSIT' }))).toBe(false);
    expect(isBacking(gold({ status: 'DELIVERED' }))).toBe(false);
    expect(isBacking(gold({ status: 'CONVERTED' }))).toBe(false);
    expect(isBacking(gold({ assay_code: null }))).toBe(false);
    expect(isBacking({ ...gold(), kind: 'COIN_BATCH', eq750_mg: null, purity_ppt: null, assay_code: null, coin_count: 64n, seal_number: '5510' })).toBe(true);
    expect(isBacking({ ...gold(), kind: 'COIN_BATCH', eq750_mg: null, purity_ppt: null, assay_code: null, coin_count: 64n, seal_number: null })).toBe(false);
  });

  it('sums backing totals per unit', () => {
    const totals = backingTotals([
      gold(),
      gold({ eq750_mg: 97_460n }),
      gold({ status: 'IN_TRANSIT', eq750_mg: 25_000n }),
      { ...gold(), kind: 'COIN_BATCH', eq750_mg: null, purity_ppt: null, assay_code: null, coin_count: 64n, seal_number: '5510' },
    ]);
    expect(totals).toEqual({ goldMg: 208_302n, coins: 64n, goldPieces: 2, coinBatches: 1 });
  });

  it('computes signed count differences', () => {
    expect(countDiff({ goldMg: 208_302n, coins: 64n }, { goldMg: 208_302n, coins: 64n })).toEqual({ goldDiffMg: 0n, coinDiff: 0n, balanced: true });
    expect(countDiff({ goldMg: 208_000n, coins: 65n }, { goldMg: 208_302n, coins: 64n })).toEqual({ goldDiffMg: -302n, coinDiff: 1n, balanced: false });
  });

  it('allocates zero-padded codes per prefix (P4-10)', () => {
    expect(pieceCode('MELTED', 412n)).toBe('P-0412');
    expect(pieceCode('DELIVERY_BAR', 31n)).toBe('B-0031');
    expect(pieceCode('COIN_BATCH', 1n)).toBe('C-0001');
    expect(pieceCode('HEDGE_IN_TRANSIT', 10_031n)).toBe('H-10031');
  });
});

describe('dual control (P4-3)', () => {
  const session = { state: 'OPEN' as const, purpose: 'INTAKE' as const, opener_id: 'a', confirmer_id: 'b' };

  it('requires an open, confirmed session for the purpose and a named participant', () => {
    expect(checkSafeSession(session, 'INTAKE', 'a')).toBe('OK');
    expect(checkSafeSession(session, 'INTAKE', 'b')).toBe('OK');
    expect(checkSafeSession(session, 'INTAKE', 'c')).toBe('NOT_PARTICIPANT');
    expect(checkSafeSession(session, 'COUNT', 'a')).toBe('WRONG_PURPOSE');
    expect(checkSafeSession({ ...session, state: 'AWAITING_CONFIRM', confirmer_id: null }, 'INTAKE', 'a')).toBe('NOT_OPEN');
    expect(checkSafeSession({ ...session, state: 'CLOSED' }, 'INTAKE', 'a')).toBe('NOT_OPEN');
  });

  it('lets treasury or finance confirm', () => {
    expect(canConfirm(new Set(['open_safe']))).toBe(true);
    expect(canConfirm(new Set(['second_approval_money_price']))).toBe(true);
    expect(canConfirm(new Set(['decide_orders']))).toBe(false);
  });
});
