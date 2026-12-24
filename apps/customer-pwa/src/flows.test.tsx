import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { session } from './api.js';
import { clearDrafts } from './drafts.js';
import { motionBetween } from './nav.js';
import { copyText } from './pages/common.js';
import { createAppRouter } from './router.js';

/* How the screens follow each other: what "back" does, what is kept, what is said when something fails. */

const id = (n: number) => `0190c1d2-e3f4-7a00-8000-${String(n).padStart(12, '0')}`;
const NOW = new Date().toISOString();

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
const CARD = { id: id(51), kind: 'CARD', masked: '6104-33**-****-4218', bankCode: '012', holderName: 'علی محمدی', status: 'VERIFIED', createdAt: NOW };
const price = (instrument: string, priceToman: string) => ({ instrument, side: 'BUY', priceToman, change24hToman: null, publishedAt: NOW, stale: false });
const quote = () => ({
  id: id(1),
  humanCode: 'Q-0C1D2E3F0001',
  instrument: 'GOLD_750',
  side: 'BUY',
  inputMode: 'TOMAN',
  status: 'ISSUED',
  priceToman: '24841000',
  feePpm: '5000',
  quantity: '400',
  notionalIrr: '99500000',
  feeIrr: '500000',
  feeToman: '50000',
  totalIrr: '100000000',
  expiresAt: new Date(Date.now() + 30_000).toISOString(),
  createdAt: NOW,
  now: new Date().toISOString(),
});

const SIGNED_IN: Record<string, unknown> = {
  'GET /v1/wallet': {
    wallet: {
      irr: { available: '2864058005', reservedWithdrawal: '0', reservedOrder: '0', pendingDeposits: '0' },
      goldMg: { available: '6200', reserved: '0' },
      coins: { available: '1', reserved: '0' },
    },
  },
  'GET /v1/prices': { prices: [price('GOLD_750', '24841000'), price('EMAMI_COIN', '254600000')] },
  'GET /v1/market/status': { market: { open: true, closedReason: null, closesAt: null, nextOpenAt: null, messageFa: null, extraSpreadPpm: null, orderCapMg: null, disabledSides: [], now: NOW } },
  'GET /v1/quotes/terms': { terms: { instrument: 'GOLD_750', side: 'BUY', priceToman: '24841000', feePpm: '5000', minQuantity: '100', minNotionalToman: '100000', quoteValiditySeconds: 30, reviewWindowSeconds: 120, stale: false, now: NOW } },
  'GET /v1/deposit/info': { minToman: '100000', accounts: [{ id: id(41), bankCode: '012', bankNameFa: 'بانک ملت', cardNumber: '6104337750218846', iban: 'IR060120000000001234567890', holderName: 'شرکت' }] },
  'GET /v1/bank-accounts': { instruments: [CARD] },
  'GET /v1/deposits': { deposits: [DEPOSIT] },
  'POST /v1/deposits': { deposit: DEPOSIT },
  [`GET /v1/deposits/${DEPOSIT.id}`]: { deposit: DEPOSIT },
  'GET /v1/profile': { profile: { customerId: id(9), mobileMasked: '0912***6789', level: 'L1', firstName: 'علی', lastName: 'محمدی', nationalIdMasked: '001****678', status: 'ACTIVE' } },
  'GET /v1/orders': { orders: [] },
  'GET /v1/withdrawals': { withdrawals: [] },
  'GET /v1/wallet/adjustments': { adjustments: [] },
  'GET /v1/notifications': { notifications: [], unread: 0 },
  'GET /v1/preferences': { preferences: { notifyTransactions: true, notifyPriceAlerts: true, notifyNews: true, hideBalances: false, buyUnit: 'TOMAN' } },
  'GET /v1/broadcasts/banner': { banner: null },
  'POST /v1/quotes': { quote: quote() },
};

function stubApi(routes: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: NOW });
      const hit = routes[`${init?.method ?? 'GET'} ${path}`];
      if (hit instanceof Promise) return hit;
      return hit === undefined ? Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 }) : Response.json(hit);
    }),
  );
}

function open(...entries: string[]) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: entries, initialIndex: entries.length - 1 }));
  render(<App router={router} />);
  const at = (path: string) => waitFor(() => expect(router.state.location.pathname).toBe(path));
  return { router, at, back: () => act(() => router.history.back()) };
}

const tab = async (name: string) => within(await screen.findByRole('navigation')).getByRole('button', { name });

