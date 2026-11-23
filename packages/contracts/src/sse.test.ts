import { describe, expect, it } from 'vitest';
import { createSseParser, staffOrderListQuerySchema, type SseFrame } from './index.js';

describe('createSseParser', () => {
  it('parses frames split across chunks and skips comments / retry lines', () => {
    const frames: SseFrame[] = [];
    const feed = createSseParser((f) => frames.push(f));
    feed('retry: 5000\n\n: connected\n\nid: ab.1\nevent: pri');
    feed('ce\ndata: {"a":1}\n\n');
    feed('event: desk\r\ndata: {"b":2}\r\n\r\n');
    expect(frames).toEqual([
      { id: 'ab.1', event: 'price', data: '{"a":1}' },
      { id: null, event: 'desk', data: '{"b":2}' },
    ]);
  });
});

describe('staff order list query', () => {
  it('coerces pagination and validates filters', () => {
    expect(staffOrderListQuerySchema.parse({ limit: '10', side: 'BUY' })).toMatchObject({ limit: 10, offset: 0, side: 'BUY' });
    expect(staffOrderListQuerySchema.safeParse({ from: '2026-13-01' }).success).toBe(false);
    expect(staffOrderListQuerySchema.safeParse({ bucket: 'NOPE' }).success).toBe(false);
  });
});
