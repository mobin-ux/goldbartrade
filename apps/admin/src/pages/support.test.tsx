import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { createAppRouter } from '../router.js';
import { SHELL } from '../test-shell.js';
import { agoText } from './support.js';

/* AdminSupport.dc.html (Phase 6d). */

const ID = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f${String(n).padStart(4, '0')}`;
const ME = SHELL.shell.staff.id;
const NOW = Date.now();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

type Call = { method: string; path: string; search: string; body: unknown; idempotencyKey: string | null };

function stubApi(routes: Record<string, unknown>, post: Record<string, unknown> = {}): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const path = u.pathname;
      const method = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ method, path, search: u.search, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null, idempotencyKey: headers['Idempotency-Key'] ?? null });
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: new Date().toISOString() });
      if (method === 'POST' && path in post) return Response.json(post[path]);
      if (path in routes) return Response.json(routes[path]);
      if (path === '/v1/staff/dashboard/shell') return Response.json(SHELL);
      return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
    }),
  );
  return calls;
}

const row = (n: number, name: string, subject: string, topic: string, state: string, minutes: number) => ({
  id: ID(n),
  number: String(1000 + n),
  topic,
  subject,
  state,
  customer: { id: ID(900 + n), name },
  assignee: null,
  lastMessageAt: ago(minutes),
});

const LIST = {
  kpis: { open: 6, overdue: 2, avgFirstResponseMinutes: 22, targetMinutes: 30, closedToday: 19 },
  counts: { open: 6, mine: 1, closed: 40 },
  tickets: [row(1, 'رضا حسینی', 'سفارش ۶۵ گرمی هنوز در انتظار است', 'TRADE', 'OPEN', 3), row(2, 'کامران یوسفی', 'حساب بانکی تأیید نمی‌شود', 'KYC', 'OVERDUE', 250)],
};

const DETAIL = {
  ticket: {
    ...row(1, 'رضا حسینی', 'سفارش ۶۵ گرمی هنوز در انتظار است', 'TRADE', 'OPEN', 3),
    customer: { id: ID(901), name: 'رضا حسینی', level: 'L3' },
    replyDueAt: ago(-117),
    replyHours: 2,
    link: { type: 'order', id: ID(50), code: 'SG-48222', state: 'PENDING_REVIEW', amountIrr: null },
    createdAt: ago(3),
  },
  messages: [
    { id: ID(10), author: 'customer', staffName: null, internal: false, body: 'سلام، سفارشم هنوز در انتظار تأیید است.', createdAt: ago(3) },
    { id: ID(11), author: 'staff', staffName: 'پریسا حیدری', internal: true, body: 'میز در حال بررسی است.', createdAt: ago(2) },
  ],
  agents: [
    { id: ME, name: 'الهام رستمی' },
    { id: ID(700), name: 'پریسا حیدری' },
  ],
};

const REPLIES = {
  replies: [
    { id: ID(80), title: 'سفارش در حال بررسی است', body: 'سفارش شما در میز در حال بررسی است و مبلغ فقط رزرو شده است.', active: true },
    { id: ID(81), title: 'قدیمی', body: 'متن قدیمی', active: false },
  ],
};

const ROUTES = {
  '/v1/staff/support/tickets': LIST,
  [`/v1/staff/support/tickets/${ID(1)}`]: DETAIL,
  '/v1/staff/support/replies': REPLIES,
  '/v1/staff/auth/me': { staff: { id: ME, permissions: ['answer_tickets'] } },
};

function open(path = '/support', post: Record<string, unknown> = {}) {
  const calls = stubApi(ROUTES, post);
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<App router={router} />);
  return { calls, router };
}

describe('AdminSupport (slice 6d)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('writes list times as the board does', () => {
    expect(agoText(ago(3), NOW)).toBe('۳ دقیقه');
    expect(agoText(ago(130), NOW)).toBe('۲ ساعت ۱۰ دقیقه');
    expect(agoText(ago(300), NOW)).toBe('۵ ساعت');
    expect(agoText(ago(26 * 60), NOW)).toBe('دیروز');
  });

  it('shows the KPIs, the queue and the thread with the linked order and the internal note', async () => {
    open();
    expect(await screen.findByText('حساب بانکی تأیید نمی‌شود')).toBeTruthy();
    expect(screen.getByText('۲ مورد بیش از مهلت')).toBeTruthy();
    expect(screen.getByText('هدف: ۳۰ دقیقه')).toBeTruthy();
    expect(screen.getByText('بیش از مهلت')).toBeTruthy();
    const thread = await screen.findByRole('region', { name: 'سفارش ۶۵ گرمی هنوز در انتظار است' });
    expect(within(thread).getByText('رضا حسینی · سطح ۳ · معامله · مهلت پاسخ ۲ ساعت')).toBeTruthy();
    expect(within(thread).getByRole('link', { name: 'SG-48222' }).getAttribute('href')).toBe(`/orders/${ID(50)}`);
    expect(within(thread).getByText(/پریسا حیدری · یادداشت داخلی/)).toBeTruthy();
    const assign = within(thread).getByRole('combobox', { name: 'واگذاری تیکت' });
    expect(within(assign).getAllByRole('option').map((o) => o.textContent)).toEqual(['واگذار نشده', 'واگذار به: من', 'واگذار به: پریسا حیدری']);
    // only active ready replies sit under the box
    expect(within(thread).getByRole('button', { name: 'سفارش در حال بررسی است' })).toBeTruthy();
    expect(within(thread).queryByRole('button', { name: 'قدیمی' })).toBeNull();
  });

  it('puts a ready reply in the box and sends it with an idempotency key', async () => {
    const { calls } = open('/support', { [`/v1/staff/support/tickets/${ID(1)}/reply`]: { ok: true } });
    const chip = await screen.findByRole('button', { name: 'سفارش در حال بررسی است' });
    fireEvent.click(chip);
    const box = screen.getByRole('textbox', { name: 'پاسخ به مشتری' }) as HTMLTextAreaElement;
    expect(box.value).toBe('سفارش شما در میز در حال بررسی است و مبلغ فقط رزرو شده است.');
    expect(screen.getByText('پاسخ آماده در کادر قرار گرفت')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ارسال پاسخ' }));
    expect(await screen.findByText('پاسخ فرستاده شد؛ مشتری اعلان می‌گیرد')).toBeTruthy();
    const sent = calls.find((c) => c.method === 'POST' && c.path.endsWith('/reply'))!;
    expect(sent.body).toEqual({ body: 'سفارش شما در میز در حال بررسی است و مبلغ فقط رزرو شده است.' });
    expect(sent.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(box.value).toBe(''));
  });

  it('saves an internal note, assigns and closes', async () => {
    const { calls } = open('/support', {
      [`/v1/staff/support/tickets/${ID(1)}/note`]: { ok: true },
      [`/v1/staff/support/tickets/${ID(1)}/assign`]: { ok: true },
      [`/v1/staff/support/tickets/${ID(1)}/close`]: { ok: true },
    });
    const box = (await screen.findByRole('textbox', { name: 'پاسخ به مشتری' })) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'با میز هماهنگ شد' } });
    fireEvent.click(screen.getByRole('button', { name: 'یادداشت داخلی' }));
    expect(await screen.findByText('یادداشت داخلی؛ مشتری نمی‌بیند')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: 'واگذاری تیکت' }), { target: { value: ID(700) } });
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/assign'))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'بستن تیکت' }));
    expect(await screen.findByText('تیکت بسته شد')).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST').map((c) => [c.path.split('/').pop(), c.body])).toEqual([
      ['note', { body: 'با میز هماهنگ شد' }],
      ['assign', { staffId: ID(700) }],
      ['close', {}],
    ]);
  });

  it('filters by the customer from the customer file and by tab', async () => {
    const { calls } = open(`/support?customerId=${ID(901)}`);
    expect(await screen.findByText('فقط تیکت‌های یک مشتری')).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.path === '/v1/staff/support/tickets' && c.search.includes(`customerId=${ID(901)}`))).toBe(true));
    fireEvent.click(screen.getByRole('radio', { name: /^من/ }));
    await waitFor(() => expect(calls.some((c) => c.search.includes('tab=mine'))).toBe(true));
  });

  it('edits the ready replies', async () => {
    const { calls } = open('/support', { '/v1/staff/support/replies': { reply: REPLIES.replies[0] }, [`/v1/staff/support/replies/${ID(81)}`]: { reply: REPLIES.replies[1] } });
    fireEvent.click(await screen.findByRole('button', { name: 'پاسخ‌های آماده' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getAllByRole('group')).toHaveLength(3));
    const forms = within(dialog).getAllByRole('group');
    fireEvent.click(within(forms[1]!).getByRole('checkbox', { name: 'فعال' }));
    fireEvent.click(within(forms[1]!).getByRole('button', { name: 'ذخیره' }));
    await waitFor(() => expect(calls.some((c) => c.path === `/v1/staff/support/replies/${ID(81)}`)).toBe(true));
    fireEvent.change(within(forms[2]!).getByRole('textbox', { name: 'عنوان کوتاه' }), { target: { value: 'رسید' } });
    fireEvent.change(within(forms[2]!).getByRole('textbox', { name: 'متن پاسخ' }), { target: { value: 'رسید را دوباره بفرستید.' } });
    fireEvent.click(within(forms[2]!).getByRole('button', { name: 'افزودن پاسخ آماده' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/v1/staff/support/replies')).toBe(true));
    const posts = calls.filter((c) => c.method === 'POST').map((c) => c.body);
    expect(posts).toEqual([{ active: true }, { title: 'رسید', body: 'رسید را دوباره بفرستید.' }]);
  });
});
