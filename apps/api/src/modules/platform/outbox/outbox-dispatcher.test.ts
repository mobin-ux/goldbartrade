/**
 * Outbox dispatcher (step 2 slice 2, brief §6.2) against real PostgreSQL: exactly-once publishing
 * under concurrent dispatchers, atomic consumer work, retry with backoff, parking (W-5).
 */
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { insertCustomer, setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { OutboxConsumerRegistry, type OutboxEvent } from './outbox-consumer.registry.js';
import { OutboxDispatcher } from './outbox-dispatcher.service.js';
import { OutboxService } from './outbox.service.js';

const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[outbox.dispatcher] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

describe.skipIf(ctx === null)('outbox dispatcher', () => {
  let t: TestApp;
  let dispatcher: OutboxDispatcher;
  let outbox: OutboxService;
  let customerId: string;
  let boomCalls = 0;
  const boomTypes = ['test.boom', 'test.write_then_boom'];

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    dispatcher = t.app.get(OutboxDispatcher);
    outbox = t.app.get(OutboxService);
    customerId = await insertCustomer(ctx!.db, '+989130009001');
    // Test-only consumers: one always fails, one writes a notification and then fails.
    t.app.get(OutboxConsumerRegistry).register(boomTypes, {
      name: 'test-boom',
      handle: async (trx, event: OutboxEvent) => {
        boomCalls += 1;
        if (event.type === 'test.write_then_boom') {
          await trx
            .insertInto('customer_notifications')
            .values({ customer_id: customerId, kind: 'DEPOSIT_APPROVED', data_json: '{}', source_event_id: event.id })
            .execute();
        }
        throw new Error('consumer exploded');
      },
    });
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  beforeEach(async () => {
    // Earlier tests' unpublished events (e.g. failing ones) must not leak into the next test.
    await sql`UPDATE outbox_events SET published_at = now() WHERE published_at IS NULL`.execute(ctx!.db);
    boomCalls = 0;
  });

  const enqueue = (type: string, payload: Record<string, string>): Promise<string> =>
    outbox.enqueue({ type, payload: { customerId, ...payload } });

  const row = (id: string) =>
    ctx!.db.selectFrom('outbox_events').select(['published_at', 'attempts', 'last_error', 'available_at']).where('id', '=', id).executeTakeFirstOrThrow();

  it('publishes each event exactly once under three concurrent dispatchers', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 40; i += 1) ids.push(await enqueue('deposit.approved', { depositId: `d-${i}`, amountIrr: '10' }));

    const results = await Promise.all([dispatcher.dispatchOnce(), dispatcher.dispatchOnce(), dispatcher.dispatchOnce()]);
    expect(results.reduce((n, r) => n + r.published, 0)).toBe(40);

    const unpublished = await ctx!.db.selectFrom('outbox_events').select('id').where('id', 'in', ids).where('published_at', 'is', null).execute();
    expect(unpublished).toHaveLength(0);
    const notes = await ctx!.db
      .selectFrom('customer_notifications')
      .select(['source_event_id', 'kind'])
      .where('source_event_id', 'in', ids)
      .execute();
    expect(notes).toHaveLength(40); // one per event, never two
    expect(new Set(notes.map((n) => n.source_event_id)).size).toBe(40);
    expect(notes.every((n) => n.kind === 'DEPOSIT_APPROVED')).toBe(true);
  });

  it('notification payloads keep only the safe keys', async () => {
    const id = await enqueue('order.completed', { orderId: 'o-1', amountIrr: '5', nationalId: '0012345678' });
    await dispatcher.dispatchOnce();
    const note = await ctx!.db.selectFrom('customer_notifications').select('data_json').where('source_event_id', '=', id).executeTakeFirstOrThrow();
    expect(note.data_json).toEqual({ orderId: 'o-1', amountIrr: '5' });
  });

  it('marks events with no consumer as published without side effects', async () => {
    const id = await outbox.enqueue({ type: 'order.queued', payload: { orderId: 'x' } });
    const res = await dispatcher.dispatchOnce();
    expect(res.published).toBeGreaterThanOrEqual(1);
    expect((await row(id)).published_at).not.toBeNull();
  });

  it('rolls back consumer work on failure and retries with backoff', async () => {
    const id = await enqueue('test.write_then_boom', {});
    const res = await dispatcher.dispatchOnce();
    expect(res).toMatchObject({ published: 0, failed: 1, parked: 0 });
    expect(boomCalls).toBe(1);

    const after = await row(id);
    expect(after.published_at).toBeNull();
    expect(after.attempts).toBe(1);
    expect(after.last_error).toBe('consumer exploded');
    const { rows } = await sql<{ ahead: boolean }>`SELECT ${after.available_at}::timestamptz > now() AS ahead`.execute(ctx!.db);
    expect(rows[0]?.ahead).toBe(true); // backed off
    // The notification the consumer wrote was rolled back with the event.
    expect(await ctx!.db.selectFrom('customer_notifications').select('id').where('source_event_id', '=', id).execute()).toHaveLength(0);

    // Not claimed again before its backoff expires.
    await dispatcher.dispatchOnce();
    expect(boomCalls).toBe(1);
  });

  it('parks an event after outbox.max_attempts and never claims it again', async () => {
    const max = Number((await sql<{ v: string }>`SELECT value_json::text AS v FROM settings WHERE key = 'outbox.max_attempts' ORDER BY effective_from DESC LIMIT 1`.execute(ctx!.db)).rows[0]?.v);
    expect(max).toBe(10);
    const id = await enqueue('test.boom', {});
    await sql`UPDATE outbox_events SET attempts = ${max - 1} WHERE id = ${id}`.execute(ctx!.db);

    const res = await dispatcher.dispatchOnce();
    expect(res).toMatchObject({ published: 0, failed: 0, parked: 1 });
    expect((await row(id)).attempts).toBe(max);

    await sql`UPDATE outbox_events SET available_at = now() - interval '1 hour' WHERE id = ${id}`.execute(ctx!.db);
    await dispatcher.dispatchOnce();
    expect(boomCalls).toBe(1); // parked: not retried
    expect((await row(id)).published_at).toBeNull();
  });
});
