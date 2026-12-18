import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { passcodeLock } from './api.js';
import { createAppRouter } from './router.js';

/* Slice 6c: Settings.dc.html, Security.dc.html, Passcode.dc.html and the passcode lock screen. */

const ID = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f${String(n).padStart(4, '0')}`;
const AT = '2026-12-01T10:00:00.000Z';

interface Call {
  method: string;
  path: string;
  body: unknown;
  key: string | null;
}

type Reply = ((call: Call) => [number, unknown]) | Record<string, unknown>;

function stubApi(routes: Record<string, Reply>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      const headers = (init.headers ?? {}) as Record<string, string>;
      const call: Call = {
        method: init.method ?? 'GET',
        path: u.pathname,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : null,
        key: headers['Idempotency-Key'] ?? null,
      };
      calls.push(call);
      if (call.path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: AT });
      const route = routes[`${call.method} ${call.path}`] ?? routes[call.path];
      if (typeof route === 'function') {
        const [status, body] = (route as (c: Call) => [number, unknown])(call);
        return Response.json(body, { status });
      }
      if (route !== undefined) return Response.json(route);
      // Slice 6d: no staff message is on the home screen unless a test puts one there.
      if (call.path === '/v1/broadcasts/banner') return Response.json({ banner: null });
      return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
    }),
  );
  return calls;
}

const PREFS = { notifyTransactions: true, notifyPriceAlerts: true, notifyNews: false, hideBalances: false, buyUnit: 'TOMAN' };

const device = (n: number, browser: string, system: string, current: boolean) => ({
  id: ID(n),
  browser,
  system,
  signedInAt: AT,
  lastSeenAt: AT,
  current,
});

const SECURITY = {
  passcode: { enabled: true, changedAt: '2026-10-04T08:30:00.000Z' },
  relockMinutes: 5,
  maxAttempts: 5,
  devices: [device(1, 'CHROME', 'ANDROID', true), device(2, 'SAFARI', 'IOS', false), device(3, 'CHROME', 'WINDOWS', false)],
};

const HOME = {
  '/v1/profile': {
    profile: { customerId: ID(9), mobileMasked: '0912***6789', level: 'L2', firstName: 'علی', lastName: 'محمدی', nationalIdMasked: '001****678', status: 'ACTIVE' },
  },
  '/v1/wallet': {
    wallet: {
      irr: { available: '2864058000', reservedWithdrawal: '0', reservedOrder: '0', pendingDeposits: '0' },
      goldMg: { available: '6200', reserved: '0' },
      coins: { available: '1', reserved: '0' },
    },
  },
  '/v1/prices': { prices: [] },
  '/v1/notifications': { unread: 0, notifications: [] },
  '/v1/bank-accounts': { instruments: [] },
  '/v1/deposits': { deposits: [] },
};

function open(path: string, routes: Record<string, Reply>) {
  const calls = stubApi(routes);
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<App router={router} />);
  return { router, calls };
}

/** Taps the board keypad's digit keys (Persian labels). */
function tapPin(pin: string) {
  for (const d of pin) fireEvent.click(screen.getByRole('button', { name: String.fromCharCode(0x06f0 + Number(d)) }));
}

describe('settings, security and the passcode (slice 6c)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    passcodeLock.set(false);
  });

  it('saves a switch on the server and moves it only after the answer', async () => {
    const { calls } = open('/settings', {
      'GET /v1/preferences': { preferences: PREFS },
      'POST /v1/preferences': (c) => [200, { preferences: { ...PREFS, ...(c.body as object) } }],
    });
    const news = await screen.findByRole('switch', { name: 'اعلان اطلاعیه‌ها و اخبار' });
    expect(news).toHaveProperty('checked', false);
    expect(screen.getByRole('switch', { name: 'اعلان تراکنش‌ها و برداشت‌ها' })).toHaveProperty('checked', true);
    expect(screen.getByText('۱٫۰٫۰')).toBeTruthy();

    fireEvent.click(news);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'اعلان اطلاعیه‌ها و اخبار' })).toHaveProperty('checked', true));
    const post = calls.find((c) => c.method === 'POST' && c.path === '/v1/preferences');
    expect(post?.body).toEqual({ notifyNews: true });
    expect(post?.key).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: 'گرم' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST').length).toBe(2));
    expect(calls.filter((c) => c.method === 'POST')[1]?.body).toEqual({ buyUnit: 'GRAM' });
  });

  it('lists the devices, keeps withdrawal SMS locked on and signs other devices out', async () => {
    let devices = SECURITY.devices;
    const { calls } = open('/security', {
      'GET /v1/security': () => [200, { ...SECURITY, devices }],
      [`POST /v1/security/devices/${ID(2)}/sign-out`]: () => {
        devices = devices.filter((d) => d.id !== ID(2));
        return [200, { revoked: 1 }];
      },
      'POST /v1/security/devices/sign-out-others': () => {
        devices = devices.filter((d) => d.current);
        return [200, { revoked: 1 }];
      },
    });
    expect(await screen.findByText('آخرین تغییر: ۱۲ مهر ۱۴۰۵')).toBeTruthy();
    const sms = screen.getByRole('switch', { name: 'تأیید پیامکی برای برداشت' });
    expect(sms).toHaveProperty('checked', true);
    expect(sms).toHaveProperty('disabled', true);
    expect(screen.getByText('Chrome روی Android')).toBeTruthy();
    expect(screen.getByText('این دستگاه')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'خروج Chrome روی Android' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'خروج Safari روی iPhone' }));
    expect(await screen.findByText('از Safari روی iPhone خارج شدید.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Safari روی iPhone')).toBeNull());
    expect(calls.find((c) => c.path === `/v1/security/devices/${ID(2)}/sign-out`)?.key).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'خروج از دستگاه‌های دیگر' }));
    expect(await screen.findByText('از دستگاه‌های دیگر خارج شدید.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Chrome روی Windows')).toBeNull());
    expect(screen.queryByRole('button', { name: 'خروج از دستگاه‌های دیگر' })).toBeNull();
  });

  it('sets a passcode: two matching entries, then the SMS code, then the done screen', async () => {
    let enabled = false;
    const { calls } = open('/passcode', {
      'GET /v1/security': () => [200, { ...SECURITY, passcode: enabled ? SECURITY.passcode : { enabled: false, changedAt: null } }],
      'POST /v1/security/passcode/otp': { challengeId: ID(40), expiresInSeconds: 120, resendAfterSeconds: 60 },
      'POST /v1/security/passcode': (c) => {
        if ((c.body as { code: string }).code === '000000') return [401, { code: 'OTP_INVALID', message: 'x' }];
        enabled = true;
        return [200, { passcode: SECURITY.passcode }];
      },
    });
    expect(await screen.findByText('رمز جدید را وارد کنید')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'خاموش کردن رمز ورود' })).toBeNull();
    tapPin('2580');
    expect(await screen.findByText('رمز را دوباره وارد کنید')).toBeTruthy();
    tapPin('2581');
    expect(await screen.findByText('رمزها یکسان نبودند. دوباره رمز جدید را وارد کنید.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    tapPin('2580');
    tapPin('2580');
    const sheet = await screen.findByRole('dialog', { name: 'تأیید با کد پیامکی' });
    expect(calls.find((c) => c.path === '/v1/security/passcode/otp')?.key).toBeTruthy();
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'تأیید با کد پیامکی' }), { target: { value: '000000' } });
    expect(await within(sheet).findByRole('alert')).toBeTruthy();
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'تأیید با کد پیامکی' }), { target: { value: '424242' } });
    expect(await screen.findByText('رمز ورود فعال شد')).toBeTruthy();
    const sets = calls.filter((c) => c.method === 'POST' && c.path === '/v1/security/passcode');
    expect(sets.at(-1)?.body).toEqual({ challengeId: ID(40), code: '424242', passcode: '2580' });
    expect(sets[0]?.key).not.toBe(sets.at(-1)?.key);
  });

  it('turns the passcode off after the SMS code', async () => {
    const { router, calls } = open('/passcode', {
      'GET /v1/security': SECURITY,
      'POST /v1/security/passcode/otp': { challengeId: ID(41), expiresInSeconds: 120, resendAfterSeconds: 60 },
      'POST /v1/security/passcode/off': { passcode: { enabled: false, changedAt: null } },
    });
    expect(await screen.findByText('تغییر رمز ورود')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'خاموش کردن رمز ورود' }));
    const sheet = await screen.findByRole('dialog', { name: 'تأیید با کد پیامکی' });
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'تأیید با کد پیامکی' }), { target: { value: '424242' } });
    await waitFor(() => expect(router.state.location.pathname).toBe('/security'));
    expect(calls.find((c) => c.path === '/v1/security/passcode/off')?.body).toEqual({ challengeId: ID(41), code: '424242' });
  });

  it('shows the lock screen when the server asks for the passcode, then the screen once unlocked', async () => {
    let locked = true;
    const guarded = (body: unknown) => (): [number, unknown] =>
      locked ? [403, { code: 'PASSCODE_REQUIRED', message: 'x' }] : [200, body];
    const routes: Record<string, Reply> = {
      'POST /v1/security/unlock': (c) => {
        if ((c.body as { passcode: string }).passcode !== '1379') {
          return [422, { code: 'PASSCODE_WRONG', message: 'x', details: { attemptsLeft: 3 } }];
        }
        locked = false;
        return [200, { unlocked: true }];
      },
      'GET /v1/preferences': guarded({ preferences: { ...PREFS, hideBalances: true } }),
    };
    for (const [path, body] of Object.entries(HOME)) routes[`GET ${path}`] = guarded(body);
    const { calls } = open('/', routes);

    expect(await screen.findByText('رمز ورود را وارد کنید')).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
    tapPin('1111');
    expect(await screen.findByText('رمز اشتباه است. ۳ بار دیگر می‌توانید امتحان کنید.')).toBeTruthy();
    tapPin('1379');
    await waitFor(() => expect(screen.queryByText('رمز ورود را وارد کنید')).toBeNull());
    const unlocks = calls.filter((c) => c.path === '/v1/security/unlock');
    expect(unlocks.map((c) => c.body)).toEqual([{ passcode: '1111' }, { passcode: '1379' }]);
    expect(unlocks[0]?.key).not.toBe(unlocks[1]?.key);
    // Settings "پنهان کردن موجودی‌ها": the home balances start hidden.
    expect(await screen.findByRole('button', { name: 'نمایش موجودی' })).toBeTruthy();
  });

  it('signs out after the last wrong passcode', async () => {
    let revoked = false;
    const { router } = open('/wallet', {
      '/v1/wallet': () =>
        revoked ? [401, { code: 'UNAUTHORIZED', message: 'x' }] : [403, { code: 'PASSCODE_REQUIRED', message: 'x' }],
      'POST /v1/security/unlock': () => {
        revoked = true;
        return [401, { code: 'UNAUTHORIZED', message: 'x' }];
      },
    });
    expect(await screen.findByText('رمز ورود را وارد کنید')).toBeTruthy();
    tapPin('0000');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(passcodeLock.isLocked()).toBe(false);
  });

  it('opens Security and Settings from the profile', async () => {
    const { router } = open('/account', { ...HOME, '/v1/security': SECURITY, '/v1/preferences': { preferences: PREFS } });
    fireEvent.click(await screen.findByRole('button', { name: /تنظیمات/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings'));
    fireEvent.click(await screen.findByRole('button', { name: /امنیت و ورود/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/security'));
  });
});
