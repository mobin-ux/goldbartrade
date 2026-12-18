import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { cleanCard, cleanIban, groupByBank } from './pages/bank.js';
import { createAppRouter } from './router.js';

const id = (n: number) => `0190c1d2-e3f4-7a00-8000-${String(n).padStart(12, '0')}`;

interface Call {
  method: string;
  path: string;
  body: unknown;
  key: string | undefined;
}

/** Answers `METHOD /path` from the table; anything else is a 401. */
function stubApi(routes: Record<string, unknown>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const method = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined, key: headers['Idempotency-Key'] });
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: new Date().toISOString() });
      const hit = routes[`${method} ${path}`];
      if (hit !== undefined) return Response.json(hit);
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

const instrument = (n: number, kind: 'CARD' | 'IBAN', masked: string, bankCode: string | null, status = 'VERIFIED') => ({
  id: id(n),
  kind,
  masked,
  bankCode,
  holderName: 'علی محمدی',
  status,
  createdAt: '2026-11-01T08:00:00.000Z',
});
const INSTRUMENTS = [
  instrument(51, 'CARD', '6104-33**-****-4218', '012'),
  instrument(52, 'IBAN', 'IR06-****-****-4218', '012'),
  instrument(53, 'CARD', '6219-86**-****-9031', '056'),
  instrument(54, 'IBAN', 'IR56-****-****-9031', '056'),
  instrument(55, 'CARD', '5022-29**-****-7740', '057', 'PENDING'),
];

const DEPOSIT = {
  id: id(4),
  amountIrr: '100000000',
  amountToman: '10000000',
  state: 'UNDER_REVIEW',
  trackingNumber: '7394018266',
  bankCode: '012',
  paidAt: '2026-11-15T16:05:00.000Z',
  sourceCardMasked: '6104-33**-****-4218',
  cardCheck: 'PASS',
  statementCheck: 'PENDING',
  rejectReason: null,
  refundToMasked: null,
  createdAt: '2026-11-15T16:10:00.000Z',
  decidedAt: null,
};

const WITHDRAWAL = {
  id: id(33),
  amountIrr: '50000000',
  amountToman: '5000000',
  state: 'REQUESTED',
  ibanMasked: 'IR06-****-****-4218',
  ibanBankCode: '012',
  holdReason: null,
  paidTrackingNumber: null,
  payoutBatchId: null,
  createdAt: '2026-11-15T14:50:00.000Z',
  decidedAt: null,
};

const WALLET = {
  wallet: {
    irr: { available: '2864058005', reservedWithdrawal: '0', reservedOrder: '0', pendingDeposits: '0' },
    goldMg: { available: '0', reserved: '0' },
    coins: { available: '0', reserved: '0' },
  },
};

