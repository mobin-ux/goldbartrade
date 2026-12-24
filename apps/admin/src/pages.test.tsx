import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { createAppRouter } from './router.js';
import { ME, SHELL, TWO_PERSON } from './test-shell.js';

function stubApi(routes: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = new URL(url).pathname;
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: new Date().toISOString() });
      if (path in routes) return Response.json(routes[path]);
      if (path === '/v1/staff/dashboard/shell') return Response.json(SHELL);
      if (path === '/v1/staff/auth/me') return Response.json(ME);
      if (path === '/v1/staff/settings/two-person') return Response.json(TWO_PERSON);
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

  it('deposits: KPIs, the receipt queue, checks and approve with confirmation (AdminDeposits)', async () => {
    const row = (n: number, over: Record<string, unknown>) => ({
      id: `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5${n}`,
      amountIrr: '1500000000',
      amountToman: '150000000',
      state: 'AWAITING_STATEMENT',
      trackingNumber: `1146558${n}`,
      bankCode: '012',
      paidAt: '2026-11-21T08:30:00.000Z',
      sourceCardMasked: '6104-33**-****-4218',
      cardCheck: 'PASS',
      statementCheck: 'MATCHED',
      rejectReason: null,
      refundToMasked: null,
      createdAt: '2026-11-21T08:31:00.000Z',
      decidedAt: null,
      ref: `D-4A5B${n}0`,
      customerId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0001',
      customerName: 'سارا محمدی',
      customerLevel: 'L2',
      customerMobileMasked: '+98912***4510',
      firstApprovedBy: null,
      firstApprovedByName: null,
      approvedBy: null,
      approvedByName: null,
      rejectNote: null,
      receivingAccount: { bankNameFa: 'بانک ملت', ibanMasked: 'IR06-****-****-7720' },
      hasReceipt: true,
      statementRow: { occurredAt: '2026-11-21T08:30:00.000Z', amountIrr: '1500000000', trackingNumber: `1146558${n}`, payerMasked: null, source: 'FILE', confirmedByFile: false },
      bankLineBy: null,
      bankLineByName: null,
      possibleDuplicate: false,
      ...over,
    });
    const first = row(1, {});
    stubApi({
      '/v1/staff/deposits': {
        deposits: [first, row(2, { customerName: 'رضا حسینی', statementCheck: 'PENDING', statementRow: null, amountIrr: '800000000', amountToman: '80000000' })],
        counts: { pending: 2, approved: 10, rejected: 1 },
        kpis: { pendingCount: 2, pendingIrr: '2300000000', approvedTodayCount: 34, approvedTodayIrr: '49100000000', rejectedTodayCount: 1, topRejectReasonToday: 'CARD_OWNER_MISMATCH', avgReviewSeconds: 360 },
        singleApproverCapToman: '300000000',
        receivingAccounts: [{ id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0060', bankNameFa: 'بانک ملت', ibanMasked: 'IR06-****-****-7720' }],
      },
      [`/v1/staff/deposits/${first.id}/approve`]: { deposit: { ...first, state: 'APPROVED' }, journalId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f9999' },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/deposits'] }))} />);
    expect(await screen.findByText('۴٬۹۱۰٬۰۰۰٬۰۰۰ تومان')).toBeTruthy();
    expect(screen.getByText('رسیدهای در انتظار')).toBeTruthy();
    expect(screen.getByText('بیشتر: صاحب کارت خود مشتری نیست')).toBeTruthy();
    expect(screen.getByText('۲ مورد · ۲۳۰٬۰۰۰٬۰۰۰ تومان')).toBeTruthy();
    expect(screen.getByText('منتظر صورت‌حساب')).toBeTruthy();
    const review = screen.getByRole('region', { name: 'بررسی رسید' });
    expect(within(review).getByText('نام صاحب کارت با مشتری یکی است')).toBeTruthy();
    expect(within(review).getByText('در صورت‌حساب بانک پیدا شد')).toBeTruthy();
    expect(within(review).getByText('تا ۳۰۰ میلیون؛ یک تأیید کافی است')).toBeTruthy();
    expect(within(review).getByText('•••• ۷۷۲۰')).toBeTruthy();

    // the second receipt is not in the statement yet: approval stays off
    fireEvent.click(screen.getByRole('button', { name: /رضا حسینی/ }));
    expect(within(screen.getByRole('region', { name: 'بررسی رسید' })).getByText('هنوز در صورت‌حساب بانک دیده نشده')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'تأیید و افزودن به کیف پول' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getAllByRole('button', { name: /سارا محمدی/ })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'تأیید و افزودن به کیف پول' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/۱۵۰٬۰۰۰٬۰۰۰ تومان به کیف پول سارا محمدی اضافه می‌شود/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'تأیید و افزودن به کیف پول' }));
    await waitFor(() => {
      const calls = (fetch as unknown as { mock: { calls: Array<[string, RequestInit | undefined]> } }).mock.calls;
      const post = calls.find(([u, init]) => u.endsWith(`/v1/staff/deposits/${first.id}/approve`) && init?.method === 'POST');
      expect(post).toBeTruthy();
      expect(new Headers(post![1]!.headers).get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    });
    expect(await screen.findByText('به کیف پول اضافه شد')).toBeTruthy();
  });
  it('withdrawals: KPIs, payable selection, pay with tracking codes, account and rules (AdminWithdrawals)', async () => {
    const row = (n: number, over: Record<string, unknown>) => ({
      id: `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f5b0${n}`,
      amountIrr: '1200000000',
      amountToman: '120000000',
      state: 'READY',
      ibanMasked: 'IR06-****-****-4521',
      ibanBankCode: '012',
      holdReason: null,
      paidTrackingNumber: null,
      payoutBatchId: null,
      createdAt: '2026-11-21T08:31:00.000Z',
      decidedAt: null,
      ref: `W-5B0${n}`,
      customerId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f0001',
      customerName: 'حسین احمدی',
      customerMobileMasked: '+98912***4510',
      holderName: 'حسین احمدی',
      holdUntil: null,
      firstApprovedBy: null,
      firstApprovedByName: null,
      paidByName: null,
      returnReason: null,
      needsSecondApproval: false,
      ...over,
    });
    const first = row(1, {});
    stubApi({
      '/v1/staff/withdrawals': {
        withdrawals: [
          first,
          row(2, { customerName: 'علی رضایی', amountIrr: '4800000000', amountToman: '480000000', needsSecondApproval: true }),
          row(3, { customerName: 'امیر صادقی', state: 'ON_HOLD', holdReason: 'NO_TRADE_MANUAL_REVIEW', amountIrr: '400000000', amountToman: '40000000' }),
        ],
        counts: { pending: 3, paid: 12, returned: 1 },
        kpis: { pendingCount: 3, pendingIrr: '6400000000', onHoldCount: 1, reservedIrr: '6400000000', paidTodayCount: 18, paidTodayIrr: '29400000000' },
        payoutAccount: { bankNameFa: 'بانک ملت', ibanMasked: 'IR06-****-****-7720', balanceIrr: '31000000000' },
        rules: { singleApproverCapToman: '300000000', noTradeRule: 'manual_review', noTradeHoldHours: 24 },
      },
      [`/v1/staff/withdrawals/${first.id}/pay`]: { withdrawal: { ...first, state: 'PAID', paidTrackingNumber: 'PAY-0001' } },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/withdrawals'] }))} />);
    expect(await screen.findByText('بیشتر از ۳۰۰ میلیون تومان: تأیید نفر دوم')).toBeTruthy();
    expect(screen.getByText('وجه واریزی که هنوز معامله نشده: نگهداشت تا تصمیم مدیر')).toBeTruthy();
    expect(screen.getByText('۱۸ مورد · ۲٬۹۴۰٬۰۰۰٬۰۰۰ تومان')).toBeTruthy();
    expect(within(screen.getByRole('table', { name: 'درخواست‌های برداشت' })).getByText('تأیید دوم')).toBeTruthy();
    expect(screen.getByText('واریز هنوز معامله نشده')).toBeTruthy();
    // only rows that can be paid now get a checkbox: not the held one, not the one waiting for a second approver
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByText('هیچ ردیفی انتخاب نشده')).toBeTruthy();
    const payBtn = screen.getByRole('button', { name: 'ثبت پرداخت با کد پیگیری' }) as HTMLButtonElement;
    expect(payBtn.disabled).toBe(true);

    fireEvent.click(screen.getByRole('checkbox', { name: 'انتخاب W-5B01' }));
    expect(screen.getByText('۱ مورد انتخاب‌شده · ۱۲۰٬۰۰۰٬۰۰۰ تومان')).toBeTruthy();
    fireEvent.click(payBtn);
    const dialog = await screen.findByRole('alertdialog');
    const submit = within(dialog).getByRole('button', { name: 'ثبت پرداخت با کد پیگیری' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'PAY-0001' } });
    fireEvent.click(submit);
    await waitFor(() => {
      const calls = (fetch as unknown as { mock: { calls: Array<[string, RequestInit | undefined]> } }).mock.calls;
      const post = calls.find(([u, init]) => u.endsWith(`/v1/staff/withdrawals/${first.id}/pay`) && init?.method === 'POST');
      expect(post).toBeTruthy();
      expect(JSON.parse(String(post![1]!.body))).toEqual({ trackingNumber: 'PAY-0001' });
      expect(new Headers(post![1]!.headers).get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    });
    expect(await screen.findByText('پرداخت ثبت شد')).toBeTruthy();
  });

  it('withdrawals: a role without access is told so, with nothing to press', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const path = new URL(url).pathname;
        if (path === '/v1/staff/dashboard/shell') return Response.json(SHELL);
        return Response.json({ code: 'FORBIDDEN', message: 'x' }, { status: 403 });
      }),
    );
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/withdrawals'] }))} />);
    expect(await screen.findByText('نقش شما به این بخش دسترسی ندارد.')).toBeTruthy();
    expect(screen.queryByText('خطا در دریافت اطلاعات. دوباره تلاش کنید.')).toBeNull();
    expect(within(screen.getByRole('main')).queryAllByRole('radio')).toEqual([]);
  });

  it('customers: figures, chips with counts, level / sort filters, status cells and the pager (AdminCustomers)', async () => {
    const row = (n: number, over: Record<string, unknown>) => ({
      id: `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f6c0${n}`,
      name: 'سارا محمدی',
      mobileMasked: '+98912***4510',
      level: 'L2',
      status: 'ACTIVE',
      watched: false,
      walletIrr: '2864058000',
      goldMg: '6200',
      coins: '1',
      lastActivityAt: new Date().toISOString(),
      createdAt: '2025-06-01T08:00:00.000Z',
      ...over,
    });
    const page = {
      customers: [
        row(1, {}),
        row(2, { name: 'رضا حسینی', level: 'L3', watched: true }),
        row(3, { name: 'نرگس جعفری', level: 'L1', walletIrr: '0', goldMg: '0', coins: '0' }),
        row(4, { name: 'محمد کاظمی', status: 'BLOCKED' }),
      ],
      total: 4812,
      offset: 0,
      limit: 10,
      counts: { all: 4812, verified: 3960, pending: 846, blocked: 6 },
      kpis: { total: 4812, verified: 3960, activeThisMonth: 1204, signupsToday: 37, signupsTodayL1: 29, blocked: 6, watched: 11 },
    };
    stubApi({ '/v1/staff/customers': page });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/customers'] }))} />);
    expect(await screen.findByText('۳٬۹۶۰ با احراز کامل')).toBeTruthy();
    expect(screen.getByText('۲۹ نفر احراز سطح ۱ را تمام کردند')).toBeTruthy();
    expect(screen.getByText('۶ / ۱۱')).toBeTruthy();
    const table = screen.getByRole('table', { name: 'فهرست مشتریان' });
    expect(within(table).getAllByText('۲۸۶٬۴۰۵٬۸۰۰')).toHaveLength(3);
    expect(within(table).getAllByText('۶٫۲۰۰').length).toBeGreaterThan(0);
    expect(within(table).getAllByText('۰۹۱۲ ••• ۴۵۱۰').length).toBe(4);
    expect(within(table).getByText('فعال · زیر نظر')).toBeTruthy();
    expect(within(table).getByText('در انتظار احراز')).toBeTruthy();
    expect(within(table).getByText('مسدود')).toBeTruthy();
    expect((within(table).getByRole('link', { name: 'سارا محمدی' }) as HTMLAnchorElement).getAttribute('href')).toBe(`/customers/${page.customers[0]!.id}`);
    expect(screen.getByText('۴ از ۴٬۸۱۲ مشتری')).toBeTruthy();
    expect(screen.getByText('۱ از ۴۸۲')).toBeTruthy();

    const urls = () => (fetch as unknown as { mock: { calls: Array<[string]> } }).mock.calls.map(([u]) => new URL(u)).filter((u) => u.pathname === '/v1/staff/customers');
    fireEvent.click(screen.getByRole('radio', { name: /در انتظار احراز/ }));
    fireEvent.change(screen.getByRole('combobox', { name: 'سطح' }), { target: { value: 'L1' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'مرتب‌سازی' }), { target: { value: 'gold' } });
    await waitFor(() => {
      const last = urls().at(-1)!;
      expect(last.searchParams.get('group')).toBe('pending');
      expect(last.searchParams.get('level')).toBe('L1');
      expect(last.searchParams.get('sort')).toBe('gold');
      expect(last.searchParams.get('offset')).toBe('0');
    });
    fireEvent.click(await screen.findByRole('button', { name: 'صفحه بعد' }));
    await waitFor(() => expect(urls().at(-1)!.searchParams.get('offset')).toBe('10'));
  });

  it('customer: figures, limits, KYC, activity, a note, sign-out everywhere and block (AdminCustomer)', async () => {
    const cid = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f7d01';
    const now = new Date().toISOString();
    stubApi({
      [`/v1/staff/customers/${cid}`]: {
        profile: { customerId: cid, mobileMasked: '+98912***4510', level: 'L2', firstName: 'سارا', lastName: 'محمدی', nationalIdMasked: '127*****49', status: 'ACTIVE' },
        wallet: { irr: { available: '2864058000', reservedWithdrawal: '0', reservedOrder: '0', pendingDeposits: '1500000000' }, goldMg: { available: '1200', reserved: '5000' }, coins: { available: '1', reserved: '0' } },
        deposits: [],
        withdrawals: [],
        instruments: [{ id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f7d11', kind: 'IBAN', masked: 'IR06-****-****-4521', bankCode: '012', holderName: 'سارا محمدی', status: 'VERIFIED' }],
        kyc: { level: 'L2', tiers: { L2: { maxOrderMg: '50000', dailyBuyToman: '2000000000', dailyWithdrawalToman: '500000000' } }, requests: [] },
        memberSince: '2025-10-05T08:00:00.000Z',
        watched: false,
        transactions: [],
        limitsUsedToday: { buyIrr: '3120650630', sellIrr: '0', withdrawalIrr: '0' },
        security: { lastLoginAt: now, lastLoginDevice: 'android', activeSessions: 2, passcodeEnabled: true },
        activity: [
          { kind: 'order', at: now, id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f7d21', humanCode: 'SG-0190A1B2C3D4', side: 'BUY', instrument: 'GOLD_750', quantity: '12500', state: 'AWAITING_DESK', autoApproved: false },
          { kind: 'login', at: now, id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f7d22', device: 'android' },
        ],
        notes: [],
        orderCount: 0,
      },
      '/v1/staff/orders': { orders: [], total: 0, offset: 0, limit: 5, counts: { all: 0, DESK: 0, COMPLETED: 0, NOT_DONE: 0, MANUAL_REVIEW: 0 }, kpis: {} },
      [`/v1/staff/customers/${cid}/notes`]: { note: { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f7d31', createdAt: now } },
      [`/v1/staff/customers/${cid}/sessions/revoke`]: { revoked: true },
      [`/v1/staff/customers/${cid}/status`]: { status: 'BLOCKED' },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: [`/customers/${cid}`] }))} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'سارا محمدی' })).toBeTruthy();
    expect(screen.getByText('۱۲۷•••••۴۹')).toBeTruthy();
    // cash + 6.2 g and one coin at the published buy prices (as the customer home)
    expect(await screen.findByText('۶۹۵٬۰۲۰٬۰۰۰')).toBeTruthy();
    expect(screen.getByText('رزرو ۵٫۰۰۰ · آزاد ۱٫۲۰۰')).toBeTruthy();
    expect(screen.getByText('۳۱۲٬۰۶۵٬۰۶۳ از ۲٬۰۰۰ میلیون')).toBeTruthy();
    expect(screen.getByText('۰ از ۵۰۰ میلیون')).toBeTruthy();
    expect(screen.getByRole('meter', { name: 'خرید روزانه' }).getAttribute('aria-valuenow')).toBe('15');
    expect(screen.getByText('۱ حساب بانکی به نام مشتری تأیید شده')).toBeTruthy();
    expect(screen.getByText('سفارش خرید ۱۲٫۵۰۰ گرم ثبت شد و به میز رفت')).toBeTruthy();
    expect(screen.getByText('از اندروید وارد شد')).toBeTruthy();
    expect(await screen.findByText('این مشتری هنوز سفارشی ثبت نکرده')).toBeTruthy();

    const posts = () =>
      (fetch as unknown as { mock: { calls: Array<[string, RequestInit | undefined]> } }).mock.calls.filter(([, init]) => init?.method === 'POST').map(([u, init]) => ({ path: new URL(u).pathname, init: init! }));

    fireEvent.click(screen.getByRole('radio', { name: 'یادداشت‌ها' }));
    fireEvent.change(screen.getByLabelText('یادداشت داخلی'), { target: { value: '  تماس گرفت  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'افزودن یادداشت' }));
    await waitFor(() => {
      const note = posts().find((p) => p.path.endsWith('/notes'));
      expect(note).toBeTruthy();
      expect(JSON.parse(String(note!.init.body))).toEqual({ text: 'تماس گرفت' });
      expect(new Headers(note!.init.headers).get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    });

    fireEvent.click(screen.getByRole('button', { name: 'خروج از همه دستگاه‌ها' }));
    const revoke = await screen.findByRole('alertdialog');
    fireEvent.click(within(revoke).getByRole('button', { name: 'خروج از همه دستگاه‌ها' }));
    await waitFor(() => expect(posts().some((p) => p.path.endsWith('/sessions/revoke'))).toBe(true));
    expect(await screen.findByText('نشست‌های مشتری بسته شد')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'مسدودسازی' }));
    const block = await screen.findByRole('alertdialog');
    const confirm = within(block).getByRole('button', { name: 'مسدودسازی' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(block).getByLabelText('دلیل مسدودسازی'), { target: { value: 'تقلب' } });
    fireEvent.click(confirm);
    await waitFor(() => {
      const status = posts().find((p) => p.path.endsWith('/status'));
      expect(JSON.parse(String(status!.init.body))).toEqual({ status: 'BLOCKED', reason: 'تقلب' });
    });
  });

  it('kyc: figures, queue chips, tier caps, checks, the audited birth date and the three decisions (AdminKyc)', async () => {
    const now = new Date().toISOString();
    const rid = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f8a0${n}`;
    const row = (n: number, over: Record<string, unknown>) => ({
      id: rid(n),
      customerId: `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f8b0${n}`,
      level: 'L2',
      customerLevel: 'L1',
      state: 'UNDER_REVIEW',
      checkResult: 'match',
      reason: null,
      name: 'نرگس جعفری',
      mobileMasked: '+98938***5512',
      nationalIdMasked: '002*****18',
      createdAt: now,
      checks: { mobile: 'match', registry: 'match', bank: 'match', inquiredAt: now, bankCheckedAt: now },
      bank: { kind: 'IBAN', masked: 'IR12-****-****-3319', holderName: 'نرگس جعفری' },
      documents: [],
      ...over,
    });
    stubApi({
      '/v1/staff/kyc': {
        requests: [
          row(1, {}),
          row(2, { name: 'کامران یوسفی', level: 'L1', customerLevel: 'L0', checkResult: 'mismatch', bank: null, checks: { mobile: 'mismatch', registry: 'match', bank: 'none', inquiredAt: now, bankCheckedAt: null } }),
          row(3, { name: 'پویا نادری', level: 'L3', customerLevel: 'L2', documents: [{ kind: 'NATIONAL_ID_CARD', contentType: 'image/jpeg', sizeBytes: 1000 }, { kind: 'SELFIE_VIDEO', contentType: 'video/mp4', sizeBytes: 2000 }] }),
        ],
        kpis: { pending: 3, oldestPendingAt: new Date(Date.now() - 8.5 * 3_600_000).toISOString(), approvedTodayAuto: 19, approvedTodayManual: 3, rejectedToday: 3, topRejectReasonToday: 'نام حساب مغایر', avgReviewSeconds: 1080 },
        tiers: {
          L1: { maxOrderMg: '10000', dailyBuyToman: '200000000', dailyWithdrawalToman: null },
          L2: { maxOrderMg: '50000', dailyBuyToman: '2000000000', dailyWithdrawalToman: '500000000' },
          L3: { maxOrderMg: '200000', dailyBuyToman: '10000000000', dailyWithdrawalToman: '2000000000' },
        },
      },
      [`/v1/staff/kyc/${rid(1)}`]: { id: rid(1), birthDate: '1374/04/12' },
      [`/v1/staff/kyc/${rid(2)}`]: { id: rid(2), birthDate: '1370/01/01' },
      [`/v1/staff/kyc/${rid(1)}/approve`]: { request: { id: rid(1), state: 'APPROVED' } },
      [`/v1/staff/kyc/${rid(2)}/request-correction`]: { request: { id: rid(2), state: 'CORRECTION_REQUESTED' } },
      [`/v1/staff/kyc/${rid(2)}/reject`]: { request: { id: rid(2), state: 'REJECTED' } },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/kyc'] }))} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'احراز هویت' })).toBeTruthy();
    expect(await screen.findByText('قدیمی‌ترین ۸ ساعت پیش')).toBeTruthy();
    expect(screen.getByText('۱۹ خودکار · ۳ دستی')).toBeTruthy();
    expect(screen.getByText('بیشتر: نام حساب مغایر')).toBeTruthy();
    expect(screen.getByText('۱۸')).toBeTruthy();
    expect(screen.getByText('۳ درخواست · قدیمی‌ترین ۸ ساعت')).toBeTruthy();
    // the chip says what sent each request to a person
    expect(screen.getByText('حساب بانکی ثبت شد')).toBeTruthy();
    expect(screen.getByText('موبایل مغایر')).toBeTruthy();
    expect(screen.getByText('کارت ملی و ویدیو سلفی')).toBeTruthy();
    // tier caps from the setting; level 1 may not withdraw
    const tiers = within(screen.getByRole('table'));
    expect(tiers.getByText('۲۰۰ میلیون')).toBeTruthy();
    expect(tiers.getByText('۱۰٬۰۰۰ میلیون')).toBeTruthy();
    expect(tiers.getAllByText('—')).toHaveLength(1);

    // first request is open: masked identifiers, the birth date read on its own, three checks
    expect(screen.getByRole('heading', { level: 2, name: 'نرگس جعفری · درخواست سطح ۲' })).toBeTruthy();
    expect(screen.getByText('۰۰۲•••••۱۸')).toBeTruthy();
    expect(screen.getByText('۰۹۳۸ ••• ۵۵۱۲')).toBeTruthy();
    expect(screen.getByText('IR•• •••• ۳۳۱۹')).toBeTruthy();
    expect(await screen.findByText('۱۲ تیر ۱۳۷۴')).toBeTruthy();
    expect(screen.getByText('حساب بانکی به نام خود مشتری است')).toBeTruthy();

    const posts = () =>
      (fetch as unknown as { mock: { calls: Array<[string, RequestInit | undefined]> } }).mock.calls.filter(([, init]) => init?.method === 'POST').map(([u, init]) => ({ path: new URL(u).pathname, init: init! }));

    fireEvent.click(screen.getByRole('button', { name: 'تأیید سطح ۲' }));
    const approve = await screen.findByRole('alertdialog');
    fireEvent.click(within(approve).getByRole('button', { name: 'تأیید سطح ۲' }));
    await waitFor(() => expect(posts().some((p) => p.path === `/v1/staff/kyc/${rid(1)}/approve`)).toBe(true));
    expect(await screen.findByText('احراز تأیید شد')).toBeTruthy();

    // the mismatch: which inquiry failed, and a reason is required to send it back
    fireEvent.click(screen.getByRole('button', { name: /کامران یوسفی/ }));
    expect(await screen.findByText('موبایل به نام این کد ملی نیست')).toBeTruthy();
    expect(screen.getByText('هنوز حساب بانکی ثبت نشده')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'درخواست اصلاح' }));
    const fix = await screen.findByRole('alertdialog');
    const send = within(fix).getByRole('button', { name: 'درخواست اصلاح' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(within(fix).getByLabelText('دلیل'), { target: { value: '  کارت ملی ناخوانا  ' } });
    fireEvent.click(send);
    await waitFor(() => {
      const sent = posts().find((p) => p.path === `/v1/staff/kyc/${rid(2)}/request-correction`);
      expect(JSON.parse(String(sent!.init.body))).toEqual({ reason: 'کارت ملی ناخوانا' });
      expect(new Headers(sent!.init.headers).get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    });

    expect(await screen.findByText('درخواست اصلاح فرستاده شد')).toBeTruthy();

    // level 3: both documents can be opened
    fireEvent.click(screen.getByRole('button', { name: /پویا نادری/ }));
    expect(await screen.findByRole('button', { name: 'نمایش تصویر کارت ملی' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'نمایش ویدیوی سلفی' })).toBeTruthy();
  });

  it('pricing: per-instrument spreads with server preview, manual price, chart, sources, history and rules (AdminPricing)', async () => {
    const capacity = (instrument: string, unit: string, n: string) => ({ instrument, unit, vault: n, customerLiabilities: '0', openBuyOrders: '0', capacity: n });
    const spreads = { buySpreadPpm: '5000', sellSpreadPpm: '5000', feePpm: '5000' };
    const posted: Array<{ path: string; body: unknown }> = [];
    const routes: Record<string, unknown> = {
      '/v1/staff/pricing': {
        pricing: {
          instruments: [
            {
              instrument: 'GOLD_750',
              priceStepToman: '1000',
              settings: spreads,
              latest: {
                id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
                instrument: 'GOLD_750',
                midToman: '24717000',
                ...spreads,
                customerBuyToman: '24841000',
                customerSellToman: '24593000',
                source: 'PRIMARY',
                publishedAt: '2026-11-23T08:00:00.000Z',
                expiresAt: null,
                stale: true,
              },
              latestTick: { midToman: '24717000', source: 'PRIMARY', observedAt: '2026-11-23T08:04:57.000Z' },
              manual: null,
              capacity: capacity('GOLD_750', 'XAU750_MG', '1000000'),
            },
            { instrument: 'EMAMI_COIN', priceStepToman: '100000', settings: { ...spreads, feePpm: '6000' }, latest: null, latestTick: null, manual: null, capacity: capacity('EMAMI_COIN', 'EMAMI_PC', '100') },
          ],
          settings: { ...spreads, stalenessSeconds: 60, spikePpmPerMinute: 20000, quoteValiditySeconds: 30, manualMaxMovePpm: 50000, maxSpreadFeePpm: 50000 },
          now: '2026-11-23T08:05:00.000Z',
        },
      },
      '/v1/staff/pricing/intraday': {
        intraday: {
          instrument: 'GOLD_750',
          points: [
            { at: '2026-11-23T05:30:05.000Z', midToman: '24652000' },
            { at: '2026-11-23T06:30:02.000Z', midToman: '24668000' },
            { at: '2026-11-23T08:04:57.000Z', midToman: '24717000' },
          ],
        },
      },
      '/v1/staff/pricing/preview': { preview: { customerBuyToman: '24853000', customerSellToman: '24593000' } },
      '/v1/staff/pricing/changes': {
        changes: [
          {
            id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f5001',
            at: '2026-11-23T07:25:00.000Z',
            kind: 'SPREAD_FEE',
            instrument: 'EMAMI_COIN',
            fields: [{ field: 'feePpm', from: '6000', to: '5000' }],
            manual: null,
            makerName: 'کاوه مرادی',
            checkerName: null,
            state: 'PENDING',
          },
          {
            id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f5002',
            at: '2026-11-22T18:10:00.000Z',
            kind: 'MANUAL_PRICE',
            instrument: 'EMAMI_COIN',
            fields: [],
            manual: { midToman: '253000000', effectiveUntil: '2026-11-22T18:25:00.000Z', minutes: 15 },
            makerName: 'الهام رستمی',
            checkerName: 'کاوه مرادی',
            state: 'EXPIRED',
          },
        ],
      },
      '/v1/staff/market': { market: { status: { open: true, closedReason: null }, kills: [], schedule: [], holidays: [] } },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const path = new URL(url).pathname;
        if (init?.method === 'POST') {
          posted.push({ path, body: JSON.parse(String(init.body)) });
          return Response.json({ approval: { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f6001' } }, { status: 201 });
        }
        if (path === '/v1/staff/dashboard/shell') return Response.json(SHELL);
        if (path in routes) return Response.json(routes[path]);
        return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
      }),
    );
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/pricing'] }))} />);
    const gold = await screen.findByTestId('price-GOLD_750');
    expect(gold.textContent).toContain('۲۴٬۷۱۷٬۰۰۰');
    expect(gold.textContent).toContain('۲۴٬۸۴۱٬۰۰۰');
    expect(gold.textContent).toContain('۲۴٬۵۹۳٬۰۰۰');
    expect(gold.textContent).toContain('قدیمی · ۳ ثانیه پیش');
    expect(gold.textContent).toContain('فاصله دو قیمت ۲۴۸٬۰۰۰ تومان · گرد به نزدیک‌ترین ۱٬۰۰۰ تومان');
    expect((screen.getByLabelText('کارمزد', { selector: '#EMAMI_COIN-feePpm' }) as HTMLInputElement).value).toBe('0.60');
    expect(screen.getByText('توقف قیمت‌دهی')).toBeTruthy();
    // history reads like the board's rows
    expect(await screen.findByText('کارمزد سکه ۰٫۶۰٪ ← ۰٫۵۰٪')).toBeTruthy();
    expect(screen.getByText('قیمت دستی سکه برای ۱۵ دقیقه')).toBeTruthy();
    expect(screen.getByText('در انتظار تأیید دوم')).toBeTruthy();
    expect(screen.getByText('منقضی شد')).toBeTruthy();
    expect(screen.getByText('وصل نشده')).toBeTruthy();
    expect(await screen.findByText('۹:۰۰')).toBeTruthy();

    // a gold-only buy spread change: previewed by the server, sent as a scoped request
    const submit = gold.querySelector<HTMLButtonElement>('.adm-btn--primary')!;
    fireEvent.click(submit);
    expect(await screen.findByText('چیزی تغییر نکرده است.')).toBeTruthy();
    expect(posted).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('اسپرد خرید', { selector: '#GOLD_750-buySpreadPpm' }), { target: { value: '۰٫۵۵' } });
    await vi.waitFor(() => expect(gold.textContent).toContain('+۱۲٬۰۰۰ نسبت به فعلی'));
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({
      path: '/v1/staff/approvals',
      body: { type: 'UPDATE_SPREAD_FEE', payload: { scope: 'GOLD_750', instrumentCode: 'GOLD_750', buySpreadPpm: '5500' } },
    });
    expect(await screen.findByText('تغییر ثبت شد و پس از تأیید نفر دوم منتشر می‌شود')).toBeTruthy();

    // manual price for a limited time
    fireEvent.click(gold.querySelector<HTMLButtonElement>('.adm-btn--secondary')!);
    const mid = await screen.findByRole('textbox', { name: 'قیمت مرجع (میانه)' });
    // a digit too many: the distance shows and it cannot be sent
    fireEvent.change(mid, { target: { value: '248,000,000' } });
    const send = screen.getAllByRole<HTMLButtonElement>('button', { name: 'ارسال برای تأیید دوم' }).at(-1)!;
    expect(screen.getByRole('dialog').textContent).toContain('+۹۰۳٫۳۵٪ نسبت به قیمت مرجع فعلی (۲۴٬۷۱۷٬۰۰۰ تومان)');
    expect(screen.getByRole('dialog').textContent).toContain('این قیمت بیش از ۵٫۰۰٪ با قیمت فعلی فاصله دارد');
    expect(send.disabled).toBe(true);
    fireEvent.change(mid, { target: { value: '24,800,000' } });
    expect(screen.getByRole('dialog').textContent).toContain('+۰٫۳۳٪ نسبت به قیمت مرجع فعلی');
    fireEvent.click(screen.getByLabelText('۳۰ دقیقه'));
    fireEvent.click(screen.getAllByRole('button', { name: 'ارسال برای تأیید دوم' }).at(-1)!);
    await vi.waitFor(() => expect(posted).toHaveLength(2));
    const manual = posted[1]!.body as { type: string; payload: { instrumentCode: string; midToman: string; effectiveUntil: string } };
    expect(manual.type).toBe('SET_MANUAL_PRICE');
    expect(manual.payload.instrumentCode).toBe('GOLD_750');
    expect(manual.payload.midToman).toBe('24800000');
    expect(Date.parse(manual.payload.effectiveUntil) - Date.now()).toBeGreaterThan(29 * 60_000);

    // a rule change goes to the second approval as UPDATE_SETTING_MONEY
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.change(screen.getByLabelText('اعتبار قیمت در صفحه مشتری'), { target: { value: '45' } });
    const rules = screen.getByRole('region', { name: 'قواعد قیمت‌دهی' });
    fireEvent.click(within(rules).getByRole('button', { name: 'ارسال برای تأیید دوم' }));
    await vi.waitFor(() => expect(posted).toHaveLength(3));
    expect(posted[2]!.body).toEqual({ type: 'UPDATE_SETTING_MONEY', payload: { key: 'trading.quote_validity_seconds', value: 45 } });
  });

  it('approvals: pending cards with approve / reject, own requests locked, recent decisions (AdminApprovals)', async () => {
    const me = SHELL.shell.staff.id;
    const other = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f7777';
    const row = (id: string, over: Record<string, unknown>) => ({
      id,
      type: 'UPDATE_SPREAD_FEE',
      state: 'PENDING',
      payload: {},
      makerId: other,
      makerName: 'کاوه مرادی',
      checkerId: null,
      checkerName: null,
      outcome: null,
      createdAt: '2026-11-23T05:25:00.000Z',
      decidedAt: null,
      ...over,
    });
    const pending = [
      row('0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f5001', {}),
      row('0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f5005', {
        type: 'SET_MANUAL_PRICE',
        payload: { instrumentCode: 'GOLD_750', midToman: '25200000', effectiveUntil: '2026-11-23T18:25:00.000Z' },
      }),
      row('0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f5003', { type: 'CREATE_STAFF', makerId: me, makerName: 'الهام رستمی' }),
    ];
    const decided = row('0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f5004', {
      type: 'SET_MANUAL_PRICE',
      state: 'REJECTED',
      payload: { instrumentCode: 'EMAMI_COIN', midToman: '253000000', effectiveUntil: '2026-11-22T18:25:00.000Z' },
      checkerId: me,
      checkerName: 'الهام رستمی',
      decidedAt: '2026-11-22T18:12:00.000Z',
    });
    const posted: Array<{ path: string; body: unknown }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const u = new URL(url);
        if (init?.method === 'POST') {
          posted.push({ path: u.pathname, body: JSON.parse(String(init.body)) });
          return Response.json({ approval: {} });
        }
        if (u.pathname === '/v1/staff/dashboard/shell') return Response.json(SHELL);
        if (u.pathname === '/v1/staff/approvals') return Response.json({ approvals: u.searchParams.get('state') === 'PENDING' ? pending : [...pending, decided] });
        if (u.pathname === '/v1/staff/staff/handoffs') return Response.json({ handoffs: [] });
        if (u.pathname === '/v1/staff/pricing') return Response.json({ pricing: { instruments: [{ instrument: 'GOLD_750', latest: { midToman: '24000000' }, latestTick: null }] } });
        if (u.pathname === '/v1/staff/pricing/changes') {
          return Response.json({
            changes: [
              {
                id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f5001',
                at: '2026-11-23T05:25:00.000Z',
                kind: 'SPREAD_FEE',
                instrument: 'EMAMI_COIN',
                fields: [{ field: 'feePpm', from: '6000', to: '5000' }],
                manual: null,
                makerName: 'کاوه مرادی',
                checkerName: null,
                state: 'PENDING',
              },
            ],
          });
        }
        return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
      }),
    );
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/approvals'] }))} />);
    expect(await screen.findByText('کارمزد سکه ۰٫۶۰٪ ← ۰٫۵۰٪')).toBeTruthy();
    expect(await screen.findByText('۲ در انتظار شما')).toBeTruthy();
    expect(screen.getAllByText('ثبت‌کننده: کاوه مرادی')).toHaveLength(2);
    // the second person sees how far a manual price is from the current one
    expect(await screen.findByText('+۵٫۰۰٪ نسبت به قیمت مرجع فعلی (۲۴٬۰۰۰٬۰۰۰ تومان)')).toBeTruthy();
    expect(screen.getByText('چه کارهایی تأیید دوم می‌خواهند')).toBeTruthy();
    expect(screen.getByText('ثبت‌کننده هیچ‌وقت نمی‌تواند درخواست خودش را تأیید کند.')).toBeTruthy();

    // my own request cannot be decided by me
    const own = screen.getByTestId('approval-0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f5003');
    expect(own.textContent).toContain('افزودن کارمند');
    expect(own.querySelectorAll('button:disabled')).toHaveLength(2);

    // recent decisions
    expect(screen.getAllByText('قیمت دستی')).toHaveLength(2);
    expect(screen.getAllByText('رد').length).toBeGreaterThan(0);

    // approve the other one
    const card = screen.getByTestId('approval-0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f5001');
    fireEvent.click(card.querySelector<HTMLButtonElement>('.adm-btn--primary')!);
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(Array.from(confirm.querySelectorAll('button')).find((b) => b.textContent === 'تأیید و اجرا')!);
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]!.path).toBe('/v1/staff/approvals/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f5001/approve');
    expect(await screen.findByText('درخواست تأیید و اجرا شد')).toBeTruthy();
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
      decidedByName: null,
      decidedAt: null,
      customerTrades: 14,
      customerSince: '2026-05-01T08:00:00.000Z',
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
            // paying this sale leaves 9.4 bn Rial of free cash, under the floor of 10 bn
            {
              ...base,
              id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f1004',
              humanCode: 'SG-000000001004',
              side: 'SELL',
              totalIrr: '12000000000',
              state: 'CLAIMED',
              claimedBy: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f00aa',
              claimedByName: 'نیما',
            },
          ],
          recent: [
            {
              ...base,
              id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f1003',
              humanCode: 'SG-000000001003',
              state: 'REJECTED',
              rejectReasonCode: 'PRICE_MOVE',
              claimedBy: null,
              claimedByName: null,
              decidedBy: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f00aa',
              decidedByName: 'نیما',
              decidedAt: '2026-11-23T08:01:04.000Z',
            },
          ],
          strip: {
            capacity: [
              { instrument: 'GOLD_750', unit: 'XAU750_MG', vault: '200000', customerLiabilities: '65295', openBuyOrders: '0', capacity: '134705' },
              { instrument: 'EMAMI_COIN', unit: 'EMAMI_PC', vault: '20', customerLiabilities: '7', openBuyOrders: '0', capacity: '13' },
            ],
            freeLiquidityIrr: '21400000000',
            customerFundsExcessIrr: '0',
            liquidityFloorIrr: '10000000000',
            priceTolerancePpm: '5500',
            autoApprovalCapMg: '5000',
            autoApprovalCapCoins: '1',
            reviewWindowSeconds: 120,
            exposureBreached: false,
            goldMid: { midToman: '24717000', source: 'PRIMARY', publishedAt: new Date().toISOString() },
            goldOpen: { open: '37205', band: '20000', inBand: false },
            supervisoryEnabled: false,
          },
          now: new Date().toISOString(),
        },
      },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/desk'] }))} />);
    expect(await screen.findByText('SG-000000001001')).toBeTruthy();
    // the first order is selected: it is free, so the panel offers to claim it
    expect(screen.getByText('برداشتن سفارش برای بررسی')).toBeTruthy();
    expect(screen.getByText('۳ سفارش باز')).toBeTruthy();
    expect(screen.getByText(/۱۴ معامله در/)).toBeTruthy();
    expect(screen.getByText('ثبت در سامانه ناظر: غیرفعال در تنظیمات')).toBeTruthy();
    expect((await screen.findAllByText('در دست شما')).length).toBe(2);
    expect(screen.getByText('۱۳۴٫۷۰۵ گرم')).toBeTruthy();
    expect(screen.getByText('ظرفیت فروش شرکت: ۱۳۴٫۷۰۵ گرم · کافی')).toBeTruthy();
    expect(screen.getByText(/بیرون از محدوده/)).toBeTruthy();
    // a sale under the cash floor: this person has no permission for it, so only the refusal is open
    fireEvent.click(screen.getByText('SG-000000001004').closest('button')!);
    expect((await screen.findByText(/از کف ۱٬۰۰۰٬۰۰۰٬۰۰۰ تومان کمتر می‌شود/)).textContent).toContain('مدیر کل');
    expect((screen.getByRole('button', { name: 'تأیید کمتر از کف نقدینگی' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'رد سفارش' }) as HTMLButtonElement).disabled).toBe(false);
    // my claimed order, out of tolerance: reject or approve out of tolerance
    fireEvent.click(screen.getByText('SG-000000001002').closest('button')!);
    expect(await screen.findByText('تأیید خارج از محدوده')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('بیش از حد مجاز');
    fireEvent.click(screen.getByRole('button', { name: 'رد سفارش' }));
    expect(await screen.findByRole('radiogroup', { name: 'دلیل رد' })).toBeTruthy();
    expect(screen.getByText('ثبت رد و آزاد کردن رزرو')).toBeTruthy();
    expect(screen.getByText('رد · جابه‌جایی قیمت')).toBeTruthy();
    expect(screen.getByText('۶۴ ث')).toBeTruthy();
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
          specialDays: [
            { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f8001', day: '2026-11-26', kind: 'SPECIAL', openTime: '09:00', closeTime: '14:00', extraSpreadPpm: null, orderCapMg: '100000', messageFa: 'ساعت کوتاه' },
          ],
        },
      },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/market'] }))} />);
    expect(await screen.findByText('بازار باز است')).toBeTruthy();
    // 11:30 Tehran on a Monday: the Monday session and the time left
    expect(screen.getByText('از ۹:۰۰ · بسته می‌شود ساعت ۲۲:۰۰ · ۱۰ ساعت و ۳۰ دقیقه مانده')).toBeTruthy();
    expect(screen.getAllByText('موقتاً متوقف')).toHaveLength(1);
    expect(screen.getAllByText('فعال')).toHaveLength(3);
    // consecutive days with the same hours are grouped; Friday carries its rule
    expect(screen.getByText('شنبه تا پنجشنبه')).toBeTruthy();
    expect(screen.getByText('جمعه')).toBeTruthy();
    expect(screen.getByText('اسپرد +۰٫۲۰٪ · سقف هر سفارش ۵۰ گرم')).toBeTruthy();
    expect(screen.getByText('۵ آذر · ساعت کوتاه')).toBeTruthy();
    expect(screen.getByText('۹:۰۰ تا ۱۴:۰۰ · سقف سفارش ۱۰۰ گرم')).toBeTruthy();
    expect(screen.getByText('تعطیلات رسمی')).toBeTruthy();
    expect(screen.getByText('توقف همه معاملات')).toBeTruthy();
    // resuming customer buys of gold is one switch away
    fireEvent.click(screen.getByRole('switch', { name: 'خرید طلای ۱۸ عیار' }));
    await waitFor(() => {
      const calls = (fetch as unknown as { mock: { calls: Array<[string, RequestInit | undefined]> } }).mock.calls;
      const patch = calls.find(([url, init]) => url.endsWith('/v1/staff/market') && init?.method === 'PATCH');
      expect(patch?.[1]?.body).toBe(JSON.stringify({ kill: { scope: 'INSTRUMENT_SIDE', instrument: 'GOLD_750', side: 'BUY', enabled: false } }));
    });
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
    customerMobileMasked: '+98913***2287',
    customerTrades: 12,
    customerSince: '2026-03-01T08:00:00.000Z',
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
        kpis: {
          completedValueIrr: '2000000000',
          completedBuys: 1,
          completedSells: 1,
          buys: 1,
          sells: 1,
          completedBuyMg: '0',
          completedSellMg: '8000',
          rejected: 0,
          expired: 0,
          failed: 0,
          supervisoryEscalations: 0,
        },
      },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/orders'] }))} />);
    expect(await screen.findByText('SG-000000002001')).toBeTruthy();
    expect(screen.getByText('نیما احمدی')).toBeTruthy();
    expect(within(screen.getByRole('main')).getByText('سیستم')).toBeTruthy();
    expect(screen.getByText('تکمیل · خودکار')).toBeTruthy();
    expect(screen.getByText('در انتظار میز')).toBeTruthy();
    expect(screen.getAllByText('۰۹۱۳ ••• ۲۲۸۷').length).toBe(2);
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
              { ownerType: 'company', accountKind: 'trading_position_xau', unit: 'XAU750_MG', side: 'credit', amount: '8000' },
              { ownerType: 'company', accountKind: 'trading_position_irr', unit: 'IRR', side: 'debit', amount: '9837200' },
              { ownerType: 'company', accountKind: 'fee_revenue', unit: 'IRR', side: 'credit', amount: '9837200' },
            ],
          },
        ],
        supervisoryEnabled: false,
        idempotencyKey: '7f3a91c2-5b0e-7d41-9a3c-2e8f10b45c21',
        wallet: { irr: '4125502800', goldMg: '14250', coins: '2' },
        approvalChecks: { adverseMovePpm: '800', tolerancePpm: '5500', outOfTolerance: false, capacity: null, freeLiquidityIrr: '21400000000' },
        notes: [{ authorName: 'نیما احمدی', text: 'مشتری قدیمی؛ فروش در محدوده عادی رفتارش است.', createdAt: '2026-11-23T08:02:00.000Z' }],
      },
      [`/v1/staff/orders/${id}/notes`]: { ok: true },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: [`/orders/${id}`] }))} />);
    expect(await screen.findByText('سفارش SG-000000002001')).toBeTruthy();
    expect(screen.getByText('Q-000000088213')).toBeTruthy();
    expect(screen.getByText('نیما احمدی سفارش را برداشت')).toBeTruthy();
    expect(screen.getByText('سند حسابداری ۲۰۴۴۱۸')).toBeTruthy();
    expect(screen.getByText('تراز')).toBeTruthy();
    expect(screen.getByText('طلای رزروشده مشتری · امیر صادقی')).toBeTruthy();
    expect(screen.getByText('درآمد کارمزد')).toBeTruthy();
    expect(screen.getAllByText('۹٬۸۳۷٬۲۰۰')).toHaveLength(2);
    expect(screen.getByText('غیرفعال در تنظیمات — بعداً قابل روشن‌شدن است')).toBeTruthy();
    // the customer card, the desk's checks at approval and the internal notes
    expect(screen.getByText('۴۱۲٬۵۵۰٬۲۸۰ تومان')).toBeTruthy();
    expect(screen.getByText('۱۴٫۲۵۰ گرم')).toBeTruthy();
    expect(screen.getByText('جابه‌جایی قیمت –۰٫۰۸٪؛ داخل حد ۰٫۵۵٪')).toBeTruthy();
    expect(screen.getByText('7f3a91c2…5c21')).toBeTruthy();
    expect(screen.getByText('مشتری قدیمی؛ فروش در محدوده عادی رفتارش است.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('یادداشت جدید'), { target: { value: 'تماس گرفته شد' } });
    fireEvent.click(screen.getByText('افزودن یادداشت'));
    await waitFor(() => {
      const calls = (fetch as unknown as { mock: { calls: Array<[string, RequestInit | undefined]> } }).mock.calls;
      const post = calls.find(([url, init]) => url.endsWith(`/v1/staff/orders/${id}/notes`) && init?.method === 'POST');
      expect(post?.[1]?.body).toBe(JSON.stringify({ text: 'تماس گرفته شد' }));
    });
    expect(await screen.findByText('یادداشت ثبت شد')).toBeTruthy();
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
          goldHolders: 412,
          countDiffOpen: true,
          openItems: [
            { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f8001', kind: 'COUNT_DIFF', state: 'OPEN', refType: 'vault_count', refId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f9001', unit: 'XAU750_MG', amount: '-302', note: null, createdAt: '2026-11-23T08:00:00.000Z' },
          ],
          activeCount: null,
          lastCount: null,
          safe: { active: [], recent: [session] },
          deliveryBars: [
            { sizeMg: '2500', free: 2, reserved: 1 },
            { sizeMg: '10000', free: 0, reserved: 0 },
          ],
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
            sourceName: null,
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
      '/v1/staff/vault-counts/reconciliation/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f8001/waive': {
        item: {},
      },
      '/v1/staff/safe/open': { session: {} },
    });
    render(
      <App router={createAppRouter(createMemoryHistory({ initialEntries: ['/treasury'] }))} />,
    );
    expect(await screen.findByText('۱٬۲۴۸٫۴۲۰')).toBeTruthy();
    expect(screen.getByText('حداقل مجاز ۱۰۰٪ · وضعیت سالم')).toBeTruthy();
    expect(screen.getByText('موجودی ۴۱۲ مشتری')).toBeTruthy();
    expect(screen.getByText('تعهد ۵۱ · متعلق به شرکت ۱۳')).toBeTruthy();
    expect(screen.getByText('اختلاف شمارش باز است؛ تأیید خودکار سفارش‌ها متوقف شد.')).toBeTruthy();
    expect(await screen.findByText('P-۰۴۱۲')).toBeTruthy();
    expect(screen.getByText('۱۱۰٫۸۴۲ گرم')).toBeTruthy();
    expect(screen.getByText('انگ ۸۸۱۲۰ · آزمایشگاه الف')).toBeTruthy();
    expect(screen.getByText('۱ از ۱ قلم')).toBeTruthy();
    expect(screen.getByText('۰ · ناموجود')).toBeTruthy();
    expect(screen.getAllByText('آزاد').length).toBeGreaterThan(0);
    expect(screen.getByText(/شیما زارعی \+ کاوه مرادی/)).toBeTruthy();
    expect(
      screen.getByText('هر باز شدن گاوصندوق دو نفر لازم دارد و در گزارش فعالیت ثبت می‌شود.'),
    ).toBeTruthy();
    const calls = () =>
      (fetch as unknown as { mock: { calls: Array<[string, RequestInit | undefined]> } }).mock
        .calls;
    // search goes to the server as q
    fireEvent.change(screen.getByLabelText('کد قطعه یا انگ'), { target: { value: '۸۸۱۲' } });
    await waitFor(() =>
      expect(
        calls().some(
          ([url]) => url.includes('/v1/staff/inventory/pieces') && url.includes('q=8812'),
        ),
      ).toBe(true),
    );
    // waive the open difference with a reason
    fireEvent.click(screen.getByRole('button', { name: 'چشم‌پوشی (مدیر کل)' }));
    fireEvent.change(await screen.findByLabelText('دلیل'), { target: { value: 'خطای ترازو' } });
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'چشم‌پوشی (مدیر کل)' }),
    );
    await waitFor(() => {
      const post = calls().find(
        ([url, init]) =>
          url.endsWith(
            '/v1/staff/vault-counts/reconciliation/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f8001/waive',
          ) && init?.method === 'POST',
      );
      expect(post?.[1]?.body).toBe(JSON.stringify({ note: 'خطای ترازو' }));
    });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    // no open COUNT session: the count dialog leads to a safe request for counting
    fireEvent.click(screen.getByRole('button', { name: 'شروع شمارش امروز' }));
    expect(await screen.findByText('ابتدا گاوصندوق را با تأیید نفر دوم باز کنید.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'درخواست باز کردن گاوصندوق' }));
    fireEvent.click(await screen.findByRole('button', { name: 'درخواست باز کردن' }));
    await waitFor(() => {
      const post = calls().find(
        ([url, init]) => url.endsWith('/v1/staff/safe/open') && init?.method === 'POST',
      );
      expect(post?.[1]?.body).toBe(JSON.stringify({ purpose: 'COUNT' }));
    });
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

  it('counterparties: list with credit meters, the picked partner file and second-approval actions', async () => {
    const arya = counterparty({
      id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fc002',
      name: 'ریخته‌گری آریا',
      status: 'LIMITED',
      statusReason: 'تأخیر تحویل',
      score: 62,
      creditLimitIrr: '10000000000',
      creditUsedPpm: '920000',
      minLot: '20000',
      maxLot: '500000',
      settlementTerms: { mode: 'PREPAY', settlementDays: 3, feePpm: 0 },
      pendingApprovals: [
        {
          id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fe001',
          type: 'SUSPEND_COUNTERPARTY',
          createdAt: '2026-11-23T08:00:00.000Z',
        },
      ],
    });
    const nikanDetail = {
      ...counterparty({}),
      recentTrades: [
        hedgeTrade({}),
        hedgeTrade({
          id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fd003',
          humanCode: 'H-1014',
          quantity: '30000',
          state: 'SETTLED',
          goldLeg: {
            id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fd203',
            direction: 'RECEIVE',
            state: 'DISCREPANCY_SETTLED',
            expectedQty: '30000',
            actualQty: '29960',
            discrepancyQty: '-40',
            toleranceQty: '15',
            pieceIds: [],
            deliveredAt: null,
          },
        }),
      ],
      openReceivableQty: '25000',
      openPayableQty: '0',
      openCashPayableIrr: '0',
      openCashReceivableIrr: '0',
    };
    stubApi({
      '/v1/staff/counterparties': { counterparties: [counterparty({}), arya] },
      '/v1/staff/counterparties/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fc001': {
        counterparty: nikanDetail,
      },
      '/v1/staff/counterparties/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fc002': {
        counterparty: {
          ...arya,
          recentTrades: [],
          openReceivableQty: '0',
          openPayableQty: '0',
          openCashPayableIrr: '0',
          openCashReceivableIrr: '0',
        },
      },
      '/v1/staff/counterparties/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fc001/credit': {
        approvalId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fe002',
      },
      '/v1/staff/counterparties/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fc002/suspend': {
        approvalId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fe003',
      },
    });
    render(
      <App
        router={createAppRouter(createMemoryHistory({ initialEntries: ['/counterparties'] }))}
      />,
    );
    expect(
      await screen.findByText(
        'عمده‌فروش‌ها، کارگاه‌های ذوب و صرافی‌هایی که شرکت با آن‌ها پوشش می‌گیرد؛ با سقف اعتبار و سابقه عملکرد.',
      ),
    ).toBeTruthy();
    expect(await screen.findByText('پیش‌پرداخت · فردا')).toBeTruthy();
    expect(screen.getByText('پیش‌پرداخت · ۳ روز')).toBeTruthy();
    expect(screen.getByText('۵ تا ۲۰۰ گرم')).toBeTruthy();
    expect(screen.getByText('۲۰ تا ۵۰۰ گرم')).toBeTruthy();
    expect(screen.getAllByText('۱٬۵۰۰ م').length).toBe(1);
    expect(screen.getByText('۱٬۰۰۰ م')).toBeTruthy();
    expect(screen.getByText('۴۱٪ مصرف')).toBeTruthy();
    expect(screen.getByText('۹۲٪ مصرف')).toBeTruthy();
    expect(screen.getByText('۸۴')).toBeTruthy();
    expect(screen.getByText('محدود · تأخیر تحویل')).toBeTruthy();
    expect(screen.getAllByText('در انتظار تأیید دوم').length).toBeGreaterThan(0);
    // the first partner's file opens by default
    expect(await screen.findByText('۰٫۴ روز')).toBeTruthy();
    expect(screen.getByText('۹۸٪')).toBeTruthy();
    expect(screen.getByText('۱٫۲٪')).toBeTruthy();
    expect(screen.getByText('۰٫۰۵ گرم در هر ۱۰۰ گرم')).toBeTruthy();
    expect(screen.getByText('۱٬۵۰۰ میلیون تومان')).toBeTruthy();
    expect(screen.getByText('در انتظار تحویل')).toBeTruthy();
    expect(screen.getByText('تسویه · اختلاف ۰٫۰۴')).toBeTruthy();
    expect(screen.getByText('۳۰ گرم')).toBeTruthy();
    const calls = () =>
      (fetch as unknown as { mock: { calls: Array<[string, RequestInit | undefined]> } }).mock
        .calls;
    // credit change goes to a second approval, in Rial
    fireEvent.click(screen.getByRole('button', { name: 'ویرایش شرایط' }));
    fireEvent.change(await screen.findByLabelText('سقف اعتبار (تومان)'), {
      target: { value: '۲۰۰۰۰۰۰۰۰۰' },
    });
    fireEvent.change(screen.getByLabelText('دلیل'), { target: { value: 'سابقه خوب' } });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره برای تأیید دوم' }));
    await waitFor(() => {
      const post = calls().find(
        ([url, init]) => url.endsWith('/credit') && init?.method === 'POST',
      );
      expect(post?.[1]?.body).toBe(
        JSON.stringify({ creditLimitIrr: '20000000000', reason: 'سابقه خوب' }),
      );
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // pick the second partner and ask to suspend it
    fireEvent.click(screen.getByRole('button', { name: /ریخته‌گری آریا/ }));
    expect(await screen.findByText('ذوب و عیارسنجی · همکار از آبان ۱۴۰۵')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'تعلیق' }));
    fireEvent.change(await screen.findByLabelText('دلیل'), { target: { value: 'تأخیر مکرر' } });
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'ذخیره برای تأیید دوم' }),
    );
    await waitFor(() => {
      const post = calls().find(
        ([url, init]) =>
          url.endsWith('/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fc002/suspend') && init?.method === 'POST',
      );
      expect(post?.[1]?.body).toBe(JSON.stringify({ reason: 'تأخیر مکرر' }));
    });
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
          book: {
            openLongMg: '37200',
            openShortMg: '0',
            openExposureToman: '920000000',
            oldestOpenAt: '2026-11-23T07:08:00.000Z',
          },
          breached: false,
          breachReasons: [],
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
      '/v1/staff/hedging/proposal': {
        proposal: {
          instrument: 'GOLD_750',
          side: 'SELL',
          quantity: '20000',
          policy: 'NET',
          backToBackAboveMg: '50000',
          lines: [
            {
              rank: 1,
              counterpartyId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fc001',
              name: 'کارگاه آبشده نیکان',
              type: 'MELT_ASSAY',
              score: 84,
              priceToman: '24630000',
              feePpm: '0',
              effectivePriceToman: '24630000',
              availableQty: '50000',
              settlementDays: 1,
              creditHeadroomIrr: '6000000000',
              eligible: true,
              ineligibleReason: null,
              suggestedQty: '20000',
              suggestedTotalIrr: '4926000000',
            },
          ],
          suggestedQty: '20000',
          unfilledQty: '0',
          suggestedTotalIrr: '4926000000',
          averageEffectivePriceToman: '24630000',
        },
      },
      '/v1/staff/hedging/proposal/accept': { trades: [] },
    });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ['/hedging'] }))} />);
    expect(await screen.findByText('وضعیت طلا نسبت به هدف')).toBeTruthy();
    expect(screen.getByText('۱۸۷٫۲۰۵ گرم')).toBeTruthy();
    expect(screen.getByText('۱۵۰٫۰۰۰ ± ۲۰ گرم')).toBeTruthy();
    expect(screen.getAllByText('+۳۷٫۲۰۵ گرم').length).toBe(2);
    expect(
      screen.getByText('سیاست: پشت‌به‌پشت برای سفارش‌های بالای ۵۰ گرم؛ محدوده خالص برای بقیه'),
    ).toBeTruthy();
    expect(screen.getByText('۳۷٫۲ از ۶۰ گرم')).toBeTruthy();
    expect(screen.getByText('۹۲۰ از ۱٬۵۰۰ میلیون تومان')).toBeTruthy();
    expect(screen.getByText('۱ ساعت ۱۲ دقیقه از ۴ ساعت')).toBeTruthy();
    expect(screen.getByText('+۳ عدد · در محدوده')).toBeTruthy();
    expect(
      screen.getByText('رد شدن از هر سقف، نوار بالای میز را قرمز و تأیید خودکار را متوقف می‌کند.'),
    ).toBeTruthy();
    expect(await screen.findByText('H-۱۰۳۱')).toBeTruthy();
    expect(screen.getAllByText('خرید از همکار').length).toBeGreaterThan(0);
    expect(screen.getAllByText('پرداخت شد').length).toBe(2);
    expect(screen.getByText('در انتظار تحویل')).toBeTruthy();
    expect(screen.getByText('باز · طلب ۲۵ گرم')).toBeTruthy();
    expect(screen.getByText('اختلاف · تسویه ریالی')).toBeTruthy();
    expect(screen.getByText('اختلاف عیار ۰٫۱۲ گرم')).toBeTruthy();
    // quote, rank, accept with the server's split
    const calls = () =>
      (fetch as unknown as { mock: { calls: Array<[string, RequestInit | undefined]> } }).mock
        .calls;
    fireEvent.change(await screen.findByLabelText('قیمت اعلامی کارگاه آبشده نیکان'), {
      target: { value: '۲۴۶۳۰۰۰۰' },
    });
    fireEvent.change(screen.getByLabelText('مقدار (میلی‌گرم یا سکه)'), {
      target: { value: '20000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'رتبه‌بندی' }));
    expect(await screen.findByText('پیشنهاد: فروش ۲۰ گرم به همکاران')).toBeTruthy();
    expect(
      screen.getByText('جمع ۲۰ گرم · میانگین ۲۴٬۶۳۰٬۰۰۰ تومان · ۴۹۲٬۶۰۰٬۰۰۰ تومان'),
    ).toBeTruthy();
    const rankCall = calls().find(
      ([url, init]) => url.endsWith('/v1/staff/hedging/proposal') && init?.method === 'POST',
    );
    expect(JSON.parse(String(rankCall?.[1]?.body))).toEqual({
      instrument: 'GOLD_750',
      side: 'SELL',
      quantity: '20000',
      quotes: [{ counterpartyId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fc001', priceToman: '24630000' }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'ثبت معامله پوشش' }));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'ثبت معامله پوشش',
      }),
    );
    await waitFor(() => {
      const post = calls().find(
        ([url, init]) =>
          url.endsWith('/v1/staff/hedging/proposal/accept') && init?.method === 'POST',
      );
      expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({
        chosenPolicy: 'NET',
        purposeCode: 'BAND_REBALANCE',
        lines: [{ counterpartyId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3fc001', quantity: '20000' }],
      });
    });
  });
});
