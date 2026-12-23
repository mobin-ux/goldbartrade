import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { createAppRouter } from './router.js';

/* PriceDetail.dc.html, PriceCoin.dc.html and PriceAlert.dc.html. */

const ID = (n: number) => `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f${String(n).padStart(4, '0')}`;
const AT = '2026-12-01T10:00:00.000Z';

const price = (instrument: string, priceToman: string, change24hToman: string | null) => ({
  instrument,
  side: 'BUY',
  priceToman,
  change24hToman,
  publishedAt: AT,
  stale: false,
});
const terms = (instrument: string, priceToman: string) => ({
  terms: {
    instrument,
    side: 'BUY',
    priceToman,
    feePpm: '5000',
    minQuantity: instrument === 'GOLD_750' ? '100' : '1',
    minNotionalToman: '100000',
    quoteValiditySeconds: 30,
    reviewWindowSeconds: 120,
    stale: false,
    now: AT,
  },
});
const history = (instrument: string, range: string, prices: string[]) => ({
  history: {
    instrument,
    range,
    points: prices.map((p, i) => ({ at: new Date(Date.parse(AT) - (prices.length - 1 - i) * 1_800_000).toISOString(), priceToman: p })),
  },
});
const alert = (n: number, instrument: string, direction: string, targetToman: string, active = true) => ({
  id: ID(n),
  instrument,
  direction,
  targetToman,
  active,
  createdAt: AT,
  triggeredAt: null,
  triggeredPriceToman: null,
});

interface Call {
  method: string;
  path: string;
  search: string;
  body: unknown;
  key: string | null;
}

type Reply = ((call: Call) => [number, unknown]) | Record<string, unknown> | readonly unknown[];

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
        search: u.search,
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
      // Slice 6c: home and the buy screen read the customer's settings (defaults here).
      if (call.path === '/v1/preferences') return Response.json({ preferences: { notifyTransactions: true, notifyPriceAlerts: true, notifyNews: true, hideBalances: false, buyUnit: 'TOMAN' } });
      // Slice 6d: no staff message is on the home screen unless a test puts one there.
      if (call.path === '/v1/broadcasts/banner') return Response.json({ banner: null });
      return Response.json({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401 });
    }),
  );
  return calls;
}

const BASE = {
  '/v1/prices': { prices: [price('GOLD_750', '24841000', '202000'), price('EMAMI_COIN', '254600000', '-792000')] },
  '/v1/prices/GOLD_750': { price: price('GOLD_750', '24841000', '202000') },
  '/v1/prices/EMAMI_COIN': { price: price('EMAMI_COIN', '254600000', '-792000') },
  '/v1/notifications': { unread: 0, notifications: [] },
  '/v1/wallet': {
    wallet: {
      irr: { available: '0', reservedWithdrawal: '0', reservedOrder: '0', pendingDeposits: '0' },
      goldMg: { available: '0', reserved: '0' },
      coins: { available: '0', reserved: '0' },
    },
  },
  '/v1/quotes/terms': (c: Call): [number, unknown] =>
    c.search.includes('EMAMI_COIN') ? [200, terms('EMAMI_COIN', '254600000')] : [200, terms('GOLD_750', '24841000')],
  '/v1/prices/GOLD_750/history': (c: Call): [number, unknown] => {
    const range = new URLSearchParams(c.search).get('range') ?? 'day';
    return [200, history('GOLD_750', range, range === 'week' ? ['24000000', '24900000', '24841000'] : ['24639000', '24870000', '24841000'])];
  },
  '/v1/prices/EMAMI_COIN/history': (): [number, unknown] => [200, history('EMAMI_COIN', 'day', ['255392000', '254600000'])],
};

function open(path: string, routes: Record<string, Reply> = {}) {
  const calls = stubApi({ ...BASE, ...routes });
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<App router={router} />);
  return { router, calls };
}

