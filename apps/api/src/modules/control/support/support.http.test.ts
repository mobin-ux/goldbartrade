import { sql } from 'kysely';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../../test-support/test-app.js';
import { setupTestDb, type TestDb } from '../../../test-support/test-db.js';
import { TradingFixture } from '../../../test-support/trading-fixture.js';

/**
 * Phase 6 slice d: support tickets (Support, AdminSupport) on real PostgreSQL (skips cleanly
 * without one).
 */
const ctx: TestDb | null = await setupTestDb();
if (ctx === null) {
  console.warn('[support.http] skipped: PostgreSQL not reachable (set DATABASE_URL or start docker compose).');
}

interface Summary {
  id: string;
  number: string;
  topic: string;
  subject: string;
  status: string;
}
interface Row {
  id: string;
  state: string;
  customer: { id: string; name: string | null };
  assignee: { id: string; name: string } | null;
}

describe.skipIf(ctx === null)('Phase 6 slice d: support tickets on real PostgreSQL', () => {
  let t: TestApp;
  let f: TradingFixture;
  let agent: { cookie: string; id: string };
  let manager: { cookie: string; id: string };
  let desk: { cookie: string; id: string };
  let alice: { cookie: string; id: string };
  let bob: { cookie: string; id: string };

  const post = (cookie: string, url: string, body: unknown = {}, key?: string) => t.request('POST', url, { cookie, body, ...(key ? { key } : {}) });
  const get = (cookie: string, url: string) => t.request('GET', url, { cookie });

  async function open(cookie: string, body: Record<string, unknown> = {}): Promise<Summary> {
    const res = await post(cookie, '/v1/support/tickets', { topic: 'TRADE', subject: 'سفارش در انتظار است', body: 'سلام، سفارشم هنوز در انتظار است.', ...body });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    return res.json['ticket'] as Summary;
  }

  async function staffList(cookie: string, query = 'tab=open') {
    const res = await get(cookie, `/v1/staff/support/tickets?${query}`);
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return res.json as { kpis: Record<string, number | null>; counts: Record<string, number>; tickets: Row[] };
  }

  beforeAll(async () => {
    t = await createTestApp(ctx!.url);
    f = new TradingFixture(t, ctx!.db);
    await f.init();
    agent = await f.staff('sup.agent', 'SUPPORT');
    manager = await f.staff('sup.manager', 'GENERAL_MANAGER');
    desk = await f.staff('sup.desk', 'DESK');
    alice = await f.customer('+989127551001', 'رضا حسینی');
    bob = await f.customer('+989127551002', 'زهرا موسوی');
  }, 60_000);

  afterAll(async () => {
    await t?.close();
    await ctx?.close();
  });

  it('serves the company facts publicly, empty until they are filled in', async () => {
    const res = await t.request('GET', '/v1/support/info');
    expect(res.status).toBe(200);
    expect(res.json['content']).toEqual({ phone: null, hours: null, goldStorage: null, tradingHours: null, terms: null, privacy: null });

    const save = await post(manager.cookie, '/v1/staff/settings/admin', {
      supportContent: { phone: '02100000000', hours: 'شنبه تا پنجشنبه ۹ تا ۱۷', goldStorage: null, tradingHours: null, terms: 'متن قوانین', privacy: null },
    });
    expect(save.status, JSON.stringify(save.json)).toBe(200);
    expect(save.json['applied']).toEqual(['supportContent']);
    const after = await t.request('GET', '/v1/support/info');
    expect(after.json['content']).toMatchObject({ phone: '02100000000', terms: 'متن قوانین', privacy: null });
  });

  it('opens a ticket with a linked order of the customer only, and lists it', async () => {
    const stranger = await post(alice.cookie, '/v1/support/tickets', { topic: 'TRADE', subject: 'x', body: 'y', link: { type: 'order', id: uuidv7() } });
    expect(stranger.status).toBe(422);

    const key = uuidv7();
    const ticket = await open(alice.cookie);
    expect(ticket).toMatchObject({ topic: 'TRADE', status: 'OPEN' });
    expect(Number(ticket.number)).toBeGreaterThanOrEqual(1001);
    const first = await post(alice.cookie, '/v1/support/tickets', { topic: 'ACCOUNT', subject: 'تغییر شماره', body: 'سلام' }, key);
    const replay = await post(alice.cookie, '/v1/support/tickets', { topic: 'ACCOUNT', subject: 'تغییر شماره', body: 'سلام' }, key);
    expect(replay.json).toEqual(first.json);

    const list = await get(alice.cookie, '/v1/support/tickets');
    expect(list.status).toBe(200);
    expect((list.json['tickets'] as Summary[]).map((x) => x.subject)).toEqual(['تغییر شماره', 'سفارش در انتظار است']);
    expect(list.json['maxOpen']).toBe(5);

    // Bob cannot see Alice's ticket.
    expect((await get(bob.cookie, `/v1/support/tickets/${ticket.id}`)).status).toBe(404);
    expect((await post(bob.cookie, `/v1/support/tickets/${ticket.id}/messages`, { body: 'سلام' })).status).toBe(404);
  });

  it('refuses more open tickets than the limit', async () => {
    for (let i = 0; i < 5; i += 1) await open(bob.cookie, { subject: `مورد ${i}` });
    const sixth = await post(bob.cookie, '/v1/support/tickets', { topic: 'OTHER', subject: 'ششم', body: 'سلام' });
    expect(sixth.status).toBe(422);
    expect(sixth.json['code']).toBe('SUPPORT_TICKET_LIMIT');
  });

  it('refuses a NUL character in text and in a search as bad input, not as a server error', async () => {
    const ticket = await post(alice.cookie, '/v1/support/tickets', { topic: 'OTHER', subject: 'سلام\u0000', body: 'متن' });
    expect(ticket.status).toBe(400);
    expect(ticket.json['code']).toBe('VALIDATION');
    const search = await get(agent.cookie, '/v1/staff/support/tickets?tab=open&q=%00');
    expect(search.status).toBe(400);
    expect(search.json['code']).toBe('VALIDATION');
  });

  it('lets only staff who answer tickets read the queue', async () => {
    expect((await get(desk.cookie, '/v1/staff/support/tickets')).status).toBe(403);
    const list = await staffList(agent.cookie);
    expect(list.counts.open).toBeGreaterThanOrEqual(7);
    expect(list.kpis.targetMinutes).toBe(30);
    expect(list.tickets.every((r) => r.state === 'OPEN')).toBe(true);
    const search = await staffList(agent.cookie, `tab=open&q=${encodeURIComponent('رضا')}`);
    expect(search.tickets.every((r) => r.customer.id === alice.id)).toBe(true);
    const byCustomer = await staffList(agent.cookie, `tab=open&customerId=${bob.id}`);
    expect(byCustomer.tickets).toHaveLength(5);
  });

  it('replies, notes and closes; the customer sees the reply but never the note', async () => {
    const ticket = await open(alice.cookie, { subject: 'رسید واریز رد شد', topic: 'DEPOSIT' });
    const note = await post(agent.cookie, `/v1/staff/support/tickets/${ticket.id}/note`, { body: 'یادداشت داخلی' });
    expect(note.status).toBe(200);
    const reply = await post(agent.cookie, `/v1/staff/support/tickets/${ticket.id}/reply`, { body: 'رسید را دوباره بفرستید.' });
    expect(reply.status, JSON.stringify(reply.json)).toBe(200);

    const detail = await get(agent.cookie, `/v1/staff/support/tickets/${ticket.id}`);
    expect(detail.status).toBe(200);
    const d = detail.json as { ticket: Row & { replyDueAt: string | null; customer: { level: string } }; messages: Array<{ author: string; internal: boolean; staffName: string | null }>; agents: Array<{ id: string }> };
    expect(d.ticket).toMatchObject({ state: 'WAITING_CUSTOMER', replyDueAt: null, assignee: { id: agent.id }, customer: { level: 'L3' } });
    expect(d.messages.map((m) => [m.author, m.internal])).toEqual([
      ['customer', false],
      ['staff', true],
      ['staff', false],
    ]);
    expect(d.messages[2]!.staffName).toBe('sup.agent');
    expect(d.agents.map((a) => a.id)).toEqual(expect.arrayContaining([agent.id, manager.id]));
    expect(d.agents.map((a) => a.id)).not.toContain(desk.id);

    const seen = await get(alice.cookie, `/v1/support/tickets/${ticket.id}`);
    const s = seen.json as { ticket: Summary; messages: Array<{ author: string; body: string }> };
    expect(s.ticket.status).toBe('WAITING_CUSTOMER');
    expect(s.messages.map((m) => m.author)).toEqual(['customer', 'staff']);
    expect(JSON.stringify(seen.json)).not.toContain('یادداشت داخلی');

    const notices = await get(alice.cookie, '/v1/notifications');
    const kinds = (notices.json['notifications'] as Array<{ kind: string; data: Record<string, unknown> }>).filter((n) => n.kind === 'SUPPORT_REPLY');
    expect(kinds[0]!.data).toMatchObject({ ticketId: ticket.id, number: Number(ticket.number) });

    // The customer answers: the ticket waits for staff again, with a fresh deadline.
    const again = await post(alice.cookie, `/v1/support/tickets/${ticket.id}/messages`, { body: 'فرستادم.' });
    expect((again.json['ticket'] as Summary).status).toBe('OPEN');

    const close = await post(agent.cookie, `/v1/staff/support/tickets/${ticket.id}/close`);
    expect(close.status).toBe(200);
    const late = await post(alice.cookie, `/v1/support/tickets/${ticket.id}/messages`, { body: 'یک سؤال دیگر' });
    expect(late.status).toBe(422);
    expect(late.json['code']).toBe('TICKET_CLOSED');
    expect((await post(agent.cookie, `/v1/staff/support/tickets/${ticket.id}/reply`, { body: 'x' })).json['code']).toBe('TICKET_CLOSED');

    const closed = await staffList(agent.cookie, 'tab=closed');
    expect(closed.tickets.map((r) => r.id)).toContain(ticket.id);
    expect(closed.kpis.closedToday).toBeGreaterThanOrEqual(1);
    expect(closed.kpis.avgFirstResponseMinutes).not.toBeNull();

    const audit = await ctx!.db.selectFrom('audit_events').select('action').where('entity_id', '=', ticket.id).execute();
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['customer.ticket_opened', 'staff.ticket_noted', 'staff.ticket_replied', 'customer.ticket_message', 'staff.ticket_closed']),
    );
  });

  it('marks a ticket past its deadline as overdue, and assigns only to support staff', async () => {
    const ticket = await open(alice.cookie, { subject: 'برداشت', topic: 'WITHDRAWAL' });
    await sql`UPDATE support_tickets SET reply_due_at = now() - interval '1 minute' WHERE id = ${ticket.id}`.execute(ctx!.db);
    const list = await staffList(agent.cookie);
    expect(list.tickets.find((r) => r.id === ticket.id)!.state).toBe('OVERDUE');
    expect(list.kpis.overdue).toBeGreaterThanOrEqual(1);
    const dash = await get(manager.cookie, '/v1/staff/dashboard');
    expect((dash.json['dashboard'] as { queues: { ticketsOverdue: number } }).queues.ticketsOverdue).toBeGreaterThanOrEqual(1);
    const shell = await get(manager.cookie, '/v1/staff/dashboard/shell');
    expect((shell.json['shell'] as { counts: { support: number } }).counts.support).toBeGreaterThanOrEqual(1);

    const bad = await post(agent.cookie, `/v1/staff/support/tickets/${ticket.id}/assign`, { staffId: desk.id });
    expect(bad.status).toBe(422);
    expect((await post(agent.cookie, `/v1/staff/support/tickets/${ticket.id}/assign`, { staffId: manager.id })).status).toBe(200);
    const mine = await staffList(manager.cookie, 'tab=mine');
    expect(mine.tickets.map((r) => r.id)).toContain(ticket.id);

    // The customer closes it; closing twice is fine.
    expect((await post(alice.cookie, `/v1/support/tickets/${ticket.id}/close`)).status).toBe(200);
    expect((await post(alice.cookie, `/v1/support/tickets/${ticket.id}/close`)).status).toBe(200);
  });

  it('keeps ready replies for staff', async () => {
    const created = await post(agent.cookie, '/v1/staff/support/replies', { title: 'رسید را دوباره بفرستید', body: 'لطفاً رسید واریز را دوباره بفرستید.' });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const id = (created.json['reply'] as { id: string }).id;
    expect((await post(agent.cookie, `/v1/staff/support/replies/${id}`, { active: false })).status).toBe(200);
    const list = await get(agent.cookie, '/v1/staff/support/replies');
    expect(list.json['replies']).toEqual([{ id, title: 'رسید را دوباره بفرستید', body: 'لطفاً رسید واریز را دوباره بفرستید.', active: false }]);
    expect((await get(desk.cookie, '/v1/staff/support/replies')).status).toBe(403);
  });
});
