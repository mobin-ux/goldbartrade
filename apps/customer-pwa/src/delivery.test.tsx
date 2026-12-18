import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { createAppRouter } from './router.js';

/* Delivery.dc.html and DeliveryDone.dc.html (Phase 6b). */

const AT = '2026-12-17T10:00:00.000Z';
const DELIVERY_ID = '0190d1e2-f3a4-7b00-8000-000000004471';
const SLOTS = [
  { start: '2026-12-20T06:30:00.000Z', end: '2026-12-20T08:30:00.000Z', full: false },
  { start: '2026-12-20T08:30:00.000Z', end: '2026-12-20T10:30:00.000Z', full: true },
  { start: '2026-12-20T12:30:00.000Z', end: '2026-12-20T14:30:00.000Z', full: false },
];
const GALLERY = { name: 'گالری شرقی گلد، اصفهان', address: 'خیابان چهارباغ', hours: null };

const options = (open: boolean) => ({
  options: {
    open,
    gold: {
      availableMg: '6200',
      sizes: [
        { sizeMg: '1000', feeToman: open ? '450000' : null },
        { sizeMg: '2500', feeToman: open ? '650000' : null },
        { sizeMg: '5000', feeToman: open ? '900000' : null },
        { sizeMg: '10000', feeToman: open ? '1400000' : null },
      ],
    },
    coin: { available: '3', feeToman: open ? '300000' : null },
    cashAvailableToman: '2000000',
    maxItems: 100,
    gallery: GALLERY,
    days: [{ date: '2026-12-20', slots: SLOTS }],
  },
});

const delivery = (status: string) => ({
  id: DELIVERY_ID,
  number: 4471,
  code: 'SG-D-4471',
  instrument: 'GOLD_750',
  barSizeMg: '5000',
  count: 1,
  quantity: '5000',
  feeToman: '900000',
  status,
  slotStart: SLOTS[2]!.start,
  slotEnd: SLOTS[2]!.end,
  createdAt: AT,
  readyAt: null,
  deliveredAt: null,
  cancelledAt: status === 'CANCELLED' ? AT : null,
  cancelledBy: status === 'CANCELLED' ? 'customer' : null,
});

interface Call {
  method: string;
  path: string;
  body: unknown;
  key: string | null;
}

function stubApi(routes: Record<string, unknown>) {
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
        const [status, body] = (route as () => [number, unknown])();
        return Response.json(body, { status });
      }
      if (route !== undefined) return Response.json(route);
      // Slice 6c: home and the buy screen read the customer's settings (defaults here).
      if (call.path === '/v1/preferences') return Response.json({ preferences: { notifyTransactions: true, notifyPriceAlerts: true, notifyNews: true, hideBalances: false, buyUnit: 'TOMAN' } });
      // Slice 6d: no staff message is on the home screen unless a test puts one there.
      if (call.path === '/v1/broadcasts/banner') return Response.json({ banner: null });
      return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
    }),
  );
  return calls;
}

function open(path: string, routes: Record<string, unknown>) {
  const calls = stubApi({ '/v1/notifications': { unread: 0, notifications: [] }, '/v1/deliveries': { deliveries: [] }, ...routes });
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<App router={router} />);
  return { router, calls };
}

describe('physical delivery', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('books a bar: sizes over the balance and full slots are struck out; the server gets only the choice', async () => {
    const { router, calls } = open('/delivery', {
      '/v1/deliveries/options': options(true),
      'POST /v1/deliveries': () => [201, { delivery: delivery('REQUESTED'), gallery: GALLERY }],
      [`/v1/deliveries/${DELIVERY_ID}`]: { delivery: delivery('REQUESTED'), gallery: GALLERY },
    });
    // the largest size that fits is chosen; 10 g is more than the 6.2 g held
    const five = (await screen.findByLabelText('۵ گرم')) as HTMLInputElement;
    expect(five.checked).toBe(true);
    expect((screen.getByLabelText('۱۰ گرم') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('۵٫۰۰۰ گرم، یک شمش')).toBeTruthy();
    expect(screen.getByText('۱٫۲۰۰ گرم')).toBeTruthy();
    expect(screen.getByText('۹۰۰٬۰۰۰ تومان')).toBeTruthy();
    expect(screen.getByText('خیابان چهارباغ')).toBeTruthy();
    // the middle slot is full
    const slots = screen.getAllByRole('radio').filter((r) => (r as HTMLInputElement).name === 'delivery-time') as HTMLInputElement[];
    expect(slots.map((s) => s.disabled)).toEqual([false, true, false]);

    const submit = screen.getByRole('button', { name: 'ثبت درخواست تحویل' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.click(slots[2]!);
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);

    expect(await screen.findByText('نوبت تحویل ثبت شد')).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/delivery/${DELIVERY_ID}`);
    expect(screen.getByText('SG-D-4471')).toBeTruthy();
    expect(screen.getByText('۵٫۰۰۰ گرم از موجودی شما تا زمان تحویل رزرو شده و قابل فروش نیست.')).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST' && c.path === '/v1/deliveries');
    expect(post?.body).toEqual({ instrument: 'GOLD_750', barSizeMg: '5000', count: 1, slotStart: SLOTS[2]!.start });
    expect(post?.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('coins: a count stepper up to the coins held, with the fee per coin', async () => {
    open('/delivery', { '/v1/deliveries/options': options(true) });
    fireEvent.click(await screen.findByLabelText(/^سکه امامی/));
    fireEvent.click(screen.getByRole('button', { name: 'یکی بیشتر' }));
    fireEvent.click(screen.getByRole('button', { name: 'یکی بیشتر' }));
    expect(await screen.findByText('۳ عدد سکه')).toBeTruthy();
    expect(screen.getByText('۰ عدد')).toBeTruthy();
    expect(screen.getByText('۹۰۰٬۰۰۰ تومان')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'یکی بیشتر' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('stays closed until every fee is set (P6-2)', async () => {
    open('/delivery', { '/v1/deliveries/options': options(false) });
    expect(await screen.findByText('تحویل فیزیکی به‌زودی')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'ثبت درخواست تحویل' })).toBeNull();
  });

  it('the customer can cancel a booked delivery', async () => {
    let cancelled = false;
    const { calls } = open(`/delivery/${DELIVERY_ID}`, {
      [`/v1/deliveries/${DELIVERY_ID}`]: () => [200, { delivery: delivery(cancelled ? 'CANCELLED' : 'REQUESTED'), gallery: GALLERY }],
      [`POST /v1/deliveries/${DELIVERY_ID}/cancel`]: () => {
        cancelled = true;
        return [200, { delivery: delivery('CANCELLED') }];
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'لغو درخواست' }));
    fireEvent.click(await screen.findByRole('button', { name: 'بله، لغو شود' }));
    expect(await screen.findByText('درخواست لغو شد')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'لغو درخواست' })).toBeNull();
    expect(calls.some((c) => c.method === 'POST' && c.path === `/v1/deliveries/${DELIVERY_ID}/cancel` && c.key !== null)).toBe(true);
  });
});