describe('price pages', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('opens from the home tile and shows the price, the 24h change and grams for each sample amount', async () => {
    const { router, calls } = open('/', {
      '/v1/profile': {
        profile: { customerId: ID(1), mobileMasked: '0912***6789', level: 'L1', firstName: 'علی', lastName: 'محمدی', nationalIdMasked: '001****678', status: 'ACTIVE' },
      },
      '/v1/bank-accounts': { instruments: [] },
      '/v1/deposits': { deposits: [] },
    });
    const strip = await screen.findByRole('region', { name: 'قیمت خرید' });
    fireEvent.click(await within(strip).findByRole('button', { name: /طلای ۱۸ عیار/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/prices/gold'));

    await screen.findByText('طلای آب‌شده ۱۸ عیار');
    const hero = screen.getByRole('region', { name: 'قیمت فعلی' });
    expect(await within(hero).findByText('۲۴٬۸۴۱٬۰۰۰')).toBeTruthy();
    expect(within(hero).getByText('۲۰۲٬۰۰۰ تومان گران‌تر از ۲۴ ساعت پیش')).toBeTruthy();

    // 10 million: fee 50,000 Toman, 9,950,000 ÷ 24,841,000 = 0.4005 g, cut to the milligram.
    expect(await screen.findByText('≈ ۰٫۴۰۰')).toBeTruthy();
    expect(screen.getByText('با ۱۰ میلیون تومان می‌خرید')).toBeTruthy();
    expect(screen.getByText('کارمزد ۰٫۵٪ در این عدد حساب شده است. لازم نیست یک گرم کامل بخرید.')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: '۱ میلیون' }));
    expect(screen.getByText('≈ ۰٫۰۴۰')).toBeTruthy();
    expect(screen.getByRole('radio', { name: '۱ میلیون' }).getAttribute('aria-checked')).toBe('true');

    // The figures in the FAQ and the steps come from the trade terms.
    expect(screen.getByText(/^از ۱۰۰٬۰۰۰ تومان\./)).toBeTruthy();
    expect(screen.getByText('سفارش حداکثر ۲ دقیقه بعد با همان قیمت تأیید می‌شود.')).toBeTruthy();
    // No money figure is sent anywhere: the page only reads.
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });

  it('draws the chart per range with the highest and lowest prices', async () => {
    const { calls } = open('/prices/gold');
    expect(await screen.findByText('بیشترین در ۲۴ ساعت')).toBeTruthy();
    expect(screen.getByText('۲۴٬۸۷۰٬۰۰۰')).toBeTruthy();
    expect(screen.getByText('۲۴٬۶۳۹٬۰۰۰')).toBeTruthy();
    expect(screen.getByRole('img', { name: /از ۲۴٬۶۳۹٬۰۰۰ تا ۲۴٬۸۴۱٬۰۰۰ تومان/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: '۱ هفته' }));
    expect(await screen.findByText('بیشترین در یک هفته')).toBeTruthy();
    expect(screen.getByText('۲۴٬۹۰۰٬۰۰۰')).toBeTruthy();
    expect(screen.getByRole('tab', { name: '۱ هفته' }).getAttribute('aria-selected')).toBe('true');
    expect(calls.some((c) => c.path === '/v1/prices/GOLD_750/history' && c.search === '?range=week')).toBe(true);
  });

  it('shows the coin price for one coin with the fee, and its buttons lead to coin trading and alerts', async () => {
    const { router } = open('/prices/coin');
    // 254,600,000 + 0.5% fee (1,273,000)
    expect(await screen.findByText('≈ ۲۵۵٬۸۷۳٬۰۰۰')).toBeTruthy();
    expect(screen.getByText('۷۹۲٬۰۰۰ تومان ارزان‌تر از ۲۴ ساعت پیش')).toBeTruthy();
    expect(screen.getByText('سکه امامی چیست؟')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ساخت هشدار قیمت' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/price-alerts'));
    expect(router.state.location.search).toEqual({ asset: 'coin' });
    // The coin is chosen when the page opens from the coin price.
    const asset = await screen.findByRole('radiogroup', { name: 'دارایی' });
    expect((within(asset).getByRole('radio', { name: 'سکه امامی' }) as HTMLInputElement).checked).toBe(true);
  });
});

