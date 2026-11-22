import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { createAppRouter } from './router.js';

function stubApi(routes: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = new URL(url).pathname;
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: new Date().toISOString() });
      if (path in routes) return Response.json(routes[path]);
      return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
    }),
  );
}

describe('admin staff screens', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders the staff sign-in form without the sidebar', async () => {
    stubApi({});
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/login'] }))} />);
    expect(await screen.findByText('ورود کارکنان')).toBeTruthy();
    expect(screen.getByText('ورود به پنل')).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('lists deposits with their checks and the statement-wait state', async () => {
    stubApi({
      '/v1/staff/deposits': {
        deposits: [
          {
            id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
            customerId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0001',
            amountIrr: '15000000',
            amountToman: '1500000',
            state: 'AWAITING_STATEMENT',
            trackingNumber: 'TRK-A0001',
            bankCode: '017',
            paidAt: '2026-11-21T08:30:00.000Z',
            sourceCardMasked: '6037-99**-****-0006',
            cardCheck: 'PASS',
            statementCheck: 'PENDING',
            rejectReason: null,
            refundToMasked: null,
            createdAt: '2026-11-21T08:31:00.000Z',
            decidedAt: null,
            firstApprovedBy: null,
            approvedBy: null,
          },
        ],
      },
      '/v1/staff/deposits/reconciliation': { balanced: true, differenceIrr: '0', bankIrr: '0', liabilitiesIrr: '0' },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/deposits'] }))} />);
    expect(await screen.findByText('TRK-A0001')).toBeTruthy();
    expect(screen.getAllByText('منتظر صورت‌حساب').length).toBeGreaterThan(0);
    expect(screen.getByText('PASS')).toBeTruthy();
  });
});
