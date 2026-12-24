import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { createAppRouter } from './router.js';

const DEPOSIT_ID = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

function stubApi(routes: Record<string, unknown>) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const path = new URL(url).pathname;
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: new Date().toISOString() });
      if (path in routes) return Response.json(routes[path]);
      // Slice 6c: home and the buy screen read the customer's settings (defaults here).
      if (path === '/v1/preferences') return Response.json({ preferences: { notifyTransactions: true, notifyPriceAlerts: true, notifyNews: true, hideBalances: false, buyUnit: 'TOMAN' } });
      // Slice 6d: no staff message is on the home screen unless a test puts one there.
      if (path === '/v1/broadcasts/banner') return Response.json({ banner: null });
      return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
    }),
  );
  return calls;
}

describe('customer screens', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows a rejected deposit with its Persian reason and the refund-safe message', async () => {
    const calls = stubApi({
      [`/v1/deposits/${DEPOSIT_ID}`]: {
        deposit: {
          id: DEPOSIT_ID,
          amountIrr: '30000000',
          amountToman: '3000000',
          state: 'REJECTED',
          trackingNumber: 'TRK-1',
          bankCode: '017',
          paidAt: '2026-11-21T08:30:00.000Z',
          sourceCardMasked: '5022-29**-****-7740',
          cardCheck: 'FAIL',
          statementCheck: 'PENDING',
          rejectReason: 'CARD_OWNER_MISMATCH',
          refundToMasked: null,
          createdAt: '2026-11-21T08:31:00.000Z',
          decidedAt: '2026-11-21T09:00:00.000Z',
        },
      },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: [`/deposit/${DEPOSIT_ID}`] }))} />);
    expect(await screen.findByText('رسید تأیید نشد')).toBeTruthy();
    expect(await screen.findByText(/نام صاحب کارت واریزکننده با نام شما یکی نیست/)).toBeTruthy();
    const apiCall = calls.find((c) => c.url.includes('/v1/deposits/'));
    expect(apiCall?.init?.credentials).toBe('include');
    expect((apiCall?.init?.headers as Record<string, string>)['X-Requested-With']).toBe('sharghi');
  });

  it('shows the wallet with pending deposits separate from the available balance', async () => {
    stubApi({
      '/v1/wallet': {
        wallet: {
          irr: { available: '2864058000', reservedWithdrawal: '50000000', reservedOrder: '0', pendingDeposits: '100000000' },
          goldMg: { available: '6200', reserved: '0' },
          coins: { available: '1', reserved: '0' },
        },
      },
      '/v1/prices': {
        prices: [
          { instrument: 'GOLD_750', side: 'BUY', priceToman: '24841000', change24hToman: null, publishedAt: '2026-11-15T16:29:00.000Z', stale: false },
          { instrument: 'EMAMI_COIN', side: 'BUY', priceToman: '254600000', change24hToman: null, publishedAt: '2026-11-15T16:29:00.000Z', stale: false },
        ],
      },
      '/v1/deposits': { deposits: [] },
      '/v1/withdrawals': { withdrawals: [] },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/assets'] }))} />);
    expect(await screen.findByText('۲۸۶٬۴۰۵٬۸۰۰')).toBeTruthy();
    expect(await screen.findByText('۱۰٬۰۰۰٬۰۰۰ تومان')).toBeTruthy();
    expect(screen.getByText('۵٬۰۰۰٬۰۰۰ تومان')).toBeTruthy();
    expect(screen.getByText('مبلغ در حال بررسی تا تأیید، جزو موجودی قابل استفاده نیست.')).toBeTruthy();
    // Board figures: ≈ 695,020,000 in all, 41% cash / 59% gold and coins, gold ≈ 154,014,200.
    expect(await screen.findByText('۶۹۵٬۰۲۰٬۰۰۰')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'ترکیب دارایی: ۴۱ درصد تومان، ۵۹ درصد طلا و سکه' })).toBeTruthy();
    expect(screen.getByText('≈ ۱۵۴٬۰۱۴٬۲۰۰ تومان')).toBeTruthy();
  });

  it('lists trades, deposits and withdrawals together and filters them by kind', async () => {
    stubApi({
      '/v1/orders': { orders: [ORDER] },
      '/v1/deposits': { deposits: [{ ...DEPOSIT, state: 'UNDER_REVIEW', decidedAt: null }] },
      '/v1/withdrawals': { withdrawals: [WITHDRAWAL] },
      '/v1/wallet/adjustments': { adjustments: [{ id: WITHDRAWAL.id, unit: 'XAU750_MG', direction: 'DEBIT', amount: '1250', createdAt: WITHDRAWAL.createdAt }] },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/transactions'] }))} />);
    expect(await screen.findByText('خرید طلا')).toBeTruthy();
    expect(screen.getByText('+۰٫۴۰۰')).toBeTruthy();
    expect(screen.getByText('+۱۰٬۰۰۰٬۰۰۰')).toBeTruthy();
    expect(screen.getByText('در حال بررسی')).toBeTruthy();
    expect(screen.getByText('ناموفق')).toBeTruthy();
    expect(screen.getByText('اصلاح موجودی')).toBeTruthy();
    expect(screen.getByText('–۱٫۲۵۰')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'واریز' }));
    expect(screen.queryByText('اصلاح موجودی')).toBeNull();
    expect(screen.queryByText('خرید طلا')).toBeNull();
    expect(screen.getByText('واریز تومان')).toBeTruthy();
  });

  it('shows a completed order with its server figures and tracking code', async () => {
    stubApi({ [`/v1/orders/${ORDER.id}`]: { order: ORDER } });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: [`/orders/${ORDER.id}`] }))} />);
    expect(await screen.findByRole('heading', { name: 'خرید طلا', level: 1 })).toBeTruthy();
    expect(screen.getByText('انجام شد')).toBeTruthy();
    expect(screen.getByText('۲۴٬۸۴۱٬۰۰۰ تومان')).toBeTruthy();
    expect(screen.getByText('۵۰٬۰۰۰ تومان')).toBeTruthy();
    expect(screen.getByText('SG-58124903')).toBeTruthy();
  });

  it('shows a returned withdrawal with the bank of its IBAN and a retry', async () => {
    stubApi({ [`/v1/withdrawals/${WITHDRAWAL.id}`]: { withdrawal: WITHDRAWAL } });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: [`/withdrawals/${WITHDRAWAL.id}`] }))} />);
    expect(await screen.findByText('برداشت ناموفق بود. مبلغ به کیف پول شما برگشت.')).toBeTruthy();
    expect(screen.getByText(/بانک سامان/)).toBeTruthy();
    expect(screen.getByText('IR۵۶ •••• •••• ۹۰۳۱')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'تلاش دوباره' })).toBeTruthy();
  });
});