describe('price alerts', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('refuses a target the price has already passed without asking the server, then saves a valid one', async () => {
    let alerts = [alert(1, 'GOLD_750', 'ABOVE', '25500000'), alert(2, 'EMAMI_COIN', 'BELOW', '250000000')];
    const { calls } = open('/price-alerts', {
      '/v1/price-alerts': () => [200, { alerts, maxActive: 10 }],
      'POST /v1/price-alerts': (c) => {
        const created = alert(3, 'GOLD_750', 'ABOVE', (c.body as { targetToman: string }).targetToman);
        alerts = [created, ...alerts];
        return [201, { alert: created }];
      },
    });
    expect(await screen.findByText('بالاتر از ۲۵٬۵۰۰٬۰۰۰ تومان')).toBeTruthy();
    expect(screen.getByText('پایین‌تر از ۲۵۰٬۰۰۰٬۰۰۰ تومان')).toBeTruthy();
    expect(await screen.findByText('قیمت فعلی خرید: ۲۴٬۸۴۱٬۰۰۰ تومان')).toBeTruthy();

    const target = screen.getByRole('textbox', { name: 'قیمت هدف' }) as HTMLInputElement;
    fireEvent.click(screen.getByRole('button', { name: 'ثبت هشدار' }));
    expect(await screen.findByText('قیمت هدف را وارد کنید.')).toBeTruthy();

    fireEvent.change(target, { target: { value: '۲۴۰۰۰۰۰۰' } });
    expect(target.value).toBe('۲۴٬۰۰۰٬۰۰۰');
    fireEvent.click(screen.getByRole('button', { name: 'ثبت هشدار' }));
    expect(await screen.findByText('قیمت خرید هم‌اکنون از این عدد بالاتر است.')).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    fireEvent.change(target, { target: { value: '26000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'ثبت هشدار' }));
    expect(await screen.findByText('هشدار ثبت شد. وقتی قیمت برسد خبرتان می‌کنیم.')).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST' && c.path === '/v1/price-alerts');
    expect(post?.body).toEqual({ instrument: 'GOLD_750', direction: 'ABOVE', targetToman: '26000000' });
    expect(post?.key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    expect(await screen.findByText('بالاتر از ۲۶٬۰۰۰٬۰۰۰ تومان')).toBeTruthy();
    expect(screen.getByText('جدید')).toBeTruthy();
    expect(target.value).toBe('');
  });

  it('explains the server refusals and turns an alert off and on', async () => {
    const alerts = [alert(1, 'GOLD_750', 'ABOVE', '25500000')];
    const { calls } = open('/price-alerts', {
      '/v1/price-alerts': () => [200, { alerts, maxActive: 10 }],
      'POST /v1/price-alerts': () => [409, { code: 'LIMIT_EXCEEDED', message: 'x' }],
      [`POST /v1/price-alerts/${ID(1)}/active`]: (c) => {
        alerts[0] = { ...alerts[0]!, active: (c.body as { active: boolean }).active };
        return [200, { alert: alerts[0] }];
      },
    });
    const sw = (await screen.findByRole('switch', { name: 'فعال بودن هشدار طلای آب‌شده، بالاتر از ۲۵٬۵۰۰٬۰۰۰ تومان' })) as HTMLInputElement;
    expect(sw.checked).toBe(true);

    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'شرط هشدار' })).getByRole('radio', { name: 'پایین‌تر آمد از' }));
    await screen.findByText('قیمت فعلی خرید: ۲۴٬۸۴۱٬۰۰۰ تومان');
    fireEvent.change(screen.getByRole('textbox', { name: 'قیمت هدف' }), { target: { value: '20000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'ثبت هشدار' }));
    expect(await screen.findByText('حداکثر ۱۰ هشدار روشن می‌توانید داشته باشید.')).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ instrument: 'GOLD_750', direction: 'BELOW', targetToman: '20000000' });

    fireEvent.click(sw);
    await waitFor(() => expect(sw.checked).toBe(false));
    const toggle = calls.find((c) => c.path === `/v1/price-alerts/${ID(1)}/active`);
    expect(toggle?.body).toEqual({ active: false });
    expect(toggle?.key).toBeTruthy();
  });

  it('a fired alert shows in notifications and opens its price page', async () => {
    const { router } = open('/notifications', {
      '/v1/notifications': {
        unread: 1,
        notifications: [
          {
            id: ID(31),
            kind: 'PRICE_ALERT',
            data: { alertId: ID(1), instrument: 'EMAMI_COIN', direction: 'BELOW', targetToman: '250000000', priceToman: '249000000' },
            readAt: null,
            createdAt: AT,
          },
        ],
      },
      'POST /v1/notifications/read': [200, {}],
    });
    fireEvent.click(await screen.findByRole('button', { name: /قیمت به هدف هشدار شما رسید/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/prices/coin'));
  });

  it('is reachable from the profile', async () => {
    const { router } = open('/account', {
      '/v1/profile': {
        profile: { customerId: ID(1), mobileMasked: '0912***6789', level: 'L1', firstName: 'علی', lastName: 'محمدی', nationalIdMasked: '001****678', status: 'ACTIVE' },
      },
      '/v1/bank-accounts': { instruments: [] },
    });
    fireEvent.click(await screen.findByRole('button', { name: /هشدارهای قیمت/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/price-alerts'));
  });
});
