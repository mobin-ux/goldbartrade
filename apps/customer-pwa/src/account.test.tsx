import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { limitText, nationalIdChecks } from './pages/kyc.js';
import { createAppRouter } from './router.js';

function stubApi(routes: Record<string, unknown>) {
  const calls: Array<{ path: string; method: string }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      calls.push({ path, method: init?.method ?? 'GET' });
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

const open = (path: string) => render(<App router={createAppRouter(createMemoryHistory({ initialEntries: [path] }))} />);

const PROFILE = {
  profile: {
    customerId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a01',
    mobileMasked: '0912***6789',
    level: 'L2',
    firstName: 'علی',
    lastName: 'محمدی',
    nationalIdMasked: '001****678',
    status: 'ACTIVE',
  },
};

describe('sign-in and account screens (Login, Otp, Profile, Verification, Notifications boards)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('keeps the code button off until the terms are accepted, then checks the number', async () => {
    const calls = stubApi({ '/v1/auth/otp/request': { ok: true, expiresInSeconds: 120, resendAfterSeconds: 90 } });
    open('/login');
    const submit = await screen.findByRole('button', { name: 'دریافت کد تأیید' });
    expect(submit.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('برای ادامه، قوانین را بپذیرید.')).toBeTruthy();

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.change(screen.getByLabelText('شماره موبایل'), { target: { value: '0912' } });
    fireEvent.click(submit);
    expect(await screen.findByText('شماره موبایل را کامل وارد کنید؛ مثل ۰۹۱۲۳۴۵۶۷۸۹.')).toBeTruthy();
    expect(calls.some((c) => c.path === '/v1/auth/otp/request')).toBe(false);

    // Persian digits are accepted; the field is 16px so iOS does not zoom into it.
    fireEvent.change(screen.getByLabelText('شماره موبایل'), { target: { value: '۰۹۱۲۳۴۵۶۷۸۹' } });
    fireEvent.click(submit);
    expect(await screen.findByText('۰۹۱۲ ۳۴۵ ۶۷۸۹')).toBeTruthy();
    // The resend countdown starts from the server's resendAfterSeconds (90 s → 01:30).
    expect(screen.getByText(/۰۱:(۳۰|۲۹)/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ارسال دوباره' }).hasAttribute('disabled')).toBe(true);
  });

  it('shows the profile with initials, bank count and level, and asks before signing out', async () => {
    const calls = stubApi({
      '/v1/profile': PROFILE,
      '/v1/bank-accounts': {
        instruments: [
          { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a11', kind: 'CARD', masked: '6104-33**-****-4218', bankCode: '012', status: 'VERIFIED', holderName: null, createdAt: '2026-11-01T00:00:00.000Z' },
          { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a12', kind: 'IBAN', masked: 'IR56-****-****-9031', bankCode: '056', status: 'DELETED', holderName: null, createdAt: '2026-11-01T00:00:00.000Z' },
        ],
      },
      '/v1/auth/logout': { ok: true },
    });
    open('/account');
    expect(await screen.findByText('علی محمدی')).toBeTruthy();
    expect(screen.getByText('ع‌م')).toBeTruthy();
    expect(await screen.findByText('۱ حساب')).toBeTruthy();
    expect(screen.getByText('سطح ۲')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'خروج از حساب' }));
    expect(await screen.findByText('از حساب خارج می‌شوید؟')).toBeTruthy();
    expect(calls.some((c) => c.path === '/v1/auth/logout')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'خروج' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/v1/auth/logout' && c.method === 'POST')).toBe(true));
  });

  it('draws one card per level with its limits and marks the current one', async () => {
    stubApi({
      '/v1/kyc': {
        level: 'L2',
        tiers: {
          L1: { maxOrderMg: null, dailyBuyToman: null, dailyWithdrawalToman: null },
          L2: { maxOrderMg: null, dailyBuyToman: '500000000', dailyWithdrawalToman: '100000000' },
          L3: { maxOrderMg: null, dailyBuyToman: '5000000000', dailyWithdrawalToman: '1000000000' },
        },
        requests: [],
      },
    });
    open('/verification');
    const current = await screen.findByRole('region', { name: 'سطح ۲، هویت' });
    expect(current.getAttribute('data-state')).toBe('current');
    expect(current.textContent).toContain('سطح فعلی شما');
    expect(current.textContent).toContain('۵۰۰ میلیون تومان');
    expect(screen.getByRole('region', { name: 'سطح ۳، تصویری' }).textContent).toContain('۵ میلیارد تومان');
    expect(screen.getByRole('button', { name: /ارتقا به سطح ۳/ }).hasAttribute('disabled')).toBe(true);
  });

  it('groups notifications by day, marks unread ones and opens the related order', async () => {
    const orderId = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61';
    stubApi({
      '/v1/notifications': {
        unread: 1,
        notifications: [
          { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a91', kind: 'ORDER_COMPLETED', data: { orderId }, readAt: null, createdAt: new Date().toISOString() },
        ],
      },
    });
    open('/notifications');
    expect(await screen.findByRole('heading', { name: 'امروز' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'خوانده‌نشده' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'خواندن همه' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /سفارش شما انجام شد/ }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'امروز' })).toBeNull());
  });
});

describe('account helpers', () => {
  it('checks the national-code check digit', () => {
    expect(nationalIdChecks('0499370899')).toBe(true);
    expect(nationalIdChecks('0012345678')).toBe(false);
    expect(nationalIdChecks('1111111111')).toBe(false);
    expect(nationalIdChecks('12345')).toBe(false);
  });

  it('writes limits in millions or billions of Toman', () => {
    expect(limitText(null)).toBe('غیرفعال');
    expect(limitText('500000000')).toBe('۵۰۰ میلیون تومان');
    expect(limitText('5000000000')).toBe('۵ میلیارد تومان');
    expect(limitText('1500000')).toBe('۱٬۵۰۰٬۰۰۰ تومان');
  });
});
