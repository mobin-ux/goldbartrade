import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { createAppRouter } from '../router.js';
import { SHELL } from '../test-shell.js';

/* AdminDelivery.dc.html (Phase 6b). */

const ID = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f${String(n).padStart(4, '0')}`;
const SLOT = '2026-12-20T07:30:00.000Z';
const SLOT_END = '2026-12-20T09:30:00.000Z';

type Call = { method: string; path: string; body: unknown; idempotencyKey: string | null };

function stubApi(routes: Record<string, unknown>, post: Record<string, unknown> = {}): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const method = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ method, path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null, idempotencyKey: headers['Idempotency-Key'] ?? null });
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: new Date().toISOString() });
      if (method === 'POST' && path in post) return Response.json(post[path]);
      if (path in routes) return Response.json(routes[path]);
      if (path === '/v1/staff/dashboard/shell') return Response.json(SHELL);
      return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
    }),
  );
  return calls;
}

const row = (n: number, instrument: string, barSizeMg: string | null, count: number, status: string, extra: Record<string, unknown> = {}) => ({
  id: ID(n),
  number: n,
  code: `SG-D-${n}`,
  instrument,
  barSizeMg,
  count,
  quantity: barSizeMg ? String(Number(barSizeMg) * count) : String(count),
  feeToman: '900000',
  status,
  slotStart: SLOT,
  slotEnd: SLOT_END,
  createdAt: SLOT,
  readyAt: null,
  deliveredAt: null,
  cancelledAt: null,
  cancelledBy: null,
  customer: { id: ID(900 + n), name: `مشتری ${n}`, mobileMasked: '+98912***4510' },
  stockShort: false,
  ...extra,
});

const piece = (n: number, extra: Record<string, unknown>) => ({
  id: ID(500 + n),
  code: `C-00${n}`,
  kind: 'COIN_BATCH',
  status: 'FREE',
  eq750Mg: null,
  coinCount: null,
  sealNumber: null,
  location: 'گاوصندوق ۱',
  ...extra,
});

const detail = (r: ReturnType<typeof row>, candidates: unknown[], pieces: unknown[] = []) => ({
  delivery: {
    ...r,
    customerAvailable: '1200',
    pieces,
    codeSentAt: r.status === 'READY' ? SLOT : null,
    codeAttempts: 0,
    codeMaxAttempts: 5,
    preparedByName: null,
    deliveredByName: null,
    cancelReason: null,
    hasReceipt: false,
  },
  candidates,
  gallery: { name: 'گالری شرقی گلد، اصفهان', address: null, hours: null },
  days: [{ date: '2026-12-20', slots: [{ start: SLOT, end: SLOT_END, full: false }] }],
  safeSessions: [{ id: ID(77), note: 'خروج امروز', openerName: 'الهام', confirmerName: 'نیما', openedAt: SLOT }],
});

const coinRow = row(7716, 'EMAMI_COIN', null, 3, 'REQUESTED');
const barRow = row(7712, 'GOLD_750', '2500', 2, 'READY');
const list = {
  deliveries: [coinRow, barRow],
  total: 2,
  offset: 0,
  limit: 100,
  counts: { ALL: 2, REQUESTED: 1, READY: 1, DELIVERED: 0, CANCELLED: 0 },
  kpis: { requested: 1, requestedShort: 0, ready: 1, nextReadySlot: SLOT, monthCount: 18, monthGoldMg: '61500', monthCoins: '7' },
};

describe('AdminDelivery', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('sets coins aside in pick order, splitting the last batch under a new seal in an OUTBOUND session', async () => {
    const calls = stubApi(
      {
        '/v1/staff/deliveries': list,
        [`/v1/staff/deliveries/${ID(7716)}`]: detail(coinRow, [
          piece(41, { coinCount: '2', sealNumber: 'S-5120' }),
          piece(42, { coinCount: '10', sealNumber: 'S-5121' }),
        ]),
      },
      { [`/v1/staff/deliveries/${ID(7716)}/prepare`]: {} },
    );
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/delivery'] }))} />);
    expect(await screen.findByText('۳ سکه امامی', { selector: 'td' })).toBeTruthy();
    expect(screen.getByText('۶۱٫۵۰۰ گرم و ۷ سکه')).toBeTruthy();
    const prepare = (await screen.findByRole('button', { name: 'آماده‌سازی و ارسال کد' })) as HTMLButtonElement;
    expect(prepare.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/C-0041/));
    fireEvent.click(screen.getByLabelText(/C-0042/));
    expect(await screen.findByText(/۱ سکه با پلمب فعلی تحویل می‌شود و ۹ سکه با پلمب تازه/)).toBeTruthy();
    expect(prepare.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('جلسه خروج گاوصندوق'), { target: { value: ID(77) } });
    fireEvent.change(screen.getByLabelText('شماره پلمب تازه برای باقی‌مانده'), { target: { value: 'S-9002' } });
    await waitFor(() => expect(prepare.disabled).toBe(false));
    fireEvent.click(prepare);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/prepare'))).toBe(true));
    const post = calls.find((c) => c.method === 'POST' && c.path.endsWith('/prepare'));
    expect(post?.body).toEqual({ pieceIds: [ID(541), ID(542)], safeSessionId: ID(77), remainderSealNumber: 'S-9002' });
    expect(post?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('hand-over needs the ID check, the six-digit code, a receipt image and an open session', async () => {
    stubApi({
      '/v1/staff/deliveries': list,
      [`/v1/staff/deliveries/${ID(7712)}`]: detail(barRow, [], [
        { ...piece(30, { code: 'B-0030', kind: 'DELIVERY_BAR', status: 'RESERVED_DELIVERY', eq750Mg: '2500' }) },
      ]),
      [`/v1/staff/deliveries/${ID(7716)}`]: detail(coinRow, []),
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/delivery'] }))} />);
    fireEvent.click(await screen.findByRole('button', { name: '۷۷۱۲' }));
    const hand = (await screen.findByRole('button', { name: 'ثبت تحویل' })) as HTMLButtonElement;
    expect(screen.getByText('B-0030')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('کارت ملی اصل با تصویر احراز هویت مطابقت دارد'));
    fireEvent.change(screen.getByLabelText('کد تحویل ۶ رقمی پیامک‌شده را مشتری اعلام کرد'), { target: { value: '۱۲۳۴۵۶' } });
    fireEvent.change(screen.getByLabelText('جلسه خروج گاوصندوق'), { target: { value: ID(77) } });
    // still no receipt
    expect(hand.disabled).toBe(true);
    expect((screen.getByLabelText('کد تحویل ۶ رقمی پیامک‌شده را مشتری اعلام کرد') as HTMLInputElement).value).toBe('123456');
  });
});
