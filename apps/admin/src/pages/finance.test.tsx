import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { createAppRouter } from '../router.js';
import { financePeriods, jalaliMonthStart } from './finance.js';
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

const ID = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f${n.toString().padStart(4, '0')}`;
const wacUnit = {
  realisedToDateIrr: '0',
  midToman: '24717000',
  events: 4,
};
const finance = {
  period: { from: '2026-11-22', to: '2026-11-24', startsAt: '2026-11-21T20:30:00.000Z', endsAt: '2026-11-24T20:30:00.000Z' },
  income: { spreadIrr: '19200000000', commissionIrr: '17040000000', counterpartyImprovementIrr: '520000000', deliveryFeesIrr: '0', ordersCounted: 40, hedgesCounted: 3, hedgesWithoutMid: 1 },
  counterpartyFeesIrr: '3700000',
  expenses: { totalIrr: '14500000000', byGroup: [] },
  netBeforeTaxIrr: '22260000000',
  goldEquivalent: { mg: '90060', midToman: '24717000', publishedAt: '2026-11-24T16:00:00.000Z' },
  goldAcquiredMg: '45200',
  companyGoldMg: { start: '117005', end: '162205' },
  wac: {
    units: [
      { ...wacUnit, unit: 'XAU750_MG', quantity: '162205', basisIrr: '39000000000', averageCostToman: '24043623', realisedIrr: '150000000', markIrr: '40092209850', unrealisedIrr: '1092209850', capitalWithoutMid: 0 },
      { ...wacUnit, unit: 'EMAMI_PC', quantity: '64', basisIrr: '0', averageCostToman: '0', realisedIrr: '0', markIrr: null, unrealisedIrr: null, capitalWithoutMid: 1 },
    ],
    unattributedJournals: 0,
  },
};
const journals = [
  { id: ID(1), number: '204418', type: 'ORDER_SELL_COMPLETED', createdAt: '2026-11-24T16:24:00.000Z', actorType: 'staff', actorName: 'نیما احمدی', causationType: 'order', causationId: ID(11), debits: [{ unit: 'IRR', amount: '1967440000' }, { unit: 'XAU750_MG', amount: '8000' }] },
  { id: ID(2), number: '204417', type: 'REVERSAL:HEDGE_TRADE_OPEN', createdAt: '2026-11-24T16:12:00.000Z', actorType: 'system', actorName: null, causationType: 'hedge_trade', causationId: ID(12), debits: [{ unit: 'XAU750_MG', amount: '15000' }] },
];
const policies = {
  minCompanyGoldMg: '100000',
  freeLiquidityToman: '1000000000',
  profitToGoldPpm: '500000',
  targetMg: '150000',
  bandMg: '20000',
  taxRatePpm: null,
  pending: [] as Array<{ approvalId: string; key: string; createdAt: string }>,
};

function routes(overrides: Record<string, unknown> = {}) {
  return {
    '/v1/staff/finance': { finance },
    '/v1/staff/ledger/journals': { journals },
    '/v1/staff/treasury/policies': { policies },
    '/v1/staff/treasury/segregation': {
      segregation: { customerFundsBankIrr: '184200000000', customerLiabilitiesIrr: '184200000000', operatingBankIrr: '21400000000', accounts: { customerFunds: [], operating: [] }, transfers: [] },
    },
    '/v1/staff/auth/me': { staff: { id: ID(9), username: 'elham', displayName: 'الهام رستمی', role: 'GENERAL_MANAGER', permissions: ['view_dashboard_reports', 'settings_staff'] } },
    ...overrides,
  };
}

describe('AdminFinance', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('builds the periods from whole Jalali months', () => {
    // 2026-11-24 is 3 Azar 1405; Azar starts on 2026-11-22, Aban on 2026-10-23, Mehr on 2026-09-23
    expect(jalaliMonthStart('2026-11-24')).toBe('2026-11-22');
    expect(financePeriods('2026-11-24').map((p) => [p.id, p.from, p.to, p.label])).toEqual([
      ['current', '2026-11-22', '2026-11-24', 'آذر ۱۴۰۵ تا امروز'],
      ['previous', '2026-10-23', '2026-11-21', 'آبان ۱۴۰۵'],
      ['quarter', '2026-09-23', '2026-11-24', 'سه ماه اخیر'],
    ]);
  });

  it('shows income, gold, average cost, journals, the disabled profit-to-gold card, policies and segregation', async () => {
    stubApi(routes());
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/finance'] }))} />);
    expect(await screen.findByText('درآمد اسپرد')).toBeTruthy();
    expect(screen.getByText('۱٬۹۲۰ میلیون · ۵۲٪')).toBeTruthy();
    expect(screen.getByText('۱٬۹۲۰')).toBeTruthy();
    expect(screen.getAllByText('میلیون تومان').length).toBe(4);
    expect(screen.getByText('۵۲ میلیون · ۱٫۴٪')).toBeTruthy();
    expect(screen.getByText('ذخیره مالیات: در انتظار نرخ مالیات')).toBeTruthy();
    expect(screen.getByText('۹۰٫۰۶۰')).toBeTruthy();
    expect(screen.getByText(/^شروع .+: ۱۱۷٫۰۰۵ گرم$/)).toBeTruthy();
    expect(screen.getByText('۱ معامله پوشش بدون قیمت مرجع')).toBeTruthy();
    expect(screen.getByText('۲۴٬۰۴۳٬۶۲۳ تومان')).toBeTruthy();
    expect(screen.getByText('۱ آورده سهامداران بدون قیمت منتشرشده (با بهای صفر)')).toBeTruthy();
    // journals: labelled, staff named, reversals marked, metal-only amounts in grams
    expect(await screen.findByText('فروش مشتری · ۸ گرم')).toBeTruthy();
    expect(screen.getByText('نیما احمدی')).toBeTruthy();
    expect(screen.getByText('برگشت: معامله پوشش')).toBeTruthy();
    expect(screen.getByText('۱۵٫۰۰۰ گرم')).toBeTruthy();
    // profit-to-gold waits for a tax rate
    const create = await screen.findByRole('button', { name: 'ساخت پیشنهاد خرید' });
    expect(create.hasAttribute('disabled') || create.getAttribute('data-disabled') === 'true').toBe(
      true,
    );
    expect(screen.getByText('۵۰٪ نتیجه خالص پس از ذخیره مالیات')).toBeTruthy();
    // policies: a general manager may edit
    expect(screen.getByText('۱۵۰٫۰۰۰ ± ۲۰ گرم')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'ویرایش' })).toBeTruthy();
    expect(await screen.findByText('خرید طلای شرکت از حساب وجوه مشتریان مسدود است.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'خروجی برای حسابدار' })).toBeTruthy();
  });

  it('shows a pending policy change instead of the edit button', async () => {
    stubApi(routes({ '/v1/staff/treasury/policies': { policies: { ...policies, pending: [{ approvalId: ID(5), key: 'treasury.floors', createdAt: '2026-11-24T10:00:00.000Z' }] } } }));
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/finance'] }))} />);
    expect(await screen.findByText('در انتظار تأیید دوم')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'ویرایش' })).toBeNull();
  });

  it('shows an error when the period cannot be loaded', async () => {
    const r = routes() as Record<string, unknown>;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const path = new URL(url).pathname;
        if (path === '/v1/staff/dashboard/shell') return Response.json(SHELL);
        if (path === '/v1/staff/finance') return Response.json({ code: 'NOT_FOUND', message: 'x' }, { status: 404 });
        if (path in r) return Response.json(r[path]);
        return Response.json({ status: 'ok', service: 'api', version: '0', time: new Date().toISOString() });
      }),
    );
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/finance'] }))} />);
    expect(await screen.findByText('خطا در دریافت اطلاعات. دوباره تلاش کنید.')).toBeTruthy();
  });
});
