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

  it('shows published buy/sell prices, staleness and sell capacity on the pricing page', async () => {
    const capacity = (instrument: string, unit: string, n: string) => ({ instrument, unit, vault: n, customerLiabilities: '0', capacity: n });
    stubApi({
      '/v1/staff/pricing': {
        pricing: {
          instruments: [
            {
              instrument: 'GOLD_750',
              priceStepToman: '1000',
              latest: {
                id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
                instrument: 'GOLD_750',
                midToman: '24717000',
                buySpreadPpm: '5000',
                sellSpreadPpm: '5000',
                feePpm: '5000',
                customerBuyToman: '24841000',
                customerSellToman: '24593000',
                source: 'PRIMARY',
                publishedAt: '2026-11-23T08:00:00.000Z',
                expiresAt: null,
                stale: true,
              },
              latestTick: null,
              manual: null,
              capacity: capacity('GOLD_750', 'XAU750_MG', '1000000'),
            },
            { instrument: 'EMAMI_COIN', priceStepToman: '100000', latest: null, latestTick: null, manual: null, capacity: capacity('EMAMI_COIN', 'EMAMI_PC', '100') },
          ],
          settings: { buySpreadPpm: '5000', sellSpreadPpm: '5000', feePpm: '5000', stalenessSeconds: 60 },
          now: '2026-11-23T08:05:00.000Z',
        },
      },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/pricing'] }))} />);
    expect(await screen.findByText(/۲۴٬۸۴۱٬۰۰۰/)).toBeTruthy();
    expect(screen.getByText(/۲۴٬۵۹۳٬۰۰۰/)).toBeTruthy();
    expect(screen.getByText('قیمت قدیمی است')).toBeTruthy();
    expect(screen.getByText('هنوز قیمتی منتشر نشده است.')).toBeTruthy();
    expect(screen.getByText('ارسال برای تأیید دوم')).toBeTruthy();
  });

  it('shows the desk queue with claim / decide actions and recent decisions', async () => {
    const base = {
      customerId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0001',
      customerName: 'مریم کریمی',
      kycLevel: 'L2',
      instrument: 'GOLD_750',
      side: 'BUY',
      quantity: '40000',
      priceToman: '24841000',
      referenceMidToman: '24717000',
      feePpm: '5000',
      notionalIrr: '9936400000',
      feeIrr: '49682000',
      totalIrr: '9986082000',
      reviewDeadline: new Date(Date.now() + 60_000).toISOString(),
      claimedAt: null,
      decidedBy: null,
      rejectReasonCode: null,
      riskFlags: { OVER_AUTO_CAP: true, adverseMovePpm: '0' },
      autoApproved: false,
      adverseMovePpm: '0',
      withinTolerance: true,
      version: 1,
      createdAt: '2026-11-23T08:00:00.000Z',
    };
    stubApi({
      '/v1/staff/auth/me': { staff: { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f00aa', username: 'nima', displayName: 'نیما', role: 'DESK', permissions: ['decide_orders'] } },
      '/v1/staff/desk': {
        desk: {
          orders: [
            { ...base, id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f1001', humanCode: 'SG-000000001001', state: 'PENDING_REVIEW', claimedBy: null, claimedByName: null },
            {
              ...base,
              id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f1002',
              humanCode: 'SG-000000001002',
              state: 'CLAIMED',
              claimedBy: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f00aa',
              claimedByName: 'نیما',
              withinTolerance: false,
              adverseMovePpm: '8000',
            },
          ],
          recent: [
            { ...base, id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f1003', humanCode: 'SG-000000001003', state: 'REJECTED', rejectReasonCode: 'PRICE_MOVE', claimedBy: null, claimedByName: null },
          ],
          strip: {
            capacity: [
              { instrument: 'GOLD_750', unit: 'XAU750_MG', vault: '200000', customerLiabilities: '65295', openBuyOrders: '0', capacity: '134705' },
              { instrument: 'EMAMI_COIN', unit: 'EMAMI_PC', vault: '20', customerLiabilities: '7', openBuyOrders: '0', capacity: '13' },
            ],
            freeLiquidityIrr: '21400000000',
            priceTolerancePpm: '5500',
            autoApprovalCapMg: '5000',
            autoApprovalCapCoins: '1',
            reviewWindowSeconds: 120,
            exposureBreached: false,
          },
          now: new Date().toISOString(),
        },
      },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/desk'] }))} />);
    expect(await screen.findByText('SG-000000001001')).toBeTruthy();
    expect(screen.getByText('برداشتن سفارش برای بررسی')).toBeTruthy();
    expect(await screen.findByText('در دست شما')).toBeTruthy();
    expect(screen.getByText('تأیید خارج از محدوده')).toBeTruthy();
    expect(screen.getAllByText('رد سفارش').length).toBeGreaterThan(0);
    expect(screen.getByText(/۱۳۴٫۷۰۵/)).toBeTruthy();
    expect(screen.getByText('رد شد · جابه‌جایی قیمت بیش از حد مجاز')).toBeTruthy();
  });

  it('shows market status, per-side kill switches and the weekly schedule', async () => {
    const weekly = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'].map((day) => ({
      day,
      sessions: day === 'fri' ? [{ open: '10:00', close: '14:00', extraSpreadPpm: '2000', orderCapMg: '50000' }] : [{ open: '09:00', close: '22:00', extraSpreadPpm: null, orderCapMg: null }],
    }));
    stubApi({
      '/v1/staff/market': {
        market: {
          status: {
            open: true,
            closedReason: null,
            closesAt: '2026-11-23T18:30:00.000Z',
            nextOpenAt: null,
            messageFa: null,
            extraSpreadPpm: null,
            orderCapMg: null,
            disabledSides: [{ instrument: 'GOLD_750', side: 'BUY' }],
            now: '2026-11-23T08:00:00.000Z',
          },
          kills: [{ scope: 'INSTRUMENT_SIDE', instrument: 'GOLD_750', side: 'BUY', reason: null, setAt: '2026-11-23T07:00:00.000Z' }],
          closedMessageFa: 'بازار بسته است',
          tradingHours: { timezone: 'Asia/Tehran', weekly, closedOnOfficialHolidays: true },
          specialDays: [],
        },
      },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/market'] }))} />);
    expect(await screen.findByText('بازار باز است')).toBeTruthy();
    expect(screen.getAllByText('موقتاً متوقف')).toHaveLength(1);
    expect(screen.getAllByText('فعال')).toHaveLength(3);
    expect(screen.getByText('جمعه')).toBeTruthy();
    expect(screen.getByText('توقف همه معاملات')).toBeTruthy();
  });

  const orderRow = (over: Record<string, unknown> = {}) => ({
    id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f2001',
    humanCode: 'SG-000000002001',
    customerId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0001',
    customerName: 'امیر صادقی',
    kycLevel: 'L3',
    instrument: 'GOLD_750',
    side: 'SELL',
    state: 'COMPLETED',
    quantity: '8000',
    priceToman: '24593000',
    referenceMidToman: '24717000',
    feePpm: '5000',
    notionalIrr: '1967440000',
    feeIrr: '9837200',
    totalIrr: '1957602800',
    reviewDeadline: '2026-11-23T08:02:00.000Z',
    claimedBy: null,
    claimedByName: null,
    claimedAt: null,
    decidedBy: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f00aa',
    decidedByName: 'نیما احمدی',
    decidedAt: '2026-11-23T08:01:00.000Z',
    rejectReasonCode: null,
    riskFlags: {},
    autoApproved: false,
    adverseMovePpm: null,
    withinTolerance: null,
    journalId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f3001',
    version: 4,
    createdAt: '2026-11-23T08:00:00.000Z',
    ...over,
  });

  it('lists orders with tab counts, approver and status (AdminOrders)', async () => {
    stubApi({
      '/v1/staff/orders': {
        orders: [orderRow(), orderRow({ id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f2002', humanCode: 'SG-000000002002', side: 'BUY', autoApproved: true, decidedBy: null, decidedByName: null })],
        total: 2,
        offset: 0,
        limit: 50,
        counts: { all: 2, DESK: 0, COMPLETED: 2, NOT_DONE: 0, MANUAL_REVIEW: 0 },
        kpis: { completedValueIrr: '2000000000', completedBuys: 1, completedSells: 1 },
      },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/orders'] }))} />);
    expect(await screen.findByText('SG-000000002001')).toBeTruthy();
    expect(screen.getByText('نیما احمدی')).toBeTruthy();
    expect(screen.getByText('سیستم')).toBeTruthy();
    expect(screen.getByText('تکمیل · خودکار')).toBeTruthy();
    expect(screen.getByText('در انتظار میز ۰')).toBeTruthy();
    expect(screen.getByText('خروجی اکسل')).toBeTruthy();
  });

  it('shows the order summary, timeline and balanced ledger lines (AdminOrderDetail)', async () => {
    const id = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f2001';
    stubApi({
      [`/v1/staff/orders/${id}`]: {
        order: orderRow(),
        rejectNote: null,
        quote: { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4001', humanCode: 'Q-000000088213', inputMode: 'QUANTITY', createdAt: '2026-11-23T07:59:50.000Z', expiresAt: '2026-11-23T08:00:20.000Z' },
        timeline: [
          { kind: 'quote_locked', actorType: 'customer', actorName: null, data: {}, createdAt: '2026-11-23T08:00:00.000Z' },
          { kind: 'claim', actorType: 'staff', actorName: 'نیما احمدی', data: {}, createdAt: '2026-11-23T08:00:15.000Z' },
        ],
        journals: [
          {
            id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f3001',
            humanNumber: '204418',
            type: 'ORDER_SELL_COMPLETED',
            createdAt: '2026-11-23T08:01:00.000Z',
            lines: [
              { ownerType: 'customer', accountKind: 'reserved_order', unit: 'XAU750_MG', side: 'debit', amount: '8000' },
              { ownerType: 'company', accountKind: 'fee_revenue', unit: 'IRR', side: 'credit', amount: '9837200' },
            ],
          },
        ],
        supervisoryEnabled: false,
      },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: [`/orders/${id}`] }))} />);
    expect(await screen.findByText('سفارش SG-000000002001')).toBeTruthy();
    expect(screen.getByText('Q-000000088213')).toBeTruthy();
    expect(screen.getByText(/سفارش را برداشت/)).toBeTruthy();
    expect(screen.getByText('درآمد کارمزد')).toBeTruthy();
    expect(screen.getByText('۹٬۸۳۷٬۲۰۰')).toBeTruthy();
    expect(screen.getByText('غیرفعال در تنظیمات — بعداً قابل روشن‌شدن است')).toBeTruthy();
  });

  it('treasury: KPIs, piece table, open count difference and the dual-control safe log', async () => {
    const unit = (vault: string, liabilities: string, capacity: string, coveragePpm: string | null) => ({
      vault,
      pieceBacked: vault,
      backingPieces: 3,
      ledgerVault: vault,
      source: 'PIECES',
      customerLiabilities: liabilities,
      openBuyOrders: '0',
      capacity,
      coveragePpm,
    });
    const session = {
      id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f6001',
      purpose: 'INTAKE',
      state: 'CLOSED',
      openerId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f00a1',
      openerName: 'شیما زارعی',
      confirmerId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f00a2',
      confirmerName: 'کاوه مرادی',
      requestedAt: '2026-11-23T07:30:00.000Z',
      openedAt: '2026-11-23T07:35:00.000Z',
      closedAt: '2026-11-23T07:50:00.000Z',
      note: null,
      version: 3,
    };
    stubApi({
      '/v1/staff/treasury': {
        treasury: {
          gold: unit('1248420', '1086215', '134705', '1149300'),
          coins: unit('64', '51', '13', '1254901'),
          countDiffOpen: true,
          openItems: [
            { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f8001', kind: 'COUNT_DIFF', state: 'OPEN', refType: 'vault_count', refId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f9001', unit: 'XAU750_MG', amount: '-302', note: null, createdAt: '2026-11-23T08:00:00.000Z' },
          ],
          activeCount: null,
          lastCount: null,
          safe: { active: [], recent: [session] },
          deliveryBars: [{ sizeMg: '2500', free: 2, reserved: 1 }],
          now: '2026-11-23T08:05:00.000Z',
        },
      },
      '/v1/staff/inventory/pieces': {
        pieces: [
          {
            id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fa001',
            code: 'P-0412',
            kind: 'MELTED',
            status: 'FREE',
            scaleWeightMg: '112340',
            purityPpt: '740',
            eq750Mg: '110842',
            coinCount: null,
            assayCode: '88120',
            lab: 'آزمایشگاه الف',
            sealNumber: null,
            location: 'قفسه ۲',
            reservedForDeliveryId: null,
            backing: true,
            version: 1,
            createdAt: '2026-11-23T07:40:00.000Z',
          },
        ],
        total: 1,
        offset: 0,
        limit: 200,
        counts: { ALL: 33, MELTED: 26, DELIVERY_BAR: 5, COIN_BATCH: 1, IN_TRANSIT: 1 },
      },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/treasury'] }))} />);
    expect(await screen.findByText('۱۲۴۸٫۴۲۰ گرم')).toBeTruthy();
    expect(screen.getByText('حداقل مجاز ۱۰۰٪ · وضعیت سالم')).toBeTruthy();
    expect(screen.getByText('اختلاف شمارش باز است؛ تأیید خودکار سفارش‌ها متوقف شد.')).toBeTruthy();
    expect(await screen.findByText('P-۰۴۱۲')).toBeTruthy();
    expect(screen.getByText('۱۱۰٫۸۴۲ گرم')).toBeTruthy();
    expect(screen.getAllByText('آزاد').length).toBeGreaterThan(0);
    expect(screen.getByText(/شیما زارعی \+ کاوه مرادی/)).toBeTruthy();
    expect(screen.getByText('هر باز شدن گاوصندوق دو نفر لازم دارد و در گزارش فعالیت ثبت می‌شود.')).toBeTruthy();
  });

  const counterparty = (over: Record<string, unknown>) => ({
    id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fc001',
    name: 'کارگاه آبشده نیکان',
    type: 'MELT_ASSAY',
    unit: 'XAU750_MG',
    settlementTerms: { mode: 'PREPAY', settlementDays: 1, feePpm: 0 },
    minLot: '5000',
    maxLot: '200000',
    creditLimitIrr: '15000000000',
    creditUsedIrr: '6150000000',
    creditHeadroomIrr: '8850000000',
    creditUsedPpm: '410000',
    weightToleranceMgPer100g: '50',
    status: 'ACTIVE',
    statusReason: null,
    score: 84,
    metrics: { fillRatePpm: 980000, avgDelayHours: 10, assayDiffRatePpm: 12000, trades: 40 },
    pendingApprovals: [],
    version: 1,
    createdAt: '2026-11-20T08:00:00.000Z',
    ...over,
  });
  const hedgeTrade = (over: Record<string, unknown>) => ({
    id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fd001',
    humanCode: 'H-1031',
    counterpartyId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fc001',
    counterpartyName: 'کارگاه آبشده نیکان',
    side: 'BUY',
    instrument: 'GOLD_750',
    unit: 'XAU750_MG',
    quantity: '25000',
    priceToman: '24640000',
    feePpm: '0',
    notionalIrr: '6160000000',
    feeIrr: '0',
    totalIrr: '6160000000',
    purposeCode: 'BAND_REBALANCE',
    state: 'OPEN',
    settlementDueAt: '2026-11-24T08:00:00.000Z',
    note: null,
    createdBy: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f00a1',
    createdAt: '2026-11-23T08:00:00.000Z',
    version: 2,
    cashLeg: { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fd101', direction: 'PAY', state: 'PAID', amountIrr: '6160000000', settledAt: '2026-11-23T08:10:00.000Z', journalId: null, trackingNumber: null },
    goldLeg: { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fd201', direction: 'RECEIVE', state: 'PENDING_DELIVERY', expectedQty: '25000', actualQty: null, discrepancyQty: null, toleranceQty: null, pieceIds: [], deliveredAt: null },
    allocations: [],
    allocatedQty: '0',
    ...over,
  });

  it('counterparties: list by type with terms, credit use, score and a pending second approval', async () => {
    stubApi({
      '/v1/staff/counterparties': {
        counterparties: [
          counterparty({}),
          counterparty({
            id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fc002',
            name: 'ریخته‌گری آریا',
            status: 'LIMITED',
            score: 62,
            settlementTerms: { mode: 'PREPAY', settlementDays: 3, feePpm: 0 },
            pendingApprovals: [{ id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fe001', type: 'SUSPEND_COUNTERPARTY', createdAt: '2026-11-23T08:00:00.000Z' }],
          }),
        ],
      },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/counterparties'] }))} />);
    expect(await screen.findByText('کارگاه آبشده نیکان')).toBeTruthy();
    expect(screen.getByText('عمده‌فروش‌ها، کارگاه‌های ذوب و صرافی‌هایی که شرکت با آن‌ها پوشش می‌گیرد؛ با سقف اعتبار و سابقه عملکرد.')).toBeTruthy();
    expect(screen.getByText('پیش‌پرداخت · فردا')).toBeTruthy();
    expect(screen.getByText('پیش‌پرداخت · ۳ روز')).toBeTruthy();
    expect(screen.getAllByText('۵٫۰۰۰ گرم تا ۲۰۰٫۰۰۰ گرم').length).toBe(2);
    expect(screen.getAllByText(/۴۱٫۰۰٪ مصرف/).length).toBe(2);
    expect(screen.getByText('۸۴')).toBeTruthy();
    expect(screen.getByText('محدود')).toBeTruthy();
    expect(screen.getByText('در انتظار تأیید دوم')).toBeTruthy();
    expect(screen.getAllByText('افزودن همکار').length).toBeGreaterThan(0);
  });

  it('hedging: exposure vs target, limits and the trade list with leg states', async () => {
    const exposure = (over: Record<string, unknown>) => ({
      vault: '1248420',
      receivable: '25000',
      payable: '0',
      customerLiabilities: '1086215',
      hardNet: '162205',
      economicNet: '187205',
      target: '150000',
      band: '20000',
      open: '37205',
      inBand: false,
      ...over,
    });
    stubApi({
      '/v1/staff/hedging': {
        hedging: {
          gold: exposure({}),
          coins: exposure({ vault: '64', receivable: '0', customerLiabilities: '51', hardNet: '13', economicNet: '13', target: '10', band: '5', open: '3', inBand: true }),
          policy: { backToBackAboveMg: '50000', targetMg: '150000', bandMg: '20000', maxLongMg: '60000', maxShortMg: '60000', maxExposureToman: '1500000000', maxOpenHours: 4 },
          openTrades: 1,
          now: '2026-11-23T08:20:00.000Z',
        },
      },
      '/v1/staff/hedging/trades': {
        trades: [
          hedgeTrade({}),
          hedgeTrade({
            id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fd002',
            humanCode: 'H-1029',
            state: 'DISCREPANCY',
            goldLeg: { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fd202', direction: 'RECEIVE', state: 'DISCREPANCY', expectedQty: '40000', actualQty: '39880', discrepancyQty: '-120', toleranceQty: '20', pieceIds: [], deliveredAt: null },
          }),
        ],
        total: 2,
      },
      '/v1/staff/counterparties': { counterparties: [counterparty({})] },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/hedging'] }))} />);
    expect(await screen.findByText('وضعیت طلا نسبت به هدف')).toBeTruthy();
    expect(screen.getByText('۱۸۷٫۲۰۵ گرم')).toBeTruthy();
    expect(screen.getByText('۱۵۰٫۰۰۰ گرم ± ۲۰٫۰۰۰')).toBeTruthy();
    expect(screen.getByText('بیرون از محدوده')).toBeTruthy();
    expect(screen.getByText('رد شدن از هر سقف، نوار بالای میز را قرمز و تأیید خودکار را متوقف می‌کند.')).toBeTruthy();
    expect(await screen.findByText('H-۱۰۳۱')).toBeTruthy();
    expect(screen.getAllByText('خرید از همکار').length).toBeGreaterThan(0);
    expect(screen.getAllByText('پرداخت شد').length).toBe(2);
    expect(screen.getByText('در انتظار تحویل')).toBeTruthy();
    expect(screen.getByText('اختلاف · تسویه ریالی')).toBeTruthy();
    expect(screen.getByText(/اختلاف عیار · -?۰٫۱۲۰ گرم/)).toBeTruthy();
  });

  it('dashboard: queues needing action and the coverage / capacity / liquidity strip', async () => {
    stubApi({
      '/v1/staff/dashboard': {
        dashboard: {
          queues: { deskOpen: 4, manualReview: 0, nearestDeadline: '2026-11-23T08:02:00.000Z', depositsPending: 7, withdrawalsPending: 4, kycPending: 5, approvalsPending: 3 },
          market: { open: true, closedReason: null, closesAt: null, nextOpenAt: null, messageFa: null, extraSpreadPpm: null, orderCapMg: null, disabledSides: [], now: '2026-11-23T08:00:00.000Z' },
          kills: [],
          capacity: [
            { instrument: 'GOLD_750', unit: 'XAU750_MG', vault: '162205', customerLiabilities: '141164', openBuyOrders: '0', capacity: '134705', coveragePpm: '1149050' },
            { instrument: 'EMAMI_COIN', unit: 'EMAMI_PC', vault: '13', customerLiabilities: '10', openBuyOrders: '0', capacity: '3', coveragePpm: '1300000' },
          ],
          freeLiquidityIrr: '21400000000',
          today: { orders: 186, completed: 175, completedValueIrr: '161240000000' },
          exposureBreached: false,
          exposureBreachReasons: [],
          now: '2026-11-23T08:00:00.000Z',
        },
      },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/'] }))} />);
    expect(await screen.findByText('نیاز به اقدام · ۲۳')).toBeTruthy();
    expect(screen.getByText('سفارش در میز')).toBeTruthy();
    expect(screen.getByText('۱۱۴٫۹۰٪')).toBeTruthy();
    expect(screen.getByText(/۱۳۴٫۷۰۵/)).toBeTruthy();
  });
});
