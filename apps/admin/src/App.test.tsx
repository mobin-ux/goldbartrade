import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { createAppRouter } from './router.js';
import { searchTarget } from './Shell.js';
import { SHELL } from './test-shell.js';

describe('admin shell', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const path = new URL(url).pathname;
        if (path === '/v1/staff/dashboard/shell') return Response.json(SHELL);
        if (path === '/v1/staff/customers') return Response.json({ customers: [] });
        if (path === '/v1/staff/broadcasts') {
          return Response.json({ audiences: { ALL: 12, GOLD_HOLDERS: 3, LEVEL_3: 1, NO_RECENT_TRADE: 4 }, noTradeDays: 30, bannerDays: 7, broadcasts: [] });
        }
        return Response.json({ status: 'ok', service: 'api', version: '0.0.0', time: new Date().toISOString() });
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders the board menu groups, badges, ticker, market pill, bell and account', async () => {
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/broadcast'] }))} />);
    const nav = await screen.findByRole('navigation');
    for (const label of ['داشبورد', 'معاملات', 'میز معاملات', 'قیمت‌گذاری', 'دارایی و پرداخت', 'مشتریان', 'مالی', 'سیستم', 'تأیید دوم', 'گزارش فعالیت']) {
      expect(nav.textContent).toContain(label);
    }
    expect(await screen.findByText('الهام رستمی')).toBeTruthy();
    expect(screen.getByText('مدیر کل')).toBeTruthy();
    expect(screen.getByText('۲۴٬۸۴۱٬۰۰۰')).toBeTruthy();
    expect(screen.getByText('۲۵۲٬۱۰۰٬۰۰۰')).toBeTruthy();
    expect(screen.getByText('بازار باز')).toBeTruthy();
    expect(screen.getByText('تا ۲۲:۰۰')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'اعلان‌ها و موارد منتظر تأیید (۳)' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'تأیید دوم' }).textContent).toContain('۳');
    expect(screen.getByRole('link', { name: 'میز معاملات' }).querySelector('.adm-nav__count--danger')?.textContent).toBe('۳');
    expect(screen.getByRole('link', { name: 'اطلاع‌رسانی' }).getAttribute('aria-current')).toBe('page');
    expect(await screen.findByRole('heading', { name: 'اطلاع‌رسانی' })).toBeTruthy();
  });

  it('sends a mobile number from the top search to customers', async () => {
    const router = createAppRouter(createMemoryHistory({ initialEntries: ['/broadcast'] }));
    render(<App router={router} />);
    const input = await screen.findByRole('textbox', { name: 'جستجو در پنل' });
    fireEvent.change(input, { target: { value: '۰۹۱۲۳۴۵۶۷۸۹' } });
    fireEvent.submit(input.closest('form')!);
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/customers'));
    expect(router.state.location.search).toEqual({ q: '09123456789' });
  });

  it('routes other search text to orders', () => {
    expect(searchTarget('Q-000000088213')).toEqual({ to: '/orders', q: 'Q-000000088213' });
    expect(searchTarget('+98 912 345 6789')).toEqual({ to: '/customers', q: '+989123456789' });
    expect(searchTarget('   ')).toBeNull();
  });
});
