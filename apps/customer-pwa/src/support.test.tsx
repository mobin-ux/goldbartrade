import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { createAppRouter } from './router.js';

/* Slice 6d: Support.dc.html and the ticket screens. */

const ID = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f${String(n).padStart(4, '0')}`;
const AT = '2026-12-01T10:00:00.000Z';

interface Call {
  method: string;
  path: string;
  body: unknown;
  key: string | null;
}

type Reply = ((call: Call) => [number, unknown]) | Record<string, unknown>;

function stubApi(routes: Record<string, Reply>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      const headers = (init.headers ?? {}) as Record<string, string>;
      const call: Call = {
        method: init.method ?? 'GET',
        path: u.pathname,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : null,
        key: headers['Idempotency-Key'] ?? null,
      };
      calls.push(call);
      if (call.path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: AT });
      const route = routes[`${call.method} ${call.path}`] ?? routes[call.path];
      if (typeof route === 'function') {
        const [status, body] = (route as (c: Call) => [number, unknown])(call);
        return Response.json(body, { status });
      }
      if (route !== undefined) return Response.json(route);
      // Slice 6d: no staff message is on the home screen unless a test puts one there.
      if (call.path === '/v1/broadcasts/banner') return Response.json({ banner: null });
      return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
    }),
  );
  return calls;
}

const EMPTY = { phone: null, hours: null, goldStorage: null, tradingHours: null, terms: null, privacy: null };
const TERMS = {
  terms: { instrument: 'GOLD_750', side: 'BUY', priceToman: '24841000', feePpm: '5000', minQuantity: '100', minNotionalToman: '100000', quoteValiditySeconds: 30, reviewWindowSeconds: 120, stale: false, now: AT },
};
const summary = (n: number, status: string, subject = 'سفارش در انتظار است') => ({
  id: ID(n),
  number: String(1000 + n),
  topic: 'TRADE',
  subject,
  status,
  lastMessageAt: AT,
  createdAt: AT,
});
const ORDER = {
  id: ID(50),
  humanCode: 'SG-48222',
  instrument: 'GOLD_750',
  side: 'BUY',
  status: 'PENDING',
  outcomeReason: null,
  priceToman: '24841000',
  feePpm: '5000',
  quantity: '1000',
  notionalIrr: '248410000',
  feeIrr: '1242050',
  feeToman: '124205',
  totalIrr: '249652050',
  reviewDeadline: AT,
  createdAt: AT,
  decidedAt: null,
  now: AT,
};

function open(path: string, routes: Record<string, Reply>) {
  const calls = stubApi({ '/v1/quotes/terms': TERMS, ...routes });
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<App router={router} />);
  return { router, calls };
}

describe('support (slice 6d)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('hides the call card and the company answers until they are filled in', async () => {
    open('/support', { '/v1/support/info': { content: EMPTY } });
    expect(await screen.findByText('ارسال تیکت')).toBeTruthy();
    expect(screen.queryByText('تماس تلفنی')).toBeNull();
    expect(screen.queryByText('طلای خریداری‌شده کجا نگهداری می‌شود؟')).toBeNull();
    expect(screen.queryByText('ساعات معامله چیست؟')).toBeNull();
    expect(screen.queryByText('قوانین و مقررات')).toBeNull();
    expect(screen.getByText(/حداکثر ۲ دقیقه بررسی/)).toBeTruthy();
  });

  it('shows the phone, the answers and the terms once set, and searches the questions', async () => {
    const { router } = open('/support', {
      '/v1/support/info': { content: { ...EMPTY, phone: '02100000000', hours: 'شنبه تا پنجشنبه ۹ تا ۱۷', goldStorage: 'در خزانه شرکت', tradingHours: 'شنبه تا چهارشنبه ۱۰ تا ۱۸', terms: 'متن قوانین' } },
    });
    const call = await screen.findByRole('link', { name: /تماس تلفنی/ });
    expect(call.getAttribute('href')).toBe('tel:02100000000');
    expect(screen.getByText('در خزانه شرکت')).toBeTruthy();
    expect(screen.getByText(/^شنبه تا چهارشنبه ۱۰ تا ۱۸\. وقتی بازار بسته است/)).toBeTruthy();
    expect(screen.queryByText('حریم خصوصی')).toBeNull();

    fireEvent.change(screen.getByRole('searchbox', { name: 'جستجو در سؤالات متداول' }), { target: { value: 'كارمزد' } });
    expect(screen.getByText('کارمزد معاملات چقدر است؟')).toBeTruthy();
    expect(screen.queryByText('ساعات معامله چیست؟')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'جستجو در سؤالات متداول' }), { target: { value: 'بیت‌کوین' } });
    expect(screen.getByText(/سؤالی با این عبارت پیدا نشد/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'قوانین و مقررات' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/support/terms'));
    expect(await screen.findByText('متن قوانین')).toBeTruthy();
  });

  it('opens a ticket linked to an order with an idempotency key', async () => {
    const { router, calls } = open('/support/new', {
      '/v1/orders': { orders: [ORDER] },
      '/v1/support/tickets': { tickets: [], maxOpen: 5 },
      'POST /v1/support/tickets': () => [201, { ticket: summary(1, 'OPEN') }],
      [`/v1/support/tickets/${ID(1)}`]: { ticket: { ...summary(1, 'OPEN'), link: null }, messages: [] },
    });
    const send = await screen.findByRole('button', { name: 'ارسال تیکت' });
    expect(send.hasAttribute('disabled') || send.getAttribute('aria-disabled') === 'true').toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'معامله' }));
    const link = (await screen.findByLabelText('مورد مرتبط')) as HTMLSelectElement;
    await waitFor(() => expect(within(link).getAllByRole('option')).toHaveLength(2));
    fireEvent.change(link, { target: { value: ID(50) } });
    fireEvent.change(screen.getByLabelText('عنوان'), { target: { value: 'سفارش در انتظار است' } });
    fireEvent.change(screen.getByLabelText('متن پیام'), { target: { value: 'سلام، سفارشم هنوز در انتظار است.' } });
    expect(screen.getByText('۳۲ از ۲۰۰۰ نویسه')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ارسال تیکت' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/support/tickets/${ID(1)}`));
    const post = calls.find((c) => c.method === 'POST' && c.path === '/v1/support/tickets')!;
    expect(post.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(post.body).toEqual({ topic: 'TRADE', subject: 'سفارش در انتظار است', body: 'سلام، سفارشم هنوز در انتظار است.', link: { type: 'order', id: ID(50) } });
  });

  it('lists tickets and stops a new one at the open limit', async () => {
    open('/support/tickets', {
      '/v1/support/tickets': { tickets: [summary(1, 'WAITING_CUSTOMER', 'رسید واریز'), summary(2, 'OPEN')], maxOpen: 2 },
    });
    expect(await screen.findByText('رسید واریز')).toBeTruthy();
    expect(screen.getByText('پاسخ داده شد')).toBeTruthy();
    expect(screen.getByText('در انتظار پاسخ')).toBeTruthy();
    expect(screen.getByText(/حداکثر ۲ تیکت باز/)).toBeTruthy();
    const button = screen.getByRole('button', { name: 'تیکت جدید' });
    expect(button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true').toBe(true);
  });

  it('shows the conversation, sends a reply and closes the ticket', async () => {
    let status = 'WAITING_CUSTOMER';
    const messages = [
      { id: ID(10), author: 'customer', body: 'سفارشم در انتظار است.', createdAt: AT },
      { id: ID(11), author: 'staff', body: 'سفارش شما در حال بررسی است.', createdAt: AT },
    ];
    const { calls, router } = open(`/support/tickets/${ID(1)}`, {
      [`/v1/support/tickets/${ID(1)}`]: () => [200, { ticket: { ...summary(1, status), link: { type: 'order', id: ID(50), code: 'SG-48222', state: 'PENDING', amountIrr: null } }, messages }],
      [`POST /v1/support/tickets/${ID(1)}/messages`]: (c) => {
        messages.push({ id: ID(12), author: 'customer', body: (c.body as { body: string }).body, createdAt: AT });
        status = 'OPEN';
        return [200, { ticket: summary(1, status) }];
      },
      [`POST /v1/support/tickets/${ID(1)}/close`]: () => {
        status = 'CLOSED';
        return [200, { ticket: summary(1, status) }];
      },
      '/v1/support/tickets': { tickets: [], maxOpen: 5 },
    });
    expect(await screen.findByText('سفارش شما در حال بررسی است.')).toBeTruthy();
    expect(screen.getByText('سفارش SG-48222')).toBeTruthy();
    expect(screen.getByText('تیکت #۱۰۰۱')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('پاسخ شما'), { target: { value: 'ممنون' } });
    fireEvent.click(screen.getByRole('button', { name: 'ارسال پاسخ' }));
    expect(await screen.findByText('ممنون')).toBeTruthy();
    expect(await screen.findByText('پیام شما فرستاده شد')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'بستن تیکت' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'بستن تیکت' }));
    expect(await screen.findByText(/این تیکت بسته شده است/)).toBeTruthy();
    expect(screen.queryByLabelText('پاسخ شما')).toBeNull();
    const keys = calls.filter((c) => c.method === 'POST').map((c) => c.key);
    expect(keys.every((k) => typeof k === 'string')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'سفارش SG-48222' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/orders/${ID(50)}`));
  });
});
