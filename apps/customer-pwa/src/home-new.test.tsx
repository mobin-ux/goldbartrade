import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { createAppRouter } from './router.js';

const ID = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f${String(n).padStart(4, '0')}`;
const AT = '2026-12-01T10:00:00.000Z';

const wallet = (irr: string, goldMg = '0', coins = '0') => ({
  wallet: {
    irr: { available: irr, reservedWithdrawal: '0', reservedOrder: '0', pendingDeposits: '0' },
    goldMg: { available: goldMg, reserved: '0' },
    coins: { available: coins, reserved: '0' },
  },
});
const profile = (level: string) => ({
  profile: {
    customerId: ID(1),
    mobileMasked: '0912***6789',
    level,
    firstName: 'علی',
    lastName: 'محمدی',
    nationalIdMasked: '001****678',
    status: 'ACTIVE',
  },
});
const bank = (status: string) => ({
  id: ID(11),
  kind: 'CARD',
  masked: '6104-33**-****-4218',
  bankCode: '012',
  holderName: null,
  status,
  createdAt: AT,
});
const deposit = (state: string) => ({
  id: ID(21),
  amountIrr: '100000000',
  amountToman: '10000000',
  state,
  trackingNumber: '123456',
  bankCode: '012',
  paidAt: AT,
  sourceCardMasked: '6104-33**-****-4218',
  cardCheck: 'PASS',
  statementCheck: 'PENDING',
  rejectReason: null,
  refundToMasked: null,
  createdAt: AT,
  decidedAt: null,
});
const PRICES = {
  prices: [
    { instrument: 'GOLD_750', side: 'BUY', priceToman: '24841000', change24hToman: null, publishedAt: AT, stale: false },
    { instrument: 'EMAMI_COIN', side: 'BUY', priceToman: '254600000', change24hToman: null, publishedAt: AT, stale: false },
  ],
};

function stubApi(routes: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = new URL(url).pathname;
      if (path === '/health') return Response.json({ status: 'ok', service: 'api', version: '0', time: AT });
      if (path in routes) return Response.json(routes[path]);
      // Slice 6c: home and the buy screen read the customer's settings (defaults here).
      if (path === '/v1/preferences') return Response.json({ preferences: { notifyTransactions: true, notifyPriceAlerts: true, notifyNews: true, hideBalances: false, buyUnit: 'TOMAN' } });
      // Slice 6d: no staff message is on the home screen unless a test puts one there.
      if (path === '/v1/broadcasts/banner') return Response.json({ banner: null });
      return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
    }),
  );
}

function openHome(routes: Record<string, unknown>) {
  stubApi({
    '/v1/prices': PRICES,
    '/v1/notifications': { unread: 0, notifications: [] },
    ...routes,
  });
  const router = createAppRouter(createMemoryHistory({ initialEntries: ['/'] }));
  render(<App router={router} />);
  return router;
}

describe('home before the first deposit (HomeNew board)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows ۰ without ≈, the note, and the three steps with one done', async () => {
    const router = openHome({
      '/v1/wallet': wallet('0'),
      '/v1/profile': profile('L1'),
      '/v1/bank-accounts': { instruments: [] },
      '/v1/deposits': { deposits: [] },
    });
    const start = await screen.findByRole('region', { name: 'شروع کنید' });
    expect(within(start).getByText('۱ از ۳')).toBeTruthy();
    expect(within(start).getByText('تأیید شد')).toBeTruthy();
    expect(within(start).getByText('برای واریز و برداشت')).toBeTruthy();
    expect(within(start).getByText('کیف پول را شارژ کنید تا طلا بخرید')).toBeTruthy();
    // Identity is done, so it is not a link; the other two are.
    expect(within(start).queryByRole('button', { name: /احراز هویت/ })).toBeNull();

    expect(screen.getByText('پس از اولین واریز، دارایی شما اینجا نمایش داده می‌شود.')).toBeTruthy();
    expect(document.querySelector('.sg-portfolio__approx')).toBeNull();
    expect(document.querySelector('.sg-portfolio__total-value')?.textContent).toBe('۰');

    fireEvent.click(within(start).getByRole('button', { name: /افزودن حساب بانکی/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/bank-accounts/add'));
  });

  it('says a bank account and a deposit are under review, and opens that deposit', async () => {
    const router = openHome({
      '/v1/wallet': wallet('0'),
      '/v1/profile': profile('L0'),
      '/v1/bank-accounts': { instruments: [bank('PENDING')] },
      '/v1/deposits': { deposits: [deposit('UNDER_REVIEW')] },
    });
    const start = await screen.findByRole('region', { name: 'شروع کنید' });
    expect(within(start).getByText('۰ از ۳')).toBeTruthy();
    expect(within(start).getByText('نام و کد ملی برای خرید و فروش طلا')).toBeTruthy();
    expect(within(start).getAllByText('در حال بررسی')).toHaveLength(2);
    fireEvent.click(within(start).getByRole('button', { name: /اولین واریز/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/deposit/${ID(21)}`));
  });

  it('hides the steps and the note once all three are done; cash alone is exact, gold makes it ≈', async () => {
    openHome({
      '/v1/wallet': wallet('1000000000'),
      '/v1/profile': profile('L2'),
      '/v1/bank-accounts': { instruments: [bank('VERIFIED')] },
      '/v1/deposits': { deposits: [deposit('APPROVED')] },
    });
    await screen.findByText('۱۰۰٬۰۰۰٬۰۰۰', { selector: '.sg-portfolio__total-value' });
    await screen.findByRole('region', { name: 'قیمت خرید' });
    expect(screen.queryByRole('region', { name: 'شروع کنید' })).toBeNull();
    expect(screen.queryByText('پس از اولین واریز، دارایی شما اینجا نمایش داده می‌شود.')).toBeNull();
    expect(document.querySelector('.sg-portfolio__approx')).toBeNull();
    cleanup();
    vi.unstubAllGlobals();

    openHome({
      '/v1/wallet': wallet('0', '1000'),
      '/v1/profile': profile('L2'),
      '/v1/bank-accounts': { instruments: [bank('VERIFIED')] },
      '/v1/deposits': { deposits: [] },
    });
    // Gold held counts as past the first deposit even when the deposit list shows none.
    await screen.findByText('۲۴٬۸۴۱٬۰۰۰', { selector: '.sg-portfolio__total-value' });
    expect(document.querySelector('.sg-portfolio__approx')).not.toBeNull();
    await screen.findByRole('region', { name: 'قیمت خرید' });
    expect(screen.queryByRole('region', { name: 'شروع کنید' })).toBeNull();
  });
});

