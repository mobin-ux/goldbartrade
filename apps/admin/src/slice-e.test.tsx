import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { decimalToUnits, unitsToDecimal, unitsToInput } from './pages/settings.js';
import { createAppRouter } from './router.js';
import { SHELL, TWO_PERSON } from './test-shell.js';

type Call = { method: string; path: string; body: unknown; idempotencyKey: string | null };

function stubApi(routes: Record<string, unknown>, post: Record<string, { status: number; body: unknown }> = {}): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const method = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ method, path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null, idempotencyKey: headers['Idempotency-Key'] ?? null });
      if (method === 'POST' && path in post) {
        const r = post[path];
        return Response.json(r?.body, { status: r?.status ?? 200 });
      }
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: new Date().toISOString() });
      if (path in routes) return Response.json(routes[path]);
      if (path === '/v1/staff/dashboard/shell') return Response.json(SHELL);
      if (path === '/v1/staff/settings/two-person') return Response.json(TWO_PERSON);
      return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
    }),
  );
  return calls;
}

const ME = { staff: { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f00aa', username: 'elham', displayName: 'الهام', role: 'GENERAL_MANAGER', permissions: ['settings_staff'] } };

describe('settings number text', () => {
  it('converts exactly, refusing anything that would round', () => {
    expect(decimalToUnits('5', 3, 9)).toBe('5000');
    expect(decimalToUnits('۰٫۵۵', 4, 2)).toBe('5500');
    expect(decimalToUnits('۱٬۰۰۰', 6, 9)).toBe('1000000000');
    expect(decimalToUnits('0.0001', 3, 9)).toBeNull();
    expect(decimalToUnits('1.5', 0, 9)).toBeNull();
    expect(decimalToUnits('-1', 3, 9)).toBeNull();
    expect(decimalToUnits('', 3, 9)).toBeNull();
    expect(unitsToDecimal('5500', 4)).toBe('0.55');
    expect(unitsToDecimal('150000', 3)).toBe('150');
    expect(unitsToInput('1000000000', 6)).toBe('۱٬۰۰۰');
    expect(unitsToInput('5500', 4)).toBe('۰٫۵۵');
  });
});

describe('admin slice E', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('login: shows the lockout rule and a refused sign-in (AdminLogin)', async () => {
    const calls = stubApi(
      { '/v1/staff/auth/policy': { lockoutAttempts: 5, ipAllowlistEnforced: true } },
      { '/v1/staff/auth/login': { status: 401, body: { code: 'INVALID_CREDENTIALS', message: 'invalid' } } },
    );
    const { container } = render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/login'] }))} />);
    await waitFor(() => expect(container.textContent).toContain('پس از ۵ تلاش ناموفق'));
    fireEvent.change(container.querySelector('#lu')!, { target: { value: 'elham' } });
    fireEvent.change(container.querySelector('#lp')!, { target: { value: 'a-long-password' } });
    fireEvent.change(container.querySelector('#l2')!, { target: { value: '123456' } });
    fireEvent.submit(container.querySelector('form')!);
    expect(await screen.findByText('نام کاربری، رمز عبور یا کد تأیید درست نیست.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/v1/staff/auth/login')).toBe(true);
    expect((container.querySelector('#l2') as HTMLInputElement).value).toBe('');
  });

  it('audit: events with section, label and details, and the count (AdminAudit)', async () => {
    const event = {
      actorType: 'staff',
      actorId: ME.staff.id,
      actorName: 'الهام رستمی',
      entityType: null,
      entityId: null,
      before: null,
      after: null,
      ip: '10.0.0.5',
    };
    stubApi({
      '/v1/staff/auth/me': ME,
      '/v1/staff/audit': {
        total: 1248,
        staff: [{ id: ME.staff.id, name: 'الهام رستمی' }],
        events: [
          { ...event, seq: '2', createdAt: new Date().toISOString(), action: 'staff.login', section: 'login' },
          {
            ...event,
            seq: '1',
            createdAt: new Date().toISOString(),
            action: 'setting.changed',
            section: 'settings',
            entityType: 'setting',
            entityId: 'trading.desk_review_window_seconds',
            before: 120,
            after: 90,
          },
        ],
      },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/audit'] }))} />);
    expect(await screen.findByText('ورود موفق')).toBeTruthy();
    expect(screen.getByText('تغییر تنظیمات')).toBeTruthy();
    expect(screen.getByText(/trading\.desk_review_window_seconds: .*120.*90/)).toBeTruthy();
    expect(document.body.textContent).toContain('۲ از ۱٬۲۴۸ رویداد');
  });

  it('settings: board values, tiers, and a save that sends only the changed fields (AdminSettings)', async () => {
    const calls = stubApi(
      {
        '/v1/staff/auth/me': ME,
        '/v1/staff/settings/admin': {
          settings: {
            values: {
              reviewWindowSeconds: 120,
              autoApprovalCapMg: '5000',
              autoApprovalCapCoins: '1',
              priceTolerancePpm: '5500',
              expiryAction: 'auto_reject',
              singleApproverCapToman: '300000000',
              noTradeRule: 'manual_review',
              supervisoryEnabled: false,
              deliveryFees: { bars: { '1000': null, '2500': null, '5000': null, '10000': null, '20000': null }, coin: null },
              deliveryGallery: { name: 'گالری شرقی گلد، اصفهان', address: null, hours: null },
              deliveryLeadHours: 24,
              supportContent: { phone: null, hours: null, goldStorage: null, tradingHours: null, terms: null, privacy: null },
            },
            noTradeHoldHours: 24,
            feePpm: { GOLD_750: '5000', EMAMI_COIN: '5000' },
            minOrder: { GOLD_750: '100', EMAMI_COIN: '1' },
            tiers: { L1: { maxOrderMg: '10000', dailyBuyToman: '200000000', dailyWithdrawalToman: null } },
            receivingAccount: { ibanLast4: '7720', holderName: 'شرکت' },
            deliverySizesMg: ['1000', '2500', '5000', '10000', '20000'],
            pending: [{ approvalId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0f02', field: 'singleApproverCapToman', createdAt: '2026-12-10T08:00:00.000Z' }],
          },
        },
        '/v1/staff/treasury/policies': {
          policies: { minCompanyGoldMg: '100000', freeLiquidityToman: '1000000000', profitToGoldPpm: '500000', targetMg: '150000', bandMg: '20000', taxRatePpm: null, pending: [] },
        },
      },
      { '/v1/staff/settings/admin': { status: 202, body: { approvals: [{ id: 'x', type: 'UPDATE_SETTING_MONEY', field: 'priceTolerancePpm', state: 'PENDING' }], applied: ['reviewWindowSeconds'] } } },
    );
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/settings'] }))} />);
    const rw = (await screen.findByLabelText('مهلت تصمیم برای هر سفارش', { selector: 'input' })) as HTMLInputElement;
    expect(rw.value).toBe('۱۲۰');
    expect(screen.getByText('سطح ۱')).toBeTruthy();
    expect(screen.getByText('۰٫۱ گرم · ۱ سکه')).toBeTruthy();
    expect(screen.getByText('۲۰۰ میلیون')).toBeTruthy();
    expect(screen.getByText('۰٫۵٪')).toBeTruthy();
    // a money setting already waiting is locked
    expect((screen.getByLabelText('سقف تأیید یک‌نفره', { selector: 'input' }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('در انتظار تأیید دوم')).toBeTruthy();

    const save = screen.getByRole('button', { name: 'ذخیره برای تأیید دوم' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(rw, { target: { value: '90' } });
    fireEvent.change(screen.getByLabelText('حد مجاز جابه‌جایی قیمت', { selector: 'input' }), { target: { value: '0.6' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    expect(await screen.findByText('تغییرها برای تأیید دوم فرستاده شد')).toBeTruthy();
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]?.path).toBe('/v1/staff/settings/admin');
    expect(posts[0]?.body).toEqual({ reviewWindowSeconds: 90, priceTolerancePpm: '6000' });
    expect(posts[0]?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('settings: delivery fees per bar size and coin are sent for the second approval', async () => {
    const calls = stubApi(
      {
        '/v1/staff/auth/me': ME,
        '/v1/staff/settings/admin': {
          settings: {
            values: {
              reviewWindowSeconds: 120,
              autoApprovalCapMg: '5000',
              autoApprovalCapCoins: '1',
              priceTolerancePpm: '5500',
              expiryAction: 'auto_reject',
              singleApproverCapToman: '300000000',
              noTradeRule: 'manual_review',
              supervisoryEnabled: false,
              deliveryFees: { bars: { '1000': null, '2500': null }, coin: null },
              deliveryGallery: { name: 'گالری شرقی گلد، اصفهان', address: null, hours: null },
              deliveryLeadHours: 24,
              supportContent: { phone: null, hours: null, goldStorage: null, tradingHours: null, terms: null, privacy: null },
            },
            noTradeHoldHours: 24,
            feePpm: { GOLD_750: '5000', EMAMI_COIN: '5000' },
            minOrder: { GOLD_750: '100', EMAMI_COIN: '1' },
            tiers: {},
            receivingAccount: null,
            deliverySizesMg: ['1000', '2500'],
            pending: [],
          },
        },
        '/v1/staff/treasury/policies': {
          policies: { minCompanyGoldMg: '100000', freeLiquidityToman: '1000000000', profitToGoldPpm: '500000', targetMg: '150000', bandMg: '20000', taxRatePpm: null, pending: [] },
        },
      },
      { '/v1/staff/settings/admin': { status: 202, body: { approvals: [{ id: 'x', type: 'UPDATE_SETTING_MONEY', field: 'deliveryFees', state: 'PENDING' }], applied: [] } } },
    );
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/settings'] }))} />);
    const bar1 = await screen.findByLabelText('کارمزد شمش ۱ گرم', { selector: 'input' });
    expect(screen.getByText('هنوز تعیین نشده است')).toBeTruthy();
    fireEvent.change(bar1, { target: { value: '۴۵۰٬۰۰۰' } });
    fireEvent.change(screen.getByLabelText('کارمزد شمش ۲٫۵ گرم', { selector: 'input' }), { target: { value: '650000' } });
    fireEvent.change(screen.getByLabelText('کارمزد هر سکه', { selector: 'input' }), { target: { value: '300000' } });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره برای تأیید دوم' }));
    expect(await screen.findByText('تغییرها برای تأیید دوم فرستاده شد')).toBeTruthy();
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts[0]?.body).toEqual({ deliveryFees: { bars: { '1000': '450000', '2500': '650000' }, coin: '300000' } });
  });

  it('settings: the support page facts save at once, and a bad phone blocks the save', async () => {
    const calls = stubApi(
      {
        '/v1/staff/auth/me': ME,
        '/v1/staff/settings/admin': {
          settings: {
            values: {
              reviewWindowSeconds: 120,
              autoApprovalCapMg: '5000',
              autoApprovalCapCoins: '1',
              priceTolerancePpm: '5500',
              expiryAction: 'auto_reject',
              singleApproverCapToman: '300000000',
              noTradeRule: 'manual_review',
              supervisoryEnabled: false,
              deliveryFees: { bars: { '1000': null }, coin: null },
              deliveryGallery: { name: 'گالری شرقی گلد، اصفهان', address: null, hours: null },
              deliveryLeadHours: 24,
              supportContent: { phone: null, hours: null, goldStorage: null, tradingHours: null, terms: null, privacy: null },
            },
            noTradeHoldHours: 24,
            feePpm: { GOLD_750: '5000', EMAMI_COIN: '5000' },
            minOrder: { GOLD_750: '100', EMAMI_COIN: '1' },
            tiers: {},
            receivingAccount: null,
            deliverySizesMg: ['1000'],
            pending: [],
          },
        },
        '/v1/staff/treasury/policies': {
          policies: { minCompanyGoldMg: '100000', freeLiquidityToman: '1000000000', profitToGoldPpm: '500000', targetMg: '150000', bandMg: '20000', taxRatePpm: null, pending: [] },
        },
      },
      { '/v1/staff/settings/admin': { status: 200, body: { approvals: [], applied: ['supportContent'] } } },
    );
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/settings'] }))} />);
    const phone = await screen.findByLabelText('شماره تماس پشتیبانی', { selector: 'input' });
    const save = screen.getByRole('button', { name: 'ذخیره برای تأیید دوم' }) as HTMLButtonElement;
    fireEvent.change(phone, { target: { value: 'تلفن' } });
    expect(await screen.findByText('یکی از مقدارها درست نیست؛ فقط عدد، بدون گرد کردن.')).toBeTruthy();
    expect(save.disabled).toBe(true);
    fireEvent.change(phone, { target: { value: '۰۲۱ ۱۲۳۴-۵۶۷۸' } });
    fireEvent.change(screen.getByLabelText('ساعات رسمی معامله', { selector: 'input' }), { target: { value: ' شنبه تا چهارشنبه ۱۰ تا ۱۸ ' } });
    fireEvent.change(screen.getByLabelText('قوانین و مقررات', { selector: 'textarea' }), { target: { value: 'متن قوانین' } });
    fireEvent.click(save);
    expect(await screen.findByText('تغییرها ذخیره شد')).toBeTruthy();
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts[0]?.body).toEqual({
      supportContent: { phone: '02112345678', hours: null, goldStorage: null, tradingHours: 'شنبه تا چهارشنبه ۱۰ تا ۱۸', terms: 'متن قوانین', privacy: null },
    });
  });

  it('settings: a value that would need rounding blocks the save', async () => {
    stubApi({
      '/v1/staff/auth/me': ME,
      '/v1/staff/settings/admin': {
        settings: {
          values: {
            reviewWindowSeconds: 120,
            autoApprovalCapMg: '5000',
            autoApprovalCapCoins: '1',
            priceTolerancePpm: '5500',
            expiryAction: 'auto_reject',
            singleApproverCapToman: '300000000',
            noTradeRule: 'manual_review',
            supervisoryEnabled: false,
            deliveryFees: { bars: { '1000': null, '2500': null, '5000': null, '10000': null, '20000': null }, coin: null },
            deliveryGallery: { name: 'گالری شرقی گلد، اصفهان', address: null, hours: null },
            deliveryLeadHours: 24,
            supportContent: { phone: null, hours: null, goldStorage: null, tradingHours: null, terms: null, privacy: null },
          },
          noTradeHoldHours: 24,
          feePpm: { GOLD_750: '5000', EMAMI_COIN: '6000' },
          minOrder: { GOLD_750: '100', EMAMI_COIN: '1' },
          tiers: {},
          receivingAccount: null,
          deliverySizesMg: ['1000', '2500', '5000', '10000', '20000'],
          pending: [],
        },
      },
      '/v1/staff/treasury/policies': {
        policies: { minCompanyGoldMg: '100000', freeLiquidityToman: '1000000000', profitToGoldPpm: '500000', targetMg: '150000', bandMg: '20000', taxRatePpm: null, pending: [] },
      },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/settings'] }))} />);
    const liq = await screen.findByLabelText('حداقل نقدینگی آزاد', { selector: 'input' });
    expect(screen.getByText('طلا ۰٫۵٪ · سکه ۰٫۶٪')).toBeTruthy();
    fireEvent.change(liq, { target: { value: '1000.1234567' } });
    expect(await screen.findByText('یکی از مقدارها درست نیست؛ فقط عدد، بدون گرد کردن.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'ذخیره برای تأیید دوم' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
