import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { createAppRouter } from '../router.js';
import { quantity } from './reconcile.js';
import { SHELL } from '../test-shell.js';

function stubApi(routes: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = new URL(url).pathname;
      if (path === '/v1/staff/dashboard/shell') return Response.json(SHELL);
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: new Date().toISOString() });
      if (path in routes) return Response.json(routes[path]);
      return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
    }),
  );
}

const DATE = '2026-11-14';
const ID = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f${n.toString().padStart(4, '0')}`;
const open = { bank: 2, vault: 0, counterparties: 0, ledger: 0 };
const day = {
  businessDate: DATE,
  cutoffFrom: '2026-11-13T20:30:00.000Z',
  cutoffTo: '2026-11-14T20:30:00.000Z',
  state: 'OPEN',
  reconciledAt: null,
  openCases: 2,
  closeApprovalRequestId: null,
  closedBy: null,
  closedByName: null,
  closedAt: null,
  openBySource: open,
  resolvedBySource: { bank: 0, vault: 0, counterparties: 0, ledger: 0 },
};
const subject = { trackingNumber: null, iban: null, journalType: null, counterpartyName: null };
const baseCase = {
  businessDate: DATE,
  unit: 'IRR',
  resolution: null,
  openedRunId: ID(9),
  resolvedRunId: null,
  resolvedAt: null,
  createdAt: '2026-11-14T21:00:00.000Z',
  resolvedBy: null,
  resolvedRef: null,
  carriedUntil: null,
  note: null,
  overdue: false,
};

function routes(overrides: Record<string, unknown> = {}) {
  return {
    '/v1/staff/reconciliation/days': {
      days: [
        day,
        {
          ...day,
          businessDate: '2026-11-13',
          state: 'CLOSED',
          openCases: 0,
          closedByName: 'کاوه مرادی',
          openBySource: { bank: 0, vault: 0, counterparties: 0, ledger: 0 },
          resolvedBySource: { bank: 0, vault: 0, counterparties: 1, ledger: 0 },
        },
      ],
    },
    [`/v1/staff/reconciliation/days/${DATE}`]: {
      day,
      snapshot: { customerFundsBankIrr: '184206500000', operatingBankIrr: '1', customerLiabilitiesIrr: '184206500000', segregationGapIrr: '0' },
      cases: [
        { ...baseCase, id: ID(1), kind: 'BANK_UNMATCHED_LINE', refKey: ID(11), amount: '-500000', state: 'OPEN', subject: { ...subject, trackingNumber: '77214', iban: 'IR760170000000000000000002' } },
        { ...baseCase, id: ID(2), kind: 'BANK_UNMATCHED_JOURNAL', refKey: `${ID(12)}:customer_funds_bank`, amount: '800000000', state: 'OPEN', subject: { ...subject, journalType: 'DEPOSIT' } },
      ],
      runs: [],
      openLedgerFindings: 0,
      openInventoryItems: 0,
      blocking: { openCases: 2, overdueCarried: 0, ledgerFindings: 0, inventoryItems: 0, total: 2 },
      vault: {
        goldLedgerMg: '1248420000',
        coinsLedger: '64',
        count: { completedAt: '2026-11-14T17:34:00.000Z', goldMgCounted: '1248420000', goldMgLedger: '1248420000', coinsCounted: '64', coinsLedger: '64' },
      },
    },
    [`/v1/staff/reconciliation/days/${DATE}/counterparties`]: {
      counterparties: [{ counterpartyId: ID(3), counterpartyName: 'طلای بازار مرکزی', unit: 'XAU750_MG', derivedNet: '65000', statedNet: '65000', revision: 1, differenceNet: '0' }],
    },
    '/v1/staff/treasury/segregation': {
      segregation: { accounts: { customerFunds: [{ id: ID(4), bankNameFa: 'بانک ملت', iban: 'IR760170000000000000000001' }], operating: [] }, transfers: [] },
    },
    '/v1/staff/bank-statements': {
      statements: [{ id: ID(5), companyIban: 'IR760170000000000000000001', lineCount: 312, matchedCount: 311, createdAt: '2026-11-14T19:40:00.000Z' }],
    },
    ...overrides,
  };
}

describe('AdminReconcile', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('formats signed figures in their unit', () => {
    expect(quantity('IRR', '-500000')).toBe('−۵۰٬۰۰۰ تومان');
    expect(quantity('XAU750_MG', '120')).toBe('۰٫۱۲۰ گرم');
    expect(quantity('XAU750_MG', '1248420')).toBe('۱٬۲۴۸٫۴۲۰ گرم');
    expect(quantity('EMAMI_PC', '64')).toBe('۶۴ عدد');
  });

  it('shows the four sources, open cases with their actions, past days and the statements', async () => {
    stubApi(routes());
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/reconciliation'] }))} />);
    // bank has open cases; gold, coins and counterparties agree
    expect(await screen.findByText(/۳ از ۴ تطبیق‌شده/)).toBeTruthy();
    expect(screen.getByText('وجوه مشتریان ↔ بانک')).toBeTruthy();
    expect(screen.getByText('طلای دفتر کل ↔ شمارش گاوصندوق')).toBeTruthy();
    expect(screen.getByText('ردیف صورت‌حساب بدون سند · ۷۷۲۱۴')).toBeTruthy();
    expect(screen.getByText('واریز مشتری در صورت‌حساب نیست')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'سند اصلاحی' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'تطبیق دستی' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'انتقال به روز بعد' })).toHaveLength(2);
    // an open day cannot be closed
    expect(screen.getByRole('button', { name: 'بستن روز' }).hasAttribute('disabled') || screen.getByRole('button', { name: 'بستن روز' }).getAttribute('data-disabled') === 'true').toBe(true);
    expect(screen.getByText('تا مغایرت باز هست، روز بسته نمی‌شود')).toBeTruthy();
    // past days name the checker of a closed day
    expect(screen.getByText('کاوه مرادی')).toBeTruthy();
    expect(screen.getByText('۱ مغایرت · بسته شد')).toBeTruthy();
    expect(await screen.findByText('۳۱۱')).toBeTruthy();
    expect(screen.getAllByText('۱٬۲۴۸٬۴۲۰٫۰۰۰ گرم')).toHaveLength(2);
    // a correcting journal goes to the second approval with its note
    fireEvent.click(screen.getByRole('button', { name: 'سند اصلاحی' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText('توضیح'), { target: { value: 'کارمزد بانک' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'سند اصلاحی' }));
    const calls = () =>
      (fetch as unknown as { mock: { calls: Array<[string, RequestInit | undefined]> } }).mock
        .calls;
    await waitFor(() => {
      const post = calls().find(
        ([url, init]) =>
          url.endsWith(`/v1/staff/reconciliation/cases/${ID(1)}/correct`) &&
          init?.method === 'POST',
      );
      expect(post?.[1]?.body).toBe(
        JSON.stringify({ counterAccount: 'expenses', note: 'کارمزد بانک' }),
      );
    });
  });

  it('says so when no day has been reconciled yet', async () => {
    stubApi(routes({ '/v1/staff/reconciliation/days': { days: [] } }));
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/reconciliation'] }))} />);
    expect(await screen.findByText(/هنوز روزی تطبیق نشده است/)).toBeTruthy();
  });

  it('shows an error when the day cannot be loaded', async () => {
    const r = routes() as Record<string, unknown>;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const path = new URL(url).pathname;
        if (path === '/v1/staff/dashboard/shell') return Response.json(SHELL);
        // a 4xx is not retried, so the error state shows at once
        if (path === `/v1/staff/reconciliation/days/${DATE}`) return Response.json({ code: 'NOT_FOUND', message: 'x' }, { status: 404 });
        if (path in r) return Response.json(r[path]);
        return Response.json({ status: 'ok', service: 'api', version: '0', time: new Date().toISOString() });
      }),
    );
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/reconciliation'] }))} />);
    expect(await screen.findByText('خطا در دریافت اطلاعات. دوباره تلاش کنید.')).toBeTruthy();
  });
});
