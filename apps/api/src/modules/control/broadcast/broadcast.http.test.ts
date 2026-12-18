import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';
import { BroadcastService } from './application/broadcast.service.js';

/**
 * Phase 6 slice d, part 2: broadcasts (AdminBroadcast, home banner) on real PostgreSQL (skips
 * cleanly without one).
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[broadcast.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

interface Row {
  id: string;
  title: string;
  status: string;
  recipients: number | null;
  opened: number;
  sentAt: string | null;
}
interface Note {
  kind: string;
  readAt: string | null;
  data: Record<string, unknown>;
}

describe.skipIf(ctx === null)('Phase 6 slice d: broadcasts on real PostgreSQL', () => {
  type Person = { cookie: string; id: string };
  let t: TestApp;
  let f: TradingFixture;
  let agent: Person;
  let desk: Person;
  let alice: Person;
  let bob: Person;
  let carol: Person;
  let blocked: Person;

  const post = (cookie: string, url: string, body: unknown = {}, key?: string) => t.request('POST', url, { cookie, body, ...(key ? { key } : {}) });
  const get = (cookie: string, url: string) => t.request('GET', url, { cookie });
  const message = (over: Record<string, unknown> = {}) => ({ channel: 'IN_APP', audience: 'ALL', title: 'ساعت معامله جمعه', body: 'بازار جمعه از ساعت ۱۰ تا ۱۴ باز است.', scheduledAt: null, ...over });
  const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString();

  async function send(over: Record<string, unknown> = {}): Promise<Row> {
    const res = await post(agent.cookie, '/v1/staff/broadcasts', message(over));
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    return res.json['broadcast'] as Row;
  }
  async function staffView() {
    const res = await get(agent.cookie, '/v1/staff/broadcasts');
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return res.json as { audiences: Record<string, number>; noTradeDays: number; bannerDays: number; broadcasts: Row[] };
  }
  const rowOf = async (id: string) => (await staffView()).broadcasts.find((b) => b.id === id)!;
  async function newsOf(p: Person): Promise<Note[]> {
    const res = await get(p.cookie, '/v1/notifications');
    return (res.json['notifications'] as Note[]).filter((n) => n.kind === 'BROADCAST');
  }
  const bannerOf = async (p: Person) => (await get(p.cookie, '/v1/broadcasts/banner')).json['banner'] as { id: string; title: string } | null;
  /** Moves a scheduled message's time into the past, as if the clock had reached it. */
  const makeDue = (id: string) => sql`UPDATE broadcasts SET scheduled_at = now() - interval '1 minute' WHERE id = ${id}`.execute(ctx!.db);

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    agent = await f.staff('bc.agent', 'SUPPORT');
    desk = await f.staff('bc.desk', 'DESK');
    alice = await f.customer('+989127552001', 'رضا حسینی');
    bob = await f.customer('+989127552002', 'زهرا موسوی');
    carol = await f.customer('+989127552003', 'مریم کاظمی');
    blocked = await f.customer('+989127552004', 'مسدود');
    await f.fundMetal(alice.id, 'XAU750_MG', 5_000n);
    await f.fundMetal(bob.id, 'EMAMI_PC', 1n);
    await sql`UPDATE customer_profiles SET kyc_level = 'L2' WHERE customer_id = ${bob.id}`.execute(ctx!.db);
    await sql`UPDATE customers SET status = 'BLOCKED' WHERE id = ${blocked.id}`.execute(ctx!.db);
    expect((await post(carol.cookie, '/v1/preferences', { notifyNews: false })).status).toBe(200);
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('needs send_broadcasts: support has it, the desk does not', async () => {
    expect((await get(desk.cookie, '/v1/staff/broadcasts')).status).toBe(403);
    expect((await post(desk.cookie, '/v1/staff/broadcasts', message())).status).toBe(403);
    expect((await get(agent.cookie, '/v1/staff/broadcasts')).status).toBe(200);
  });

  it('counts each group without blocked customers and those with news off', async () => {
    const view = await staffView();
    // alice and bob; carol turned news off, the fourth is blocked
    expect(view.audiences).toEqual({ ALL: 2, GOLD_HOLDERS: 1, LEVEL_3: 1, NO_RECENT_TRADE: 2 });
    expect(view).toMatchObject({ noTradeDays: 30, bannerDays: 7, broadcasts: [] });
  });

  it('sends a notification at once, only to the group, and once per idempotency key', async () => {
    const key = uuidv7();
    const first = await post(agent.cookie, '/v1/staff/broadcasts', message({ audience: 'GOLD_HOLDERS' }), key);
    const replay = await post(agent.cookie, '/v1/staff/broadcasts', message({ audience: 'GOLD_HOLDERS' }), key);
    expect(first.status, JSON.stringify(first.json)).toBe(201);
    expect(replay.json).toEqual(first.json);
    const sent = first.json['broadcast'] as Row;
    expect(sent).toMatchObject({ status: 'SENT', recipients: 1, opened: 0 });

    const mine = await newsOf(alice);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.data).toEqual({ broadcastId: sent.id, title: 'ساعت معامله جمعه', body: 'بازار جمعه از ساعت ۱۰ تا ۱۴ باز است.' });
    expect(await newsOf(bob)).toHaveLength(0);

    // Bob did not get it, so he can neither read nor open it.
    expect((await get(bob.cookie, `/v1/broadcasts/${sent.id}`)).status).toBe(404);
    expect((await post(bob.cookie, `/v1/broadcasts/${sent.id}/open`)).status).toBe(404);

    // Alice opens it twice: one opening, and the notification is read.
    expect((await get(alice.cookie, `/v1/broadcasts/${sent.id}`)).json['broadcast']).toMatchObject({ id: sent.id, title: 'ساعت معامله جمعه' });
    expect((await post(alice.cookie, `/v1/broadcasts/${sent.id}/open`)).status).toBe(200);
    expect((await post(alice.cookie, `/v1/broadcasts/${sent.id}/open`)).status).toBe(200);
    expect((await newsOf(alice))[0]!.readAt).not.toBeNull();
    expect((await rowOf(sent.id)).opened).toBe(1);
  });

  it('leaves out customers who traded in the last 30 days', async () => {
    const before = (await staffView()).audiences['NO_RECENT_TRADE'];
    await f.fundIrr(alice.id, 1_000_000_000n);
    const order = await f.order(alice.cookie, { instrument: 'GOLD_750', side: 'BUY', inputMode: 'QUANTITY', quantity: '1000' });
    expect(order.status).toBe('COMPLETED');
    expect((await staffView()).audiences['NO_RECENT_TRADE']).toBe(before! - 1);
  });

  it('puts a banner on the home screen until it is closed or its days are over', async () => {
    const older = await send({ channel: 'HOME_BANNER', title: 'قدیمی' });
    const newer = await send({ channel: 'HOME_BANNER', title: 'تحویل شمش در گالری' });
    expect(newer.recipients).toBe(2);
    expect(await bannerOf(carol)).toBeNull();
    expect(await bannerOf(alice)).toMatchObject({ id: newer.id, title: 'تحویل شمش در گالری' });
    // a banner leaves no notification
    expect((await newsOf(bob)).length).toBe(0);

    expect((await post(alice.cookie, `/v1/broadcasts/${newer.id}/dismiss`)).status).toBe(200);
    expect(await bannerOf(alice)).toMatchObject({ id: older.id });
    expect(await bannerOf(bob)).toMatchObject({ id: newer.id });
    expect((await post(carol.cookie, `/v1/broadcasts/${newer.id}/dismiss`)).status).toBe(404);

    await sql`UPDATE broadcasts SET banner_until = now() - interval '1 second' WHERE channel = 'HOME_BANNER'`.execute(ctx!.db);
    expect(await bannerOf(bob)).toBeNull();
  });

  it('refuses a past time, SMS and an empty message', async () => {
    expect((await post(agent.cookie, '/v1/staff/broadcasts', message({ scheduledAt: new Date(Date.now() - 60_000).toISOString() }))).status).toBe(422);
    expect((await post(agent.cookie, '/v1/staff/broadcasts', message({ channel: 'SMS' }))).status).toBe(400);
    expect((await post(agent.cookie, '/v1/staff/broadcasts', message({ body: '  ' }))).status).toBe(400);
  });

  it('holds a scheduled message until its time, then the worker sends it exactly once', async () => {
    const service = t.app.get(BroadcastService);
    const row = await send({ title: 'به‌روزرسانی سامانه', scheduledAt: inAnHour() });
    expect(row).toMatchObject({ status: 'SCHEDULED', recipients: null, sentAt: null });
    expect((await staffView()).broadcasts[0]!.id).toBe(row.id); // waiting messages come first
    expect(await service.sendDue()).toEqual({ sent: 0, failed: 0 });
    const had = (await newsOf(bob)).length;

    await makeDue(row.id);
    const runs = await Promise.all([service.sendDue(), service.sendDue()]);
    expect(runs.reduce((n, r) => n + r.sent, 0)).toBe(1);
    expect(await newsOf(bob)).toHaveLength(had + 1);
    expect(await rowOf(row.id)).toMatchObject({ status: 'SENT', recipients: 2 });
    // sent already: too late to cancel
    expect((await post(agent.cookie, `/v1/staff/broadcasts/${row.id}/cancel`)).status).toBe(409);
  });

  it('never sends a cancelled message', async () => {
    const row = await send({ title: 'لغوشده', scheduledAt: inAnHour() });
    const cancelled = await post(agent.cookie, `/v1/staff/broadcasts/${row.id}/cancel`);
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    expect(cancelled.json['broadcast']).toMatchObject({ status: 'CANCELLED', recipients: null });
    await makeDue(row.id);
    expect(await t.app.get(BroadcastService).sendDue()).toEqual({ sent: 0, failed: 0 });
  });

  it('audits every schedule, send and cancel', async () => {
    const rows = await sql<{ action: string; actor_type: string }>`SELECT action, actor_type FROM audit_events WHERE entity_type = 'broadcast'`.execute(ctx!.db);
    const actions = rows.rows.map((r) => `${r.actor_type}:${r.action}`);
    expect(actions.filter((a) => a === 'staff:staff.broadcast_sent')).toHaveLength(3);
    expect(actions.filter((a) => a === 'staff:staff.broadcast_scheduled')).toHaveLength(2);
    expect(actions.filter((a) => a === 'staff:staff.broadcast_cancelled')).toHaveLength(1);
    expect(actions.filter((a) => a === 'system:system.broadcast_sent')).toHaveLength(1);
  });
});
