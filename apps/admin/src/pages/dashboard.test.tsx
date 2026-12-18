import type { StaffDashboard } from '@sharghi/contracts';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { createAppRouter } from '../router.js';
import { ago, alertView, shareOf } from './dashboard.js';
import { SHELL } from '../test-shell.js';

const ID = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f${n.toString().padStart(4, '0')}`;
const NOW = '2026-11-23T16:29:00.000Z';
const before = (seconds: number): string => new Date(Date.parse(NOW) - seconds * 1000).toISOString();

function dashboard(overrides: Partial<StaffDashboard> = {}): StaffDashboard {
  return {
    queues: {
      deskOpen: 4,
      manualReview: 0,
      nearestDeadline: before(-60),
      depositsPending: 7,
      depositsPendingIrr: '12840000000',
      withdrawalsPending: 4,
      withdrawalsPendingIrr: '3150000000',
      kycPending: 5,
      kycOldestAt: before(3 * 3600 + 120),
      approvalsPending: 3,
      approvalsOldestAt: before(45 * 60),
      deliveriesNew: 2,
      ticketsOpen: 4,
      ticketsOverdue: 2,
    },
    market: { open: true, closedReason: null, closesAt: null, nextOpenAt: null, messageFa: null, extraSpreadPpm: null, orderCapMg: null, disabledSides: [], now: NOW },
    kills: [],
    capacity: [
      { instrument: 'GOLD_750', unit: 'XAU750_MG', vault: '1250000', customerLiabilities: '1087795', openBuyOrders: '27500', capacity: '134705', coveragePpm: '1149050' },
      { instrument: 'EMAMI_COIN', unit: 'EMAMI_PC', vault: '65', customerLiabilities: '52', openBuyOrders: '0', capacity: '13', coveragePpm: '1250000' },
    ],
    positions: {
      gold: { companyOwned: '162205', open: '37205', target: '0', band: '20000', inBand: false },
      coins: { companyOwned: '13', open: '3', target: '10', band: '5', inBand: true },
    },
    freeLiquidityIrr: '21400000000',
    today: {
      date: '2026-11-23',
      orders: 186,
      buys: 121,
      sells: 65,
      autoApproved: 142,
      rejected: 3,
      expired: 1,
      completed: 182,
      completedValueIrr: '161240000000',
      customerBuyMg: '412350',
      customerSellMg: '238900',
      coinBuys: '9',
      coinSells: '4',
      spreadIrr: '1200000000',
      commissionIrr: '400000000',
      avgDeskDecisionSeconds: 38,
    },
    goldPrice: {
      hourly: [
        { at: before(3 * 3600), midToman: '24652000' },
        { at: before(2 * 3600), midToman: '24701000' },
        { at: before(3), midToman: '24717000' },
      ],
      latest: { midToman: '24717000', customerBuyToman: '24841000', customerSellToman: '24593000', source: 'PRIMARY', publishedAt: before(3) },
    },
    alerts: [
      { code: 'EXPOSURE_BREACHED', reasons: ['GOLD_BAND'], goldOpenMg: '37205', goldBandMg: '20000' },
      { code: 'DEPOSIT_CARD_UNVERIFIED', depositId: ID(1), trackingNumber: '77209', customerName: 'زهرا موسوی', amountIrr: '450000000' },
      { code: 'VAULT_COUNT_PENDING' },
    ],
    exposureBreached: true,
    exposureBreachReasons: ['GOLD_BAND'],
    now: NOW,
    ...overrides,
  };
}

const orders = {
  orders: [
    {
      id: ID(11), humanCode: 'SG-48218', customerId: ID(21), customerName: 'نرگس جعفری', kycLevel: 'L3', instrument: 'GOLD_750', side: 'BUY', state: 'COMPLETED',
      quantity: '2100', priceToman: '24841000', referenceMidToman: '24717000', feePpm: '5000', notionalIrr: '521661000', feeIrr: '2608305', totalIrr: '524269305',
      reviewDeadline: NOW, claimedBy: null, claimedByName: null, claimedAt: null, decidedBy: null, rejectReasonCode: null, riskFlags: {}, autoApproved: true,
      adverseMovePpm: null, withinTolerance: null, version: 1, createdAt: before(120), decidedByName: null, decidedAt: before(119), journalId: ID(31),
    },
    {
      id: ID(12), humanCode: 'SG-48215', customerId: ID(22), customerName: 'محمد کاظمی', kycLevel: 'L2', instrument: 'GOLD_750', side: 'BUY', state: 'REJECTED',
      quantity: '22000', priceToman: '24841000', referenceMidToman: '24717000', feePpm: '5000', notionalIrr: '5465020000', feeIrr: '27325100', totalIrr: '5492345100',
      reviewDeadline: NOW, claimedBy: ID(41), claimedByName: 'میز', claimedAt: before(500), decidedBy: ID(41), rejectReasonCode: 'PRICE_MOVE', riskFlags: {}, autoApproved: false,
      adverseMovePpm: null, withinTolerance: null, version: 3, createdAt: before(540), decidedByName: 'میز', decidedAt: before(480), journalId: null,
    },
  ],
  total: 2,
  offset: 0,
  limit: 7,
  counts: { all: 2, DESK: 0, COMPLETED: 1, NOT_DONE: 1, MANUAL_REVIEW: 0 },
  kpis: { completedValueIrr: '524269305', completedBuys: 1, completedSells: 0 },
};

const volume = {
  volume: { period: { from: '2026-11-10', to: '2026-11-23' }, days: [{ date: '2026-11-22', buyMg: '286000', sellMg: '190000' }, { date: '2026-11-23', buyMg: '412350', sellMg: '238900' }] },
};

function stubApi(d: StaffDashboard) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    if (path === '/v1/staff/dashboard/shell') return Response.json(SHELL);
    if (path === '/v1/staff/dashboard') return Response.json({ dashboard: d });
    if (path === '/v1/staff/orders') return Response.json(orders);
    if (path === '/v1/staff/reports/volume') return Response.json(volume);
    if (path === '/v1/staff/reports/DAILY_TRADES/export' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { from: string; to: string };
      return Response.json({ run: { id: ID(9), kind: 'DAILY_TRADES', period: body, trigger: 'STAFF', requestedByName: 'میز', rowCount: 3, sizeBytes: 120, sha256: 'a'.repeat(64), createdAt: NOW } }, { status: 201 });
    }
    if (path.endsWith('/download')) return new Response('order_code');
    return Response.json({ status: 'ok', service: 'api', version: '0', time: NOW });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const renderDashboard = () => render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/'] }))} />);

describe('AdminDashboard', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows the queues, positions, today, the gold price, alerts and the latest orders', async () => {
    stubApi(dashboard());
    renderDashboard();
    // queues: 4 + 7 + 4 + 5 + 3, 2 deliveries and 4 open tickets
    expect(await screen.findByText('۲۹ مورد باز در کل صف‌ها')).toBeTruthy();
    expect(screen.getByText('۱٬۲۸۴٬۰۰۰٬۰۰۰ تومان در انتظار')).toBeTruthy();
    expect(screen.getByText('قدیمی‌ترین ۳ ساعت پیش')).toBeTruthy();
    expect(screen.getByText('قدیمی‌ترین ۴۵ دقیقه پیش')).toBeTruthy();
    expect(within(screen.getByRole('main')).getByText('تحویل فیزیکی')).toBeTruthy();
    expect(screen.getByText('۲ مورد بیش از مهلت')).toBeTruthy();

    // positions
    expect(screen.getByText('۱۱۴٫۹۰٪')).toBeTruthy();
    expect(screen.getByText('بالای حداقل ۱۰۰٪')).toBeTruthy();
    expect(screen.getByText('۱۶۲٫۲۰۵ گرم')).toBeTruthy();
    expect(screen.getByText('۱۳۴٫۷۰۵ گرم')).toBeTruthy();
    expect(screen.getByText('+۳۷٫۲۰۵ گرم')).toBeTruthy();
    expect(screen.getByText('بیرون از محدوده ±۲۰٫۰۰۰ گرم')).toBeTruthy();
    expect(screen.getByText('۱۳ عدد')).toBeTruthy();
    expect(screen.getByText('پوشش ۱۲۵٫۰۰٪ · در محدوده')).toBeTruthy();

    // today at a glance
    expect(screen.getByText('امروز در یک نگاه')).toBeTruthy();
    expect(screen.getByText('۴۱۲٫۳۵۰ گرم')).toBeTruthy();
    expect(screen.getByText('۱۶۰٬۰۰۰٬۰۰۰ تومان')).toBeTruthy();
    expect(screen.getByText('۷۶٫۳۴٪')).toBeTruthy();
    expect(screen.getByText('۳ / ۱')).toBeTruthy();
    expect(screen.getByText('۳۸ ثانیه')).toBeTruthy();

    // the gold price now and its source
    expect(within(screen.getByRole('main')).getByText('۲۴٬۸۴۱٬۰۰۰')).toBeTruthy();
    expect(screen.getByText('منبع اصلی · ۳ ثانیه پیش')).toBeTruthy();

    // alerts link to where they are handled
    expect(screen.getByRole('link', { name: 'وضعیت باز طلا بیرون از محدوده هدف است' }).getAttribute('href')).toBe('/hedging');
    expect(screen.getByText('رسید 77209 · زهرا موسوی · ۴۵٬۰۰۰٬۰۰۰ تومان')).toBeTruthy();
    expect(screen.getByText('دو نفر لازم است: خزانه‌دار و مدیر مالی')).toBeTruthy();

    // volume chart and the latest orders
    expect(await screen.findByRole('img', { name: '۲ · خرید مشتریان: ۴۱۲٫۳۵۰ گرم · فروش مشتریان: ۲۳۸٫۹۰۰ گرم' })).toBeTruthy();
    expect((await screen.findByRole('link', { name: 'SG-48218' })).getAttribute('href')).toBe(`/orders/${ID(11)}`);
    expect(screen.getByText('تکمیل · خودکار')).toBeTruthy();
    expect(screen.getByText('محمد کاظمی')).toBeTruthy();
  });

  it('says when coverage is short and when there is nothing to alert or chart', async () => {
    stubApi(
      dashboard({
        capacity: [{ instrument: 'GOLD_750', unit: 'XAU750_MG', vault: '900', customerLiabilities: '1000', openBuyOrders: '0', capacity: '0', coveragePpm: '900000' }],
        alerts: [],
        goldPrice: { hourly: [], latest: null },
        positions: { gold: { companyOwned: '-100', open: null, target: null, band: null, inBand: null }, coins: { companyOwned: '0', open: null, target: null, band: null, inBand: null } },
      }),
    );
    renderDashboard();
    expect(await screen.findByText('زیر حداقل ۱۰۰٪')).toBeTruthy();
    expect(screen.getByText('هدفی تعیین نشده')).toBeTruthy();
    expect(screen.getByText('هشداری نیست.')).toBeTruthy();
    expect(screen.getByText('امروز قیمتی منتشر نشده است.')).toBeTruthy();
  });

  it('exports the day report as a fresh daily-trades file', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:report'), revokeObjectURL: vi.fn() }));
    const fetchMock = stubApi(dashboard());
    renderDashboard();
    fireEvent.click(await screen.findByRole('button', { name: 'خروجی گزارش روز' }));
    expect(await screen.findByText('گزارش روز ساخته شد')).toBeTruthy();
    const calls = fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${new URL(url).pathname}`);
    expect(calls).toContain('POST /v1/staff/reports/DAILY_TRADES/export');
    await waitFor(() => expect(calls).toContain(`GET /v1/staff/reports/runs/${ID(9)}/download`));
    const post = fetchMock.mock.calls.find(([url]) => new URL(url).pathname.endsWith('/export'))!;
    expect(JSON.parse(String(post[1]!.body))).toEqual({ from: '2026-11-23', to: '2026-11-23' });
  });

  it('words each alert and works out shares and ages', () => {
    expect(shareOf(142, 186)).toBe(763440n);
    expect(shareOf(1, 0)).toBeNull();
    expect(ago(before(59), NOW)).toBe('۵۹ ثانیه پیش');
    expect(ago(before(3 * 86_400), NOW)).toBe('۳ روز پیش');
    expect(alertView({ code: 'SEGREGATION_SHORTFALL', shortfallIrr: '5000000000' })).toMatchObject({ tone: 'danger', detail: '۵۰۰٬۰۰۰٬۰۰۰ تومان باید از حساب عملیاتی جبران شود', to: '/finance' });
    expect(alertView({ code: 'DAY_NOT_CLOSED', businessDate: '2026-11-20', days: 2 })).toMatchObject({ tone: 'warning', detail: '۲۹ آبان ۱۴۰۵ · ۲ روز بسته نشده', to: '/reconciliation' });
    expect(alertView({ code: 'EXPOSURE_BREACHED', reasons: ['MAX_OPEN_HOURS'], goldOpenMg: '0', goldBandMg: '20000' })).toMatchObject({
      title: 'سقف ریسک رد شده — تأیید خودکار متوقف است',
      detail: 'سقف مدت باز ماندن معامله پوشش',
    });
    expect(alertView({ code: 'PRICE_SOURCE_FALLBACK', source: 'BACKUP', from: before(120), to: before(60), count: 4 }).title).toBe('قیمت از منبع پشتیبان منتشر شد');
    expect(alertView({ code: 'COUNT_DIFF_OPEN', count: 1 }).detail).toBe('۱ مورد باز · تأیید خودکار متوقف است');
  });
});
