import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { msLeft } from './api.js';
import { gramsToMg } from './pages/trade.js';
import { createAppRouter } from './router.js';

const NOW = '2026-11-23T08:00:00.000Z';
const QUOTE_ID = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0001';
const ORDER_ID = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0002';

const market = (open: boolean) => ({
  market: {
    open,
    closedReason: open ? null : 'HOURS',
    closesAt: null,
    nextOpenAt: open ? null : '2026-11-24T06:30:00.000Z',
    messageFa: open ? null : 'بازار بسته است',
    extraSpreadPpm: null,
    orderCapMg: null,
    disabledSides: [],
    now: NOW,
  },
});

const quote = {
  id: QUOTE_ID,
  humanCode: 'Q-0C1D2E3F0001',
  instrument: 'GOLD_750',
  side: 'BUY',
  inputMode: 'TOMAN',
  status: 'ISSUED',
  priceToman: '24841000',
  feePpm: '5000',
  quantity: '402',
  notionalIrr: '99500000',
  feeIrr: '500000',
  feeToman: '50000',
  totalIrr: '100000000',
  expiresAt: new Date(Date.now() + 30_000).toISOString(),
  createdAt: new Date().toISOString(),
  now: new Date().toISOString(),
};

const order = (status: string, outcomeReason: string | null = null) => ({
  order: {
    id: ORDER_ID,
    humanCode: 'SG-0C1D2E3F0002',
    instrument: 'GOLD_750',
    side: 'BUY',
    status,
    outcomeReason,
    priceToman: '24841000',
    feePpm: '5000',
    quantity: '402',
    notionalIrr: '99500000',
    feeIrr: '500000',
    feeToman: '50000',
    totalIrr: '100000000',
    reviewDeadline: new Date(Date.now() + 120_000).toISOString(),
    createdAt: new Date().toISOString(),
    decidedAt: status === 'PENDING' ? null : new Date().toISOString(),
    now: new Date().toISOString(),
  },
});

function stubApi(opts: { open: boolean; orderResult?: unknown }) {
  const calls: Array<{ method: string; path: string; body: unknown; headers: Record<string, string> }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const method = init?.method ?? 'GET';
      calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: (init?.headers ?? {}) as Record<string, string> });
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: NOW });
      if (path === '/v1/market/status') return Response.json(market(opts.open));
      if (path === '/v1/prices/GOLD_750') {
        return Response.json({ price: { instrument: 'GOLD_750', side: 'BUY', priceToman: '24841000', change24hToman: null, publishedAt: NOW, stale: false } });
      }
      if (path === '/v1/wallet') {
        return Response.json({
          wallet: {
            irr: { available: '2864058000', reservedWithdrawal: '0', reservedOrder: '0', pendingDeposits: '0' },
            goldMg: { available: '6200', reserved: '0' },
            coins: { available: '1', reserved: '0' },
          },
        });
      }
      if (path === '/v1/quotes' && method === 'POST') return Response.json({ quote }, { status: 201 });
      if (path === '/v1/orders' && method === 'POST') return Response.json(opts.orderResult, { status: 201 });
      if (path === `/v1/orders/${ORDER_ID}`) return Response.json(opts.orderResult);
      return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
    }),
  );
  return calls;
}

async function buyThroughConfirm() {
  render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/buy/gold'] }))} />);
  const input = await screen.findByLabelText('مبلغ خرید');
  fireEvent.change(input, { target: { value: '10000000' } });
  fireEvent.click(screen.getByRole('button', { name: 'ادامه خرید' }));
  expect(await screen.findByText('تأیید خرید')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'ثبت سفارش خرید' }));
}

