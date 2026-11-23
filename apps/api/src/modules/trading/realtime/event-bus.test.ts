import { describe, expect, it } from 'vitest';
import { EventBus, STREAM_BUFFER_SIZE, type StreamEvent } from './event-bus.js';

describe('EventBus (in-process SSE fan-out)', () => {
  const all = () => true;

  it('fans out to subscribers and stops after unsubscribe', () => {
    const bus = new EventBus();
    const seen: StreamEvent[] = [];
    const off = bus.subscribe((e) => seen.push(e));
    bus.publish('price', { kind: 'all' }, { n: 1 });
    off();
    bus.publish('price', { kind: 'all' }, { n: 2 });
    expect(seen.map((e) => e.data)).toEqual([{ n: 1 }]);
    expect(bus.subscriberCount).toBe(0);
  });

  it('replays what came after Last-Event-ID, filtered by audience', () => {
    const bus = new EventBus();
    const first = bus.publish('price', { kind: 'all' }, { n: 1 });
    bus.publish('order', { kind: 'customer', customerId: 'c1' }, { n: 2 });
    bus.publish('order', { kind: 'customer', customerId: 'c2' }, { n: 3 });
    const mine = bus.replay(first.id, (e) => e.audience.kind === 'all' || (e.audience.kind === 'customer' && e.audience.customerId === 'c1'));
    expect(mine?.map((e) => e.data)).toEqual([{ n: 2 }]);
    expect(bus.replay(`${bus.bootId}.3`, all)).toEqual([]);
  });

  it('asks for a resync when the id is from another boot, malformed, ahead, or older than the buffer', () => {
    const bus = new EventBus();
    const first = bus.publish('price', { kind: 'all' }, {});
    expect(bus.replay('00000000.1', all)).toBeNull();
    expect(bus.replay('garbage', all)).toBeNull();
    expect(bus.replay(`${bus.bootId}.99`, all)).toBeNull();
    for (let i = 0; i < STREAM_BUFFER_SIZE + 10; i += 1) bus.publish('desk', { kind: 'staff' }, { i });
    expect(bus.replay(first.id, all)).toBeNull();
    const recent = bus.replay(`${bus.bootId}.${STREAM_BUFFER_SIZE}`, all);
    expect(recent).toHaveLength(11);
  });

  it('a throwing listener does not break the others', () => {
    const bus = new EventBus();
    let got = 0;
    bus.subscribe(() => {
      throw new Error('socket gone');
    });
    bus.subscribe(() => {
      got += 1;
    });
    bus.publish('ping', { kind: 'all' }, {});
    expect(got).toBe(1);
  });
});
