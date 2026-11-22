import { cleanup, render, screen } from '@testing-library/react';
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
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/wallet'] }))} />);
    expect(await screen.findByText('۲۸۶٬۴۰۵٬۸۰۰ تومان')).toBeTruthy();
    expect(await screen.findByText('۱۰٬۰۰۰٬۰۰۰ تومان')).toBeTruthy();
    expect(screen.getByText('مبلغ در حال بررسی تا تأیید، جزو موجودی قابل استفاده نیست.')).toBeTruthy();
  });
});
