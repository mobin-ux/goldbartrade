import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { createAppRouter } from '../router.js';
import { ME, SHELL } from '../test-shell.js';
import { TwoPersonCard } from './two-person-card.js';
import { adjustmentAmount } from './wallet-adjustment.js';

/* The two-person switch (P1-15), balances changed by hand (P6-65), receipts without a bank record (P6-66). */

const ID = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f${String(n).padStart(4, '0')}`;
const MINE = SHELL.shell.staff.id;
const NOW = '2026-11-21T08:31:00.000Z';
type Post = { path: string; body: Record<string, unknown>; key: string | null };

const deposit = (over: Record<string, unknown> = {}) => ({
  id: ID(1), amountIrr: '1500000000', amountToman: '150000000', state: 'AWAITING_STATEMENT', trackingNumber: '11465581', bankCode: '012', paidAt: NOW,
  sourceCardMasked: '6104-33**-****-4218', cardCheck: 'PASS', statementCheck: 'PENDING', rejectReason: null, refundToMasked: null, createdAt: NOW, decidedAt: null,
  ref: 'D-4A5B10', customerId: ID(50), customerName: 'سارا محمدی', customerLevel: 'L2', customerMobileMasked: '+98912***4510', firstApprovedBy: null, firstApprovedByName: null,
  approvedBy: null, approvedByName: null, rejectNote: null, receivingAccount: { bankNameFa: 'بانک ملت', ibanMasked: 'IR06-****-****-7720' }, hasReceipt: false, statementRow: null,
  bankLineBy: null, bankLineByName: null, bankWaivedBy: null, bankWaivedByName: null, possibleDuplicate: false,
  ...over,
});
const deposits = (d: unknown) => ({
  deposits: [d], counts: { pending: 1, approved: 0, rejected: 0 },
  kpis: { pendingCount: 1, pendingIrr: '1500000000', approvedTodayCount: 0, approvedTodayIrr: '0', rejectedTodayCount: 0, topRejectReasonToday: null, avgReviewSeconds: null },
  singleApproverCapToman: '300000000', receivingAccounts: [{ id: ID(60), bankNameFa: 'بانک ملت', ibanMasked: 'IR06-****-****-7720' }],
});
const customer = {
  profile: { customerId: ID(50), mobileMasked: '+98912***4510', level: 'L2', firstName: 'سارا', lastName: 'محمدی', nationalIdMasked: '127*****49', status: 'ACTIVE' },
  wallet: { irr: { available: '20000000', reservedWithdrawal: '0', reservedOrder: '0', pendingDeposits: '0' }, goldMg: { available: '1200', reserved: '0' }, coins: { available: '1', reserved: '0' } },
  deposits: [], withdrawals: [], instruments: [], kyc: { level: 'L2', tiers: {}, requests: [] }, memberSince: NOW, watched: false, transactions: [],
  limitsUsedToday: { buyIrr: '0', sellIrr: '0', withdrawalIrr: '0' }, security: { lastLoginAt: null, lastLoginDevice: null, activeSessions: 0, passcodeEnabled: false },
  activity: [], notes: [], orderCount: 0,
  adjustments: [{ id: ID(70), unit: 'IRR', direction: 'CREDIT', amount: '5000000', reason: 'جبران خطا', requestedByName: 'نیما', approvedByName: 'الهام', createdAt: NOW }],
};
const pending = {
  id: ID(80), type: 'ADJUST_CUSTOMER_BALANCE', state: 'PENDING', makerId: MINE, makerName: 'الهام رستمی', checkerId: null, checkerName: null, createdAt: NOW, decidedAt: null, reason: null,
  payload: { customerId: ID(50), customerName: 'سارا محمدی', unit: 'XAU750_MG', direction: 'DEBIT', amount: '1250', reason: 'وزن اشتباه' },
};

function openPage(path: string, routes: Record<string, unknown>, answer: (p: Post) => [number, unknown], options: { required?: boolean; permissions?: string[] } = {}): Post[] {
  const posts: Post[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      if (init?.method === 'POST') {
        const p = { path: u.pathname, body: JSON.parse(String(init.body)) as Record<string, unknown>, key: new Headers(init.headers).get('Idempotency-Key') };
        posts.push(p);
        const [status, body] = answer(p);
        return Response.json(body, { status });
      }
      if (u.pathname === '/v1/staff/dashboard/shell') return Response.json({ shell: { ...SHELL.shell, twoPersonRequired: options.required ?? true } });
      if (u.pathname === '/v1/staff/auth/me') return Response.json(options.permissions ? { staff: { id: MINE, permissions: options.permissions } } : ME);
      if (u.pathname in routes) return Response.json(routes[u.pathname]);
      return Response.json({ code: 'NOT_FOUND', message: 'x' }, { status: 404 });
    }),
  );
  render(<App router={createAppRouter(createMemoryHistory({ initialEntries: [path] }))} />);
  return posts;
}
const off = (name: string | RegExp, root: HTMLElement = document.body) => (within(root).getByRole('button', { name }) as HTMLButtonElement).disabled;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('receipts without a bank record', () => {
  it('asks for it to be confirmed, then approves with the flag', async () => {
    const posts = openPage('/deposits', { '/v1/staff/deposits': deposits(deposit()) }, () => [200, { deposit: {} }]);
    await screen.findByRole('region', { name: 'بررسی رسید' });
    expect(off('تأیید و افزودن به کیف پول')).toBe(true);
    fireEvent.click(await screen.findByRole('button', { name: 'تأیید بدون سند بانکی' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/۱۵۰٬۰۰۰٬۰۰۰ تومان به کیف پول سارا محمدی/)).toBeTruthy();
    expect(within(dialog).getByText('مشتری تصویر رسید نفرستاده است.')).toBeTruthy();
    expect(off('تأیید بدون سند بانکی', dialog)).toBe(true);
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'تأیید بدون سند بانکی' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ path: `/v1/staff/deposits/${ID(1)}/approve`, body: { withoutBankRecord: true }, key: expect.stringMatching(/^[0-9a-f-]{36}$/) });
  });

  it('explains when the bank shows something else', async () => {
    openPage('/deposits', { '/v1/staff/deposits': deposits(deposit()) }, () => [422, { code: 'BANK_LINE_MISMATCH', message: 'x' }]);
    fireEvent.click(await screen.findByRole('button', { name: 'تأیید بدون سند بانکی' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'تأیید بدون سند بانکی' }));
    expect(await within(dialog).findByText(/واریز دیگری نشان می‌دهد/)).toBeTruthy();
  });

  it('is not offered when the amount differs in the bank, the payer is unknown, or the member may not decide', async () => {
    for (const [over, permissions] of [
      [{ statementCheck: 'AMOUNT_MISMATCH' }, undefined],
      [{ cardCheck: 'UNKNOWN' }, undefined],
      [{}, ['answer_tickets']],
    ] as Array<[Record<string, unknown>, string[] | undefined]>) {
      openPage('/deposits', { '/v1/staff/deposits': deposits(deposit(over)) }, () => [200, {}], permissions ? { permissions } : {});
      await screen.findByRole('region', { name: 'بررسی رسید' });
      await waitFor(() => expect(screen.queryByRole('button', { name: 'تأیید بدون سند بانکی' })).toBeNull());
      cleanup();
    }
  });

  it('the second approver of a waived receipt gives the same word, and sees whose it was first', async () => {
    const d = deposit({ state: 'FIRST_APPROVED', statementCheck: 'WAIVED', amountIrr: '9000000000', amountToman: '900000000', firstApprovedBy: ID(9), firstApprovedByName: 'نیما', bankWaivedBy: ID(9), bankWaivedByName: 'نیما' });
    const posts = openPage('/deposits', { '/v1/staff/deposits': deposits(d) }, () => [200, { deposit: {} }]);
    const review = await screen.findByRole('region', { name: 'بررسی رسید' });
    expect(within(review).getByText('با مسئولیت نیما')).toBeTruthy();
    await waitFor(() => expect(off('تأیید دوم و افزودن به کیف پول', review)).toBe(false));
    fireEvent.click(within(review).getByRole('button', { name: 'تأیید دوم و افزودن به کیف پول' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'تأیید بدون سند بانکی' }));
    await waitFor(() => expect(posts[0]?.body).toEqual({ withoutBankRecord: true }));
  });

  it('above the cap speaks of a second person only while the rule is on', async () => {
    const big = deposit({ statementCheck: 'MATCHED', amountIrr: '9000000000', amountToman: '900000000' });
    openPage('/deposits', { '/v1/staff/deposits': deposits(big) }, () => [200, {}]);
    expect(await screen.findByText('بیشتر از ۳۰۰ میلیون؛ تأیید نفر دوم لازم است')).toBeTruthy();
    cleanup();
    openPage('/deposits', { '/v1/staff/deposits': deposits(big) }, () => [200, {}], { required: false });
    expect(await screen.findByText('تأیید دونفره خاموش است؛ یک تأیید کافی است')).toBeTruthy();
    expect(off('تأیید و افزودن به کیف پول')).toBe(false);
  });
});

describe('balances changed by hand', () => {
  it('reads Toman, grams and coins exactly', () => {
    expect(adjustmentAmount('IRR', '۱٬۵۰۰٬۰۰۰')).toBe('15000000');
    expect(adjustmentAmount('XAU750_MG', '۲٫۵')).toBe('2500');
    expect(adjustmentAmount('EMAMI_PC', '3')).toBe('3');
    for (const [unit, raw] of [['IRR', '1.5'], ['XAU750_MG', '0.0001'], ['EMAMI_PC', '1.2'], ['IRR', '0'], ['IRR', ''], ['IRR', '-5']] as const) expect(adjustmentAmount(unit, raw)).toBeNull();
  });

  it('shows the balance before and after, stops an overdraft, and says who must approve', async () => {
    const posts = openPage(`/customers/${ID(50)}`, { [`/v1/staff/customers/${ID(50)}`]: customer, '/v1/staff/orders': { orders: [], total: 0 } }, () => [202, { approval: { id: ID(90), state: 'PENDING' } }]);
    fireEvent.click(await screen.findByRole('button', { name: 'ثبت اصلاحیه موجودی' }));
    const dialog = await screen.findByRole('dialog');
    expect(off('ثبت اصلاح', dialog)).toBe(true);
    fireEvent.click(within(dialog).getByRole('radio', { name: 'کاهش موجودی' }));
    fireEvent.change(within(dialog).getByLabelText('مقدار'), { target: { value: '۳٬۰۰۰٬۰۰۰' } });
    fireEvent.change(within(dialog).getByLabelText('دلیل'), { target: { value: 'واریز اشتباه' } });
    expect(within(dialog).getByText(/بیشتر از موجودی آزاد مشتری است/)).toBeTruthy();
    expect(off('ثبت اصلاح', dialog)).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('مقدار'), { target: { value: '۵۰۰٬۰۰۰' } });
    expect(within(dialog).getByText('موجودی آزاد: ۲٬۰۰۰٬۰۰۰ تومان · پس از اصلاح: ۱٬۵۰۰٬۰۰۰ تومان')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'کاهش ۵۰۰٬۰۰۰ تومان' }));
    expect(await screen.findByText('اصلاح برای تأیید دوم فرستاده شد')).toBeTruthy();
    expect(posts).toEqual([{ path: `/v1/staff/customers/${ID(50)}/wallet-adjustments`, body: { unit: 'IRR', direction: 'DEBIT', amount: '5000000', reason: 'واریز اشتباه' }, key: expect.any(String) }]);

    fireEvent.click(screen.getByRole('radio', { name: 'اصلاح‌ها' }));
    expect(screen.getByText('جبران خطا')).toBeTruthy();
    expect(screen.getByText('نیما · تأیید: الهام')).toBeTruthy();
  });

  it('says it is done when nobody else had to approve; hidden from who may not', async () => {
    openPage(`/customers/${ID(50)}`, { [`/v1/staff/customers/${ID(50)}`]: customer }, () => [202, { approval: { id: ID(90), state: 'APPROVED' } }], { required: false });
    fireEvent.click(await screen.findByRole('button', { name: 'ثبت اصلاحیه موجودی' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('دارایی'), { target: { value: 'XAU750_MG' } });
    fireEvent.change(within(dialog).getByLabelText('مقدار'), { target: { value: '0.5' } });
    fireEvent.change(within(dialog).getByLabelText('دلیل'), { target: { value: 'هدیه' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'افزایش ۰٫۵۰۰ گرم' }));
    expect(await screen.findByText('موجودی مشتری اصلاح شد')).toBeTruthy();
    cleanup();
    openPage(`/customers/${ID(50)}`, { [`/v1/staff/customers/${ID(50)}`]: customer }, () => [200, {}], { permissions: [] });
    await screen.findByRole('heading', { level: 1, name: 'سارا محمدی' });
    expect(screen.queryByRole('button', { name: 'ثبت اصلاحیه موجودی' })).toBeNull();
  });
});

describe('approvals while the rule is on and off', () => {
  const routes = { '/v1/staff/approvals': { approvals: [pending] }, '/v1/staff/staff/handoffs': { handoffs: [] }, '/v1/staff/pricing/changes': { changes: [] } };

  it('on: own request is locked, with what it changes spelled out', async () => {
    openPage('/approvals', routes, () => [200, {}]);
    const card = await screen.findByTestId(`approval-${ID(80)}`);
    expect(within(card).getByText('کاهش ۱٫۲۵۰ گرم')).toBeTruthy();
    expect(within(card).getByText('مشتری: سارا محمدی')).toBeTruthy();
    expect(within(card).getByText('دلیل: وزن اشتباه')).toBeTruthy();
    expect(within(card).getByRole('link', { name: 'دیدن پرونده مشتری' }).getAttribute('href')).toBe(`/customers/${ID(50)}`);
    expect(off('تأیید و اجرا', card)).toBe(true);
  });

  it('off: its maker may decide it, and the page says why', async () => {
    const posts = openPage('/approvals', routes, () => [200, {}], { required: false });
    const card = await screen.findByTestId(`approval-${ID(80)}`);
    expect(await screen.findByText('تأیید دونفره خاموش است')).toBeTruthy();
    expect(screen.queryByText('تغییر اسپرد، کارمزد یا قیمت دستی')).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'تأیید و اجرا' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'تأیید و اجرا' }));
    await waitFor(() => expect(posts[0]?.path).toBe(`/v1/staff/approvals/${ID(80)}/approve`));
  });
});

describe('the switch in the settings', () => {
  function openCard(twoPerson: Record<string, unknown>, answer: (p: Post) => [number, unknown]): { posts: Post[]; flashes: string[] } {
    const posts: Post[] = [];
    const flashes: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method !== 'POST') return Response.json({ twoPerson });
        const p = { path: new URL(url).pathname, body: JSON.parse(String(init.body)) as Record<string, unknown>, key: new Headers(init.headers).get('Idempotency-Key') };
        posts.push(p);
        const [status, body] = answer(p);
        return Response.json(body, { status });
      }),
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TwoPersonCard onFlash={(m) => flashes.push(m)} />
      </QueryClientProvider>,
    );
    return { posts, flashes };
  }

  it('turning it off needs a six-digit code; a wrong one is explained and cleared', async () => {
    let wrong = true;
    const { posts, flashes } = openCard({ required: true, changedAt: null, changedByName: null, canChange: true }, () =>
      wrong ? [403, { code: 'OTP_INVALID', message: 'x' }] : [200, { twoPerson: { required: false } }],
    );
    const knob = (await screen.findByRole('switch', { name: 'تأیید نفر دوم' })) as HTMLInputElement;
    expect(knob.checked).toBe(true);
    fireEvent.click(knob);
    const dialog = await screen.findByRole('alertdialog');
    expect(off('خاموش کن', dialog)).toBe(true);
    const code = within(dialog).getByLabelText('کد تأیید دومرحله‌ای') as HTMLInputElement;
    fireEvent.change(code, { target: { value: '۱۲۳۴۵۶' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'خاموش کن' }));
    expect(await within(dialog).findByText(/کد برنامه تأیید دومرحله‌ای درست نیست/)).toBeTruthy();
    expect(code.value).toBe('');
    wrong = false;
    fireEvent.change(code, { target: { value: '654321' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'خاموش کن' }));
    await waitFor(() => expect(flashes).toEqual(['تأیید دونفره خاموش شد']));
    expect(posts.map((p) => p.body)).toEqual([{ required: false, totp: '123456' }, { required: false, totp: '654321' }]);
    expect(posts[0]!.key).not.toBe(posts[1]!.key);
  });

  it('turning it on asks only for a confirmation; others see it and cannot move it', async () => {
    const { posts } = openCard({ required: false, changedAt: NOW, changedByName: 'الهام رستمی', canChange: true }, () => [200, { twoPerson: { required: true } }]);
    expect(await screen.findByText(/آخرین تغییر: الهام رستمی/)).toBeTruthy();
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'روشن کن' }));
    await waitFor(() => expect(posts[0]?.body).toEqual({ required: true }));
    cleanup();
    openCard({ required: true, changedAt: null, changedByName: null, canChange: false }, () => [200, {}]);
    expect(((await screen.findByRole('switch')) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('فقط مدیر کل می‌تواند این را تغییر دهد.')).toBeTruthy();
  });
});
