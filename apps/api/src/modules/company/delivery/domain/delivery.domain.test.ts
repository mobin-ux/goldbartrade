import { describe, expect, it } from 'vitest';
import { deliveryCode, deliveryFeeIrr, deliveryStateMachine, parseBarSizes, parseFees, parseGallery, parseSlots, parseWeekdays, planCoinTake } from './delivery.js';

describe('delivery domain (Phase 6 slice b)', () => {
  it('the state machine allows only the brief §12 moves', () => {
    expect(deliveryStateMachine.next('REQUESTED', 'prepare')).toBe('READY');
    expect(deliveryStateMachine.next('READY', 'hand_over')).toBe('DELIVERED');
    expect(deliveryStateMachine.next('REQUESTED', 'cancel')).toBe('CANCELLED');
    expect(deliveryStateMachine.next('READY', 'cancel')).toBe('CANCELLED');
    expect(deliveryStateMachine.can('REQUESTED', 'hand_over')).toBe(false);
    expect(deliveryStateMachine.can('DELIVERED', 'cancel')).toBe(false);
    expect(deliveryStateMachine.can('CANCELLED', 'prepare')).toBe(false);
  });

  it('codes and fees', () => {
    expect(deliveryCode(4471n)).toBe('SG-D-4471');
    expect(deliveryFeeIrr(150_000n, 2)).toBe(3_000_000n);
    expect(deliveryFeeIrr(0n, 3)).toBe(0n);
  });

  it('fees are complete only when the coin and every size on offer have one (P6-2)', () => {
    const sizes = parseBarSizes([5000, 1000, 2500, 1000, -1, 2.5, 'x']);
    expect(sizes).toEqual([1000n, 2500n, 5000n]);
    const unset = parseFees({ bars: { '1000': null, '2500': 150000, '5000': 200000 }, coin: 50000 }, sizes);
    expect(unset.complete).toBe(false);
    expect(unset.bars.get('2500')).toBe(150_000n);
    const set = parseFees({ bars: { '1000': 100000, '2500': 150000, '5000': 200000, '20000': 9 }, coin: 0 }, sizes);
    expect(set.complete).toBe(true);
    expect(set.coin).toBe(0n);
    expect(parseFees({ bars: { '1000': 1.5, '2500': 1, '5000': 1 }, coin: 1 }, sizes).complete).toBe(false);
    expect(parseFees(null, sizes).complete).toBe(false);
    expect(parseFees({ bars: {}, coin: 1 }, []).complete).toBe(false);
  });

  it('slots, weekdays and gallery are read defensively', () => {
    expect(parseSlots([{ start: '10:00', end: '12:00' }, { start: '12:00', end: '11:00' }, { start: '9:00', end: '10:00' }, null])).toEqual([{ start: '10:00', end: '12:00' }]);
    expect(parseWeekdays([6, 0, 0, 7, -1, 1])).toEqual([6, 0, 1]);
    expect(parseGallery({ name: 'گالری', address: ' ', hours: null })).toEqual({ name: 'گالری', address: null, hours: null });
  });

  it('coins come out of whole batches, splitting the last one (P6-12)', () => {
    const b = (id: string, count: bigint) => ({ id, count });
    expect(planCoinTake([b('a', 10n)], 3n)).toEqual({ ok: true, whole: [], split: { id: 'a', take: 3n, remainder: 7n } });
    expect(planCoinTake([b('a', 2n), b('b', 5n)], 4n)).toEqual({ ok: true, whole: ['a'], split: { id: 'b', take: 2n, remainder: 3n } });
    expect(planCoinTake([b('a', 2n), b('b', 2n)], 4n)).toEqual({ ok: true, whole: ['a', 'b'], split: null });
    expect(planCoinTake([b('a', 2n)], 4n)).toEqual({ ok: false, reason: 'TOO_FEW' });
    expect(planCoinTake([b('a', 4n), b('b', 1n)], 4n)).toEqual({ ok: false, reason: 'TOO_MANY' });
    expect(planCoinTake([b('a', 5n), b('b', 1n)], 4n)).toEqual({ ok: false, reason: 'TOO_MANY' });
  });
});