describe('trade shell', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows TradeClosed when the market is closed', async () => {
    stubApi({ open: false });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/buy/gold'] }))} />);
    expect(await screen.findByText('بازار بسته است', { selector: 'h1' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'ادامه خرید' })).toBeNull();
  });

  it('BUY: quote preview → confirm → receipt; the order body is only the quote id', async () => {
    const calls = stubApi({ open: true, orderResult: order('COMPLETED') });
    await buyThroughConfirm();
    expect(await screen.findByText('رسید خرید')).toBeTruthy();
    expect(screen.getByText('SG-0C1D2E3F0002')).toBeTruthy();
    const quoteCall = calls.find((c) => c.path === '/v1/quotes')!;
    expect(quoteCall.body).toEqual({ instrument: 'GOLD_750', side: 'BUY', inputMode: 'TOMAN', amountToman: '10000000' });
    const orderCall = calls.find((c) => c.path === '/v1/orders' && c.method === 'POST')!;
    expect(orderCall.body).toEqual({ quoteId: QUOTE_ID });
    expect(orderCall.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('pending order waits for the desk with the notify note', async () => {
    stubApi({ open: true, orderResult: order('PENDING') });
    await buyThroughConfirm();
    expect(await screen.findByText('سفارش در انتظار تأیید')).toBeTruthy();
    expect(screen.getByText('نتیجه را با اعلان هم خبر می‌دهیم.')).toBeTruthy();
  });

  it('a rejected order explains the price move and the refund', async () => {
    stubApi({ open: true, orderResult: order('FAILED', 'PRICE_MOVE') });
    await buyThroughConfirm();
    expect(await screen.findByText('قیمت بازار در زمان بررسی بیش از حد مجاز تغییر کرد.')).toBeTruthy();
    expect(screen.getByText('مبلغ کامل به کیف پول تومانی شما برگشت.')).toBeTruthy();
  });

  it('home shows the holdings card and the published buy prices from the server', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const path = new URL(url).pathname;
        if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: NOW });
        if (path === '/v1/prices') {
          return Response.json({
            prices: [
              { instrument: 'GOLD_750', side: 'BUY', priceToman: '24841000', change24hToman: '124000', publishedAt: NOW, stale: false },
              { instrument: 'EMAMI_COIN', side: 'BUY', priceToman: '254600000', change24hToman: null, publishedAt: NOW, stale: true },
            ],
          });
        }
        if (path === '/v1/wallet') {
          return Response.json({
            wallet: {
              irr: { available: '2864058000', reservedWithdrawal: '0', reservedOrder: '0', pendingDeposits: '0' },
              goldMg: { available: '6200', reserved: '0' },
              coins: { available: '1', reserved: '0' },
            },
          });
        }
        if (path === '/v1/deposits') return Response.json({ deposits: [] });
        if (path === '/v1/notifications') return Response.json({ notifications: [], unread: 0 });
        return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
      }),
    );
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/'] }))} />);
    expect(await screen.findByText('۲۴٬۸۴۱٬۰۰۰')).toBeTruthy();
    expect(screen.getByText('۲۵۴٬۶۰۰٬۰۰۰')).toBeTruthy();
    // 124,000 on the earlier 24,717,000 → 0.50%; a missing 24h reference shows no change
    expect(screen.getByText('+۰٫۵۰٪')).toBeTruthy();
    expect(screen.getAllByText(/٪$/)).toHaveLength(1);
    expect(screen.getByText('در حال به‌روزرسانی قیمت')).toBeTruthy();
    // ≈ total at the buy prices: 286,405,800 + 6.2 g × 24,841,000 + 1 × 254,600,000
    expect(await screen.findByText('۶۹۵٬۰۲۰٬۰۰۰')).toBeTruthy();
  });
});

describe('trade helpers', () => {
  it('converts grams to mg without floating point', () => {
    expect(gramsToMg('8')).toBe(8000n);
    expect(gramsToMg('8.5')).toBe(8500n);
    expect(gramsToMg('0.125')).toBe(125n);
    expect(gramsToMg('1.')).toBe(1000n);
    expect(gramsToMg('abc')).toBeNull();
  });

  it('counts down on the server clock', () => {
    expect(msLeft('2026-11-23T08:00:30.000Z', '2026-11-23T08:00:00.000Z', 1_000, 11_000)).toBe(20_000);
    expect(msLeft('2026-11-23T08:00:30.000Z', '2026-11-23T08:00:00.000Z', 1_000, 99_000)).toBe(0);
  });
});