describe('home prices that are not live', () => {
  const [gold, coin] = PRICES.prices as [(typeof PRICES.prices)[number], (typeof PRICES.prices)[number]];
  const tiles = async () => {
    const strip = await screen.findByRole('region', { name: 'قیمت خرید' });
    return within(strip).getAllByRole('button') as HTMLButtonElement[];
  };

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('keeps the tile of an instrument without a price, and does not open it', async () => {
    openHome({ '/v1/wallet': wallet('0'), '/v1/prices': { prices: [gold] } });
    const [first, second] = await tiles();
    expect(first!.textContent).toContain('۲۴٬۸۴۱٬۰۰۰');
    expect(second!.textContent).toBe('سکه امامی—قیمت اعلام نشده');
    expect(second!.disabled).toBe(true);
  });

  it('keeps both tiles when there is no price at all', async () => {
    openHome({ '/v1/wallet': wallet('0'), '/v1/prices': { prices: [] } });
    expect((await tiles()).map((b) => b.textContent)).toEqual(['طلای ۱۸ عیار—قیمت اعلام نشده', 'سکه امامی—قیمت اعلام نشده']);
    expect(screen.queryByText(/به‌روز /)).toBeNull();
  });

  it('puts the outdated note in place of the unit and the change', async () => {
    openHome({ '/v1/wallet': wallet('0'), '/v1/prices': { prices: [{ ...gold, change24hToman: '202000', stale: true }, coin] } });
    const [first, second] = await tiles();
    expect(first!.textContent).toBe('طلای ۱۸ عیار۲۴٬۸۴۱٬۰۰۰در حال به‌روزرسانی');
    expect(second!.textContent).toContain('تومان، هر عدد');
  });
});