describe('deposit (Deposit / DepositResult / DepositRejected boards)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const depositRoutes = {
    'GET /v1/deposit/info': {
      minToman: '100000',
      accounts: [{ id: id(41), bankCode: '012', bankNameFa: 'بانک ملت', cardNumber: '6104337750218846', iban: 'IR060120000000001234567890', holderName: 'شرکت' }],
    },
    'GET /v1/bank-accounts': { instruments: INSTRUMENTS },
    'POST /v1/deposits': { deposit: DEPOSIT },
    [`GET /v1/deposits/${DEPOSIT.id}`]: { deposit: DEPOSIT },
  };

  it('sends the amount, the chosen card, the Jalali time as an instant and an idempotency key', async () => {
    const calls = stubApi(depositRoutes);
    open('/deposit');
    expect(await screen.findByText('۶۱۰۴ ۳۳۷۷ ۵۰۲۱ ۸۸۴۶')).toBeTruthy();
    expect(screen.getByText('IR۰۶ ۰۱۲۰ ۰۰۰۰ ۰۰۰۰ ۱۲۳۴ ۵۶۷۸ ۹۰')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('مبلغ واریزشده'), { target: { value: '۱۰٬۰۰۰٬۰۰۰' } });
    fireEvent.click(screen.getByRole('radio', { name: /بانک سامان/ }));
    fireEvent.change(screen.getByLabelText('شماره پیگیری بانک'), { target: { value: '۷۳۹۴۰۱۸۲۶۶' } });
    fireEvent.change(screen.getByLabelText('تاریخ و ساعت واریز'), { target: { value: '۱۴۰۵/۰۸/۲۴ ۱۹:۳۵' } });
    fireEvent.click(screen.getByRole('button', { name: 'ثبت درخواست واریز' }));

    expect(await screen.findByText('درخواست واریز ثبت شد')).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST' && c.path === '/v1/deposits');
    expect(post?.body).toEqual({
      amountToman: '10000000',
      sourceCardId: id(53),
      receivingAccountId: id(41),
      trackingNumber: '7394018266',
      paidAt: '2026-11-15T16:05:00.000Z',
    });
    expect(post?.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('refuses an amount under the minimum and an unreadable time without calling the API', async () => {
    const calls = stubApi(depositRoutes);
    open('/deposit');
    fireEvent.change(await screen.findByLabelText('مبلغ واریزشده'), { target: { value: '50000' } });
    fireEvent.change(screen.getByLabelText('تاریخ و ساعت واریز'), { target: { value: 'دیروز' } });
    fireEvent.click(screen.getByRole('button', { name: 'ثبت درخواست واریز' }));
    expect(await screen.findByText('حداقل مبلغ واریز ۱۰۰٬۰۰۰ تومان است.')).toBeTruthy();
    expect(screen.getByText('تاریخ و ساعت را مثل ۱۴۰۵/۰۸/۲۴ ۱۹:۳۵ بنویسید.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('shows a pending deposit as a three-step timeline on the review step', async () => {
    stubApi(depositRoutes);
    open(`/deposit/${DEPOSIT.id}`);
    const timeline = await screen.findByRole('region', { name: 'وضعیت واریز' });
    const current = within(timeline).getAllByRole('listitem').find((li) => li.getAttribute('aria-current') === 'step');
    expect(current?.textContent).toContain('بررسی رسید و تطبیق با بانک');
    expect(screen.getByText('۲۴ آبان، ۱۹:۴۰')).toBeTruthy();
    expect(screen.getByText('۲۴ آبان ۱۴۰۵، ۱۹:۳۵')).toBeTruthy();
    expect(screen.getByText('۱۰٬۰۰۰٬۰۰۰')).toBeTruthy();
  });

  it('shows a rejection with its reason, the review time and the refund note', async () => {
    const rejected = { ...DEPOSIT, state: 'REJECTED', rejectReason: 'CARD_OWNER_MISMATCH', decidedAt: '2026-11-14T06:42:00.000Z' };
    stubApi({ [`GET /v1/deposits/${DEPOSIT.id}`]: { deposit: rejected } });
    open(`/deposit/${DEPOSIT.id}`);
    expect(await screen.findByText('رسید تأیید نشد')).toBeTruthy();
    expect(screen.getByText('نام صاحب کارت واریزکننده با نام شما یکی نیست.')).toBeTruthy();
    expect(screen.getByText('۲۳ آبان ۱۴۰۵، ۱۰:۱۲')).toBeTruthy();
    expect(screen.getByText(/ظرف یک روز کاری به همان حساب برگشت/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ثبت دوباره با کارت خودم' })).toBeTruthy();
  });
});

describe('withdraw (Withdraw / WithdrawStatus boards)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('fills the whole available balance in whole Toman and asks for a code before sending', async () => {
    const calls = stubApi({
      'GET /v1/wallet': WALLET,
      'GET /v1/bank-accounts': { instruments: INSTRUMENTS },
      'POST /v1/withdrawals/otp': { challengeId: id(61), expiresInSeconds: 120, resendAfterSeconds: 60 },
    });
    open('/withdraw');
    fireEvent.click(await screen.findByRole('button', { name: 'همه موجودی' }));
    expect((screen.getByRole('textbox', { name: 'مبلغ برداشت' }) as HTMLInputElement).value).toBe('۲۸۶٬۴۰۵٬۸۰۰');
    expect(screen.getByRole('radio', { name: /بانک ملت/ })).toHaveProperty('checked', true);
    fireEvent.click(screen.getByRole('button', { name: 'ثبت برداشت' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/v1/withdrawals/otp')).toBe(true));
    const otp = calls.find((c) => c.path === '/v1/withdrawals/otp');
    expect(otp?.body).toEqual({ amountToman: '286405800', ibanId: id(52) });
    expect(otp?.key).toBeTruthy();
  });

  it('refuses more than the available balance', async () => {
    const calls = stubApi({ 'GET /v1/wallet': WALLET, 'GET /v1/bank-accounts': { instruments: INSTRUMENTS } });
    open('/withdraw');
    fireEvent.change(await screen.findByRole('textbox', { name: 'مبلغ برداشت' }), { target: { value: '286405801' } });
    expect(screen.getByText('این مبلغ از موجودی قابل برداشت شما بیشتر است.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ثبت برداشت' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('cancels a requested withdrawal after the confirm dialog', async () => {
    const calls = stubApi({
      [`GET /v1/withdrawals/${WITHDRAWAL.id}`]: { withdrawal: WITHDRAWAL },
      [`POST /v1/withdrawals/${WITHDRAWAL.id}/cancel`]: { withdrawal: { ...WITHDRAWAL, state: 'CANCELLED' } },
    });
    open(`/withdrawals/${WITHDRAWAL.id}`);
    expect(await screen.findByText('درخواست برداشت ثبت شد')).toBeTruthy();
    expect(screen.getByText('بررسی و ارسال به بانک')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'لغو درخواست' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'درخواست برداشت لغو شود؟' });
    expect(within(dialog).getByText(/مبلغ ۵٬۰۰۰٬۰۰۰ تومان به کیف پول شما برمی‌گردد/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'لغو برداشت' }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/cancel'))).toBe(true));
    expect(calls.find((c) => c.path.endsWith('/cancel'))?.key).toBeTruthy();
  });
});

describe('bank accounts (BankAccounts / BankAdd / BankRemove boards)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('groups a bank card and IBAN under their bank and marks unverified banks', () => {
    const groups = groupByBank(INSTRUMENTS as Parameters<typeof groupByBank>[0]);
    expect(groups.map((g) => [g.name, g.cards.length, g.ibans.length, g.status])).toEqual([
      ['بانک ملت', 1, 1, 'VERIFIED'],
      ['بانک سامان', 1, 1, 'VERIFIED'],
      ['بانک پاسارگاد', 1, 0, 'PENDING'],
    ]);
  });

  it('cleans what is typed into the card and IBAN boxes', () => {
    expect(cleanCard('۶۱۰۴ ۳۳۷۸-۱۲۳۴ ۴۲۱۸ 99')).toBe('6104337812344218');
    expect(cleanIban('ir06 0120 0000')).toBe('IR0601200000');
    expect(cleanIban('۰۶۰۱۲۰')).toBe('IR060120');
    expect(cleanIban('')).toBe('');
  });

  it('removes every card and IBAN of a bank, each with its own idempotency key', async () => {
    const calls = stubApi({
      'GET /v1/bank-accounts': { instruments: INSTRUMENTS },
      [`DELETE /v1/bank-accounts/${id(53)}`]: {},
      [`DELETE /v1/bank-accounts/${id(54)}`]: {},
    });
    open('/bank-accounts');
    fireEvent.click(await screen.findByRole('button', { name: 'حذف بانک سامان' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'حساب بانک سامان حذف شود؟' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'حذف حساب' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(2));
    const deletes = calls.filter((c) => c.method === 'DELETE');
    expect(deletes.map((c) => c.path)).toEqual([`/v1/bank-accounts/${id(53)}`, `/v1/bank-accounts/${id(54)}`]);
    expect(new Set(deletes.map((c) => c.key)).size).toBe(2);
  });

  it('adds a card and its IBAN as two instruments', async () => {
    const calls = stubApi({
      'POST /v1/bank-accounts': { instrument: instrument(57, 'CARD', '6104-33**-****-4218', '012') },
      'GET /v1/bank-accounts': { instruments: INSTRUMENTS },
    });
    open('/bank-accounts/add');
    fireEvent.change(await screen.findByLabelText('شماره کارت'), { target: { value: '6104337812344218' } });
    expect(screen.getByText('بانک ملت')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('شماره شبا'), { target: { value: 'IR060120000000003378229142' } });
    fireEvent.click(screen.getByRole('button', { name: 'ثبت حساب' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([
      { kind: 'CARD', number: '6104337812344218' },
      { kind: 'IBAN', number: 'IR060120000000003378229142' },
    ]);
  });
});
