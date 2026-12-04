import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { createAppRouter } from '../router.js';
import { jalaliYearStart, weekStart } from './jalali.js';
import { axisTop, bucketVolume, reportRange } from './reports.js';

const ID = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f${n.toString().padStart(4, '0')}`;
const period = { from: '2026-11-11', to: '2026-11-24' };

const volumeDays = [
  { date: '2026-11-20', buyMg: '286000', sellMg: '190000' },
  { date: '2026-11-21', buyMg: '310000', sellMg: '204000' },
  { date: '2026-11-22', buyMg: '0', sellMg: '0' },
];

function routes(overrides: Record<string, unknown> = {}) {
  return {
    '/v1/staff/reports/volume': { volume: { period, days: volumeDays } },
    '/v1/staff/reports/rejections': {
      rejections: {
        period,
        ordersPlaced: 1200,
        rows: [
          { reason: 'PRICE_MOVE', buy: 9, sell: 4 },
          { reason: 'CAPACITY_OR_LIQUIDITY', buy: 2, sell: 3 },
          { reason: 'ACCOUNT_RESTRICTION', buy: 2, sell: 1 },
          { reason: 'SUSPECTED_FRAUD', buy: 1, sell: 0 },
          { reason: 'OTHER', buy: 0, sell: 0 },
          { reason: 'EXPIRED', buy: 1, sell: 1 },
        ],
      },
    },
    '/v1/staff/reports/top-customers': {
      topCustomers: {
        period,
        customers: [
          { customerId: ID(1), name: 'رضا حسینی', level: 'L3', volumeIrr: '98400000000', trades: 27 },
          { customerId: ID(2), name: null, level: 'L2', volumeIrr: '22100000000', trades: 14 },
        ],
      },
    },
    '/v1/staff/reports/customer-growth': {
      customerGrowth: { period, days: [{ date: '2026-11-23', total: 4702 }, { date: '2026-11-24', total: 4812 }] },
    },
    ...overrides,
  };
}

function stubApi(r: Record<string, unknown>, failing?: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = new URL(url).pathname;
      if (path === failing) return Response.json({ code: 'NOT_FOUND', message: 'x' }, { status: 404 });
      if (path in r) return Response.json(r[path]);
      return Response.json({ status: 'ok', service: 'api', version: '0', time: new Date().toISOString() });
    }),
  );
}

describe('AdminReports', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('builds the ranges and buckets in Tehran days, Iranian weeks and Jalali months', () => {
    // 2026-11-24 is Tuesday 3 Azar 1405; 1 Farvardin 1405 was 2026-03-21
    expect(reportRange('d14', '2026-11-24')).toEqual({ from: '2026-11-11', to: '2026-11-24' });
    expect(reportRange('d30', '2026-11-24')).toEqual({ from: '2026-10-26', to: '2026-11-24' });
    expect(jalaliYearStart('2026-11-24')).toBe('2026-03-21');
    expect(weekStart('2026-11-24')).toBe('2026-11-21');
    expect(weekStart('2026-11-21')).toBe('2026-11-21');

    const weeks = bucketVolume(volumeDays, 'week');
    expect(weeks.map((w) => [w.start, w.buyMg, w.sellMg])).toEqual([
      ['2026-11-14', 286000n, 190000n],
      ['2026-11-21', 310000n, 204000n],
    ]);
    // Azar 1405 starts on 2026-11-22
    expect(bucketVolume(volumeDays, 'month').map((m) => [m.label, m.buyMg])).toEqual([
      ['آبان', 596000n],
      ['آذر', 0n],
    ]);
    expect(axisTop(0)).toBe(3);
    expect(axisTop(310)).toBe(600);
    expect(axisTop(450)).toBe(600);
  });

  it('shows the volume chart, rejections, top customers and growth', async () => {
    stubApi(routes());
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/reports'] }))} />);
    expect(await screen.findByRole('heading', { name: 'گزارش‌ها' })).toBeTruthy();
    expect(await screen.findByRole('img', { name: '۲۹ · خرید مشتریان: ۲۸۶٫۰۰۰ گرم · فروش مشتریان: ۱۹۰٫۰۰۰ گرم' })).toBeTruthy();
    // rejections: "other" hidden when it never happened; the total is a share of every order placed
    expect(await screen.findByText('جابه‌جایی قیمت بیش از حد مجاز')).toBeTruthy();
    expect(screen.getByText('منقضی (پایان مهلت)')).toBeTruthy();
    expect(screen.queryByText('سایر')).toBeNull();
    expect(screen.getByText('جمع · ۲٫۰۰٪ سفارش‌ها')).toBeTruthy();
    // top customers link to their page; an unnamed one says so
    expect((await screen.findByRole('link', { name: 'رضا حسینی' })).getAttribute('href')).toBe(`/customers/${ID(1)}`);
    expect(screen.getByText('بدون نام')).toBeTruthy();
    expect(screen.getByText('۹٬۸۴۰٬۰۰۰٬۰۰۰')).toBeTruthy();
    expect(await screen.findByRole('img', { name: '۳ آذر · مشتریان: ۴٬۸۱۲' })).toBeTruthy();
  });

  it('says when nothing was traded, and shows an error for a card that fails', async () => {
    stubApi(
      routes({
        '/v1/staff/reports/volume': { volume: { period, days: [{ date: '2026-11-24', buyMg: '0', sellMg: '0' }] } },
        '/v1/staff/reports/top-customers': { topCustomers: { period, customers: [] } },
      }),
      '/v1/staff/reports/customer-growth',
    );
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/reports'] }))} />);
    expect(await screen.findByText('در این بازه معامله طلایی تکمیل نشده است.')).toBeTruthy();
    expect(await screen.findByText('این ماه معامله‌ای تکمیل نشده است.')).toBeTruthy();
    expect(await screen.findByText('خطا در دریافت اطلاعات. دوباره تلاش کنید.')).toBeTruthy();
  });
});