beforeEach(() => {
  session.end();
  clearDrafts();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('back and the tabs', () => {
  it('from any tab, back leads home however many tabs were visited', async () => {
    stubApi(SIGNED_IN);
    const { at, back } = open('/');
    fireEvent.click(await tab('دارایی‌ها'));
    await at('/assets');
    fireEvent.click(await tab('تراکنش‌ها'));
    await at('/transactions');
    back();
    await at('/');
  });

  it('closing the trade menu returns to the tab it was opened from, and back does not reopen it', async () => {
    stubApi(SIGNED_IN);
    const { at, back } = open('/', '/assets');
    await screen.findByText('۲۸۶٬۴۰۵٬۸۰۰');
    fireEvent.click(await tab('معامله'));
    await at('/trade');
    fireEvent.click(await screen.findByRole('button', { name: 'بستن' }));
    await at('/assets');
    fireEvent.click(await tab('معامله'));
    await at('/trade');
    fireEvent.click(await screen.findByRole('button', { name: /خرید طلای/ }));
    await at('/buy/gold');
    back();
    await at('/assets');
  });

  it('keeps the chosen filter of the transactions after opening one', async () => {
    stubApi(SIGNED_IN);
    const { at, back } = open('/transactions');
    fireEvent.click(await screen.findByRole('radio', { name: 'واریز' }));
    await waitFor(() => expect((screen.getByRole('radio', { name: 'واریز' }) as HTMLInputElement).checked).toBe(true));
    fireEvent.click(screen.getByText('واریز تومان'));
    await at(`/deposit/${DEPOSIT.id}`);
    back();
    await at('/transactions');
    expect(((await screen.findByRole('radio', { name: 'واریز' })) as HTMLInputElement).checked).toBe(true);
  });
});

describe('deposit', () => {
  it('back from a sent deposit skips the form, so it is not sent twice', async () => {
    stubApi(SIGNED_IN);
    const { at, back } = open('/assets', '/deposit');
    fireEvent.change(await screen.findByLabelText('مبلغ واریزشده'), { target: { value: '10000000' } });
    fireEvent.change(screen.getByLabelText('شماره پیگیری بانک'), { target: { value: '7394018266' } });
    fireEvent.click(screen.getByRole('button', { name: 'ثبت درخواست واریز' }));
    await at(`/deposit/${DEPOSIT.id}`);
    back();
    await at('/assets');
  });

  it('a purchase that is short fills the deposit in with the missing amount', async () => {
    stubApi(SIGNED_IN);
    const { at, back } = open('/buy/gold');
    const amount = await screen.findByLabelText('مبلغ خرید');
    await screen.findByText('۲۴٬۸۴۱٬۰۰۰');
    fireEvent.change(amount, { target: { value: '300000000' } });
    // 3,000,000,000 − 2,864,058,005 Rial: the half Toman is rounded up, or the deposit would not cover it
    await screen.findByText('برای این خرید ۱۳٬۵۹۴٬۲۰۰ تومان کم دارید.');
    fireEvent.click(screen.getByRole('button', { name: 'واریز تومان' }));
    await at('/deposit');
    expect(((await screen.findByLabelText('مبلغ واریزشده')) as HTMLInputElement).value).toBe('۱۳٬۵۹۴٬۲۰۰');
    back();
    await at('/buy/gold');
  });

  it('keeps what was typed while a card is added', async () => {
    stubApi(SIGNED_IN);
    const { at, back } = open('/deposit');
    fireEvent.change(await screen.findByLabelText('مبلغ واریزشده'), { target: { value: '5000000' } });
    fireEvent.change(screen.getByLabelText('شماره پیگیری بانک'), { target: { value: '1234567' } });
    fireEvent.click(screen.getByRole('button', { name: 'افزودن کارت' }));
    await at('/bank-accounts/add');
    back();
    await at('/deposit');
    expect(((await screen.findByLabelText('مبلغ واریزشده')) as HTMLInputElement).value).toBe('۵٬۰۰۰٬۰۰۰');
    expect((screen.getByLabelText('شماره پیگیری بانک') as HTMLInputElement).value).toBe('1234567');
  });
});

describe('sign-in', () => {
  it('returns to the screen that asked for it, and back does not show the form again', async () => {
    const routes: Record<string, unknown> = { 'POST /v1/auth/otp/request': { ok: true, expiresInSeconds: 120, resendAfterSeconds: 90 } };
    stubApi(routes);
    const { router, at } = open('/transactions');
    await at('/login');
    fireEvent.change(await screen.findByLabelText('شماره موبایل'), { target: { value: '09123456789' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'دریافت کد تأیید' }));
    await at('/otp');
    // correcting the number does not start over
    fireEvent.click(await screen.findByRole('button', { name: 'ویرایش شماره موبایل' }));
    await at('/login');
    expect(((await screen.findByLabelText('شماره موبایل')) as HTMLInputElement).value).toBe('09123456789');
    fireEvent.click(screen.getByRole('button', { name: 'دریافت کد تأیید' }));
    await at('/otp');
    Object.assign(routes, SIGNED_IN, { 'POST /v1/auth/otp/verify': { ok: true }, 'GET /v1/kyc': { level: 'L1', tiers: {}, requests: [] } });
    fireEvent.change(await screen.findByLabelText('کد تأیید ۶ رقمی'), { target: { value: '123456' } });
    await at('/transactions');
    act(() => router.history.back());
    await waitFor(() => expect(screen.queryByLabelText('شماره موبایل')).toBeNull());
    await waitFor(() => expect(['/', '/transactions']).toContain(router.state.location.pathname));
  });
});

describe('the terms on the sign-in page', () => {
  const facts = (terms: string | null, privacy: string | null) => ({
    'GET /v1/support/info': { content: { phone: null, hours: null, goldStorage: null, tradingHours: null, terms, privacy } },
  });

  it('can be read before signing in, and coming back finds the form as it was', async () => {
    stubApi(facts('متن قوانین', 'متن حریم خصوصی'));
    const { at, back } = open('/login');
    fireEvent.change(await screen.findByLabelText('شماره موبایل'), { target: { value: '09123456789' } });
    fireEvent.click(await screen.findByRole('link', { name: 'قوانین و مقررات' }));
    await at('/support/terms');
    expect(await screen.findByText('متن قوانین')).toBeTruthy();
    back();
    await at('/login');
    expect(((await screen.findByLabelText('شماره موبایل')) as HTMLInputElement).value).toBe('09123456789');
    // reading is not accepting
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(await screen.findByRole('link', { name: 'حریم خصوصی' }));
    await at('/support/privacy');
    expect(await screen.findByText('متن حریم خصوصی')).toBeTruthy();
    back();
    await at('/login');
    expect(((await screen.findByRole('checkbox')) as HTMLInputElement).checked).toBe(true);
  });

  it('are plain words while the company has not published them', async () => {
    stubApi(facts(null, 'متن حریم خصوصی'));
    open('/login');
    await screen.findByRole('link', { name: 'حریم خصوصی' });
    expect(screen.queryByRole('link', { name: 'قوانین و مقررات' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'قوانین و مقررات و حریم خصوصی شرقی گلد را خوانده‌ام و می‌پذیرم.' })).toBeTruthy();
  });
});

describe('an order on its way', () => {
  it('cannot be closed as if it were cancelled', async () => {
    let answer: (r: Response) => void = () => undefined;
    stubApi({ ...SIGNED_IN, 'POST /v1/orders': new Promise<Response>((r) => (answer = r)) });
    open('/buy/gold');
    const amount = await screen.findByLabelText('مبلغ خرید');
    await screen.findByText('۲۴٬۸۴۱٬۰۰۰');
    fireEvent.change(amount, { target: { value: '10000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'ادامه خرید طلا' }));
    fireEvent.click(await screen.findByRole('button', { name: 'ثبت سفارش خرید' }));
    const sheet = screen.getByRole('dialog');
    await waitFor(() => expect(screen.getByRole('button', { name: 'بستن' }).hasAttribute('disabled')).toBe(true));
    fireEvent.keyDown(sheet, { key: 'Escape' });
    expect(screen.getByText('تأیید خرید')).toBeTruthy();
    answer(Response.json({ code: 'INTERNAL', message: 'x' }, { status: 500 }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'بستن' }).hasAttribute('disabled')).toBe(false));
  });
});

describe('small things', () => {
  it('says "copied" only when it was', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    expect(await copyText('IR06')).toBe(true);
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    expect(await copyText('IR06')).toBe(false);
  });

  it('moves a screen in from the side it comes from', () => {
    const place = (pathname: string, index: number) => ({ pathname, state: { __TSR_index: index } });
    expect(motionBetween(undefined, place('/', 0))).toBe('none');
    expect(motionBetween(place('/', 0), place('/deposit', 1))).toBe('forward');
    expect(motionBetween(place('/deposit', 1), place('/', 0))).toBe('back');
    expect(motionBetween(place('/', 0), place('/assets', 1))).toBe('fade');
    expect(motionBetween(place('/deposit', 1), place('/deposit/x', 1))).toBe('fade');
    expect(motionBetween(place('/', 0), place('/trade', 1))).toBe('none');
    expect(motionBetween(place('/trade', 1), place('/buy/gold', 1))).toBe('forward');
  });
});