const ORDER = {
  id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61',
  humanCode: 'SG-58124903',
  instrument: 'GOLD_750',
  side: 'BUY',
  status: 'COMPLETED',
  outcomeReason: null,
  priceToman: '24841000',
  feePpm: '5000',
  quantity: '400',
  notionalIrr: '99500000',
  feeIrr: '500000',
  feeToman: '50000',
  totalIrr: '100000000',
  reviewDeadline: '2026-11-15T16:29:00.000Z',
  createdAt: '2026-11-15T16:29:00.000Z',
  decidedAt: '2026-11-15T16:29:00.000Z',
  now: '2026-11-15T16:30:00.000Z',
};

const DEPOSIT = {
  id: DEPOSIT_ID,
  amountIrr: '100000000',
  amountToman: '10000000',
  state: 'APPROVED',
  trackingNumber: '6602917745',
  bankCode: '012',
  paidAt: '2026-11-15T16:10:00.000Z',
  sourceCardMasked: '6104-33**-****-4218',
  cardCheck: 'PASS',
  statementCheck: 'MATCHED',
  rejectReason: null,
  refundToMasked: null,
  createdAt: '2026-11-15T16:10:00.000Z',
  decidedAt: '2026-11-15T16:40:00.000Z',
};

const WITHDRAWAL = {
  id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a71',
  amountIrr: '200000000',
  amountToman: '20000000',
  state: 'RETURNED',
  ibanMasked: 'IR56-****-****-9031',
  ibanBankCode: '056',
  holdReason: null,
  paidTrackingNumber: null,
  payoutBatchId: null,
  createdAt: '2026-11-11T06:00:00.000Z',
  decidedAt: '2026-11-11T12:00:00.000Z',
};
