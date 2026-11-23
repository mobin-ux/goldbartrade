import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import { StreamRelay } from './stream-relay.service.js';

/**
 * Phase 3 slice 6: SSE over a real socket (Fastify inject cannot hold a stream open). The relay
 * is driven by hand (`SSE_RELAY_MS=0` in tests).
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[realtime.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

interface Frame {
  id: string | null;
  event: string;
  data: Record<string, unknown>;
}

/** Minimal SSE reader: collects frames until `until` matches or the timeout passes. */
async function readStream(url: string, headers: Record<string, string>, until: (frames: Frame[]) => boolean, onOpen?: () => Promise<void>, timeoutMs = 10_000): Promise<{ status: number; contentType: string | null; frames: Frame[] }> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  const frames: Frame[] = [];
  const res = await fetch(url, { headers, signal: abort.signal });
  const contentType = res.headers.get('content-type');
  if (!res.ok || !res.body) {
    clearTimeout(timer);
    return { status: res.status, contentType, frames };
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let opened = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const lines = block.split('\n');
        const event = lines.find((l) => l.startsWith('event: '))?.slice(7);
        const data = lines.find((l) => l.startsWith('data: '))?.slice(6);
        if (event && data) frames.push({ id: lines.find((l) => l.startsWith('id: '))?.slice(4) ?? null, event, data: JSON.parse(data) as Record<string, unknown> });
      }
      if (!opened && onOpen) {
        opened = true;
        await onOpen();
      }
      if (until(frames)) break;
    }
  } catch {
    // aborted by the timeout
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
  return { status: res.status, contentType, frames };
}

describe.skipIf(ctx === null)('Phase 3 slice 6: server-sent events', () => {
  let t: TestApp;
  let f: TradingFixture;
  let base: string;
  let relay: StreamRelay;
  let alice: { cookie: string; id: string };
  let bob: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  // staff sessions are bound to the user agent they signed in with (light-my-request's default)
  const staffHeaders = () => ({ cookie: desk.cookie, 'user-agent': 'lightMyRequest' });

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    alice = await f.customer('+989127660001');
    bob = await f.customer('+989127660002');
    desk = await f.staff('sse.desk', 'DESK');
    await f.fundIrr(alice.id, 20_000_000_000n);
    relay = t.app.get(StreamRelay);
    await relay.pollOnce(); // drain init's price events
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    const address = t.app.getHttpServer().address();
    base = typeof address === 'object' && address ? `http://127.0.0.1:${address.port}` : '';
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  }, 30_000);

  it('requires a session', async () => {
    expect((await fetch(`${base}/v1/stream`)).status).toBe(401);
    expect((await fetch(`${base}/v1/staff/stream`)).status).toBe(401);
  });

  it("customer stream: prices and the customer's own order status only", async () => {
    let orderId = '';
    const res = await readStream(
      `${base}/v1/stream`,
      { cookie: bob.cookie },
      (frames) => frames.some((x) => x.event === 'price'),
      async () => {
        orderId = (await f.order(alice.cookie, { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '500' })).id;
        await f.publish('GOLD_750', 24_700_000n);
        await relay.pollOnce();
      },
    );
    expect(res.status).toBe(200);
    expect(res.contentType).toContain('text/event-stream');
    expect(res.frames.find((x) => x.event === 'price')?.data).toMatchObject({ instrument: 'GOLD_750' });
    expect(orderId).not.toBe('');
    expect(res.frames.some((x) => x.event === 'order')).toBe(false);

    const own = await readStream(
      `${base}/v1/stream`,
      { cookie: alice.cookie },
      (frames) => frames.some((x) => x.event === 'order'),
      async () => {
        await f.order(alice.cookie, { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '6000' });
        await relay.pollOnce();
      },
    );
    expect(own.frames.find((x) => x.event === 'order')?.data).toMatchObject({ status: 'PENDING', outcomeReason: null });
  });

  it('staff stream: desk changes; Last-Event-ID resumes from the ring buffer, an unknown id asks for resync', async () => {
    const order = await f.order(alice.cookie, { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '6000' });
    const live = await readStream(
      `${base}/v1/staff/stream`,
      staffHeaders(),
      (frames) => frames.some((x) => x.event === 'desk' && x.data['event'] === 'claim'),
      async () => {
        await f.desk(desk.cookie, order.id, 'claim');
        await relay.pollOnce();
      },
    );
    const claim = live.frames.find((x) => x.event === 'desk' && x.data['event'] === 'claim');
    expect(claim?.data).toMatchObject({ orderId: order.id });
    const firstId = live.frames[0]!.id!;

    // events after `firstId` are replayed on reconnect, without new activity
    const resumed = await readStream(`${base}/v1/staff/stream`, { ...staffHeaders(), 'last-event-id': firstId }, (frames) => frames.some((x) => x.id === claim!.id));
    expect(resumed.frames.map((x) => x.id)).toContain(claim!.id);
    expect(resumed.frames.map((x) => x.id)).not.toContain(firstId);

    const unknown = await readStream(`${base}/v1/staff/stream`, { ...staffHeaders(), 'last-event-id': 'deadbeef.1' }, (frames) => frames.length > 0, undefined, 2_000);
    expect(unknown.frames[0]?.event).toBe('resync');
  });
});
