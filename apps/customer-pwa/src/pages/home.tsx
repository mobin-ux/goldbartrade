import {
  INSTRUMENT_CODES,
  bankInstrumentListResponseSchema,
  customerPreferencesResponseSchema,
  depositListResponseSchema,
  notificationListResponseSchema,
  profileResponseSchema,
  publishedPriceListResponseSchema,
  walletResponseSchema,
  type PublishedPriceView,
  type Wallet,
} from '@sharghi/contracts';
import {
  formatGramsFromMg,
  formatSignedPercent,
  formatTehranJalali,
  formatToman,
  formatTomanFromRial,
  t,
  toPersianDigits,
} from '@sharghi/i18n';
import { changeHundredthsOfPercent, holdingsEstimateToman } from '@sharghi/money';
import {
  AppBar,
  Brand,
  Button,
  BuyGoldIcon,
  CashStrip,
  CheckIcon,
  ChevronIcon,
  CoinIcon,
  DepositIcon,
  GoldIcon,
  IconButton,
  BellIcon,
  NoticeRow,
  PortfolioCard,
  PriceTile,
  SectionHeader,
  SellGoldIcon,
  Skeleton,
  TapButton,
  WalletIcon,
  WithdrawIcon,
} from '@sharghi/ui';
import { useNavigate } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { useApiQuery, useCustomerStream } from '../api.js';
import { useOnline } from '../online.js';
import { Screen } from './common.js';
import { HomeBanner } from './news.js';

const SLUG = { GOLD_750: 'gold', EMAMI_COIN: 'coin' } as const;
const PENDING_DEPOSIT = new Set([
  'SUBMITTED',
  'UNDER_REVIEW',
  'AWAITING_STATEMENT',
  'FIRST_APPROVED',
]);

function priceOf(
  prices: readonly PublishedPriceView[] | undefined,
  instrument: PublishedPriceView['instrument'],
) {
  return prices?.find((p) => p.instrument === instrument);
}

/** Home header: wordmark and the notifications bell with an unread dot. */
function HomeHeader() {
  const navigate = useNavigate();
  const list = useApiQuery(['notifications'], '/v1/notifications', notificationListResponseSchema);
  const unread = list.data?.unread ?? 0;
  const label =
    unread > 0
      ? `${t('notifications.unreadBefore')} ${toPersianDigits(unread)} ${t('notifications.unreadAfter')}`
      : t('notifications.title');
  return (
    <AppBar
      variant="brand"
      title={<Brand name={t('app.brandName')} accent={t('app.brandAccent')} />}
      end={
        <IconButton
          aria-label={label}
          dot={unread > 0}
          icon={<BellIcon />}
          onPress={() => void navigate({ to: '/notifications' })}
        />
      }
    />
  );
}

/** Anything held or on its way: cash, gold or coins, available or reserved. */
function holdsAnything(w: Wallet): boolean {
  return [
    w.irr.available,
    w.irr.reservedWithdrawal,
    w.irr.reservedOrder,
    w.goldMg.available,
    w.goldMg.reserved,
    w.coins.available,
    w.coins.reserved,
  ].some((v) => BigInt(v) !== 0n);
}

/**
 * Dark hero: ≈ total at the published buy prices (OPEN_QUESTIONS UI-1), then cash, gold and coins.
 * With no gold and no coins the total is the cash itself, so it is shown without ≈; before the first
 * deposit a line says the holdings will appear here (HomeNew.dc.html).
 */
function Holdings({
  wallet,
  prices,
  firstDepositPending,
}: {
  wallet: Wallet;
  prices: readonly PublishedPriceView[] | undefined;
  firstDepositPending: boolean;
}) {
  // Settings "پنهان کردن موجودی‌ها": hidden until tapped. A tap here wins over the setting.
  const prefs = useApiQuery(['preferences'], '/v1/preferences', customerPreferencesResponseSchema);
  const [tapped, setHidden] = useState<boolean | null>(null);
  const hidden = tapped ?? prefs.data?.preferences.hideBalances ?? false;
  const gold = priceOf(prices, 'GOLD_750');
  const coin = priceOf(prices, 'EMAMI_COIN');
  const cashOnly = BigInt(wallet.goldMg.available) === 0n && BigInt(wallet.coins.available) === 0n;
  const total = cashOnly
    ? formatTomanFromRial(wallet.irr.available)
    : gold && coin
      ? formatToman(
          holdingsEstimateToman({
            cashIrr: BigInt(wallet.irr.available),
            goldMg: BigInt(wallet.goldMg.available),
            coins: BigInt(wallet.coins.available),
            goldTomanPerGram: BigInt(gold.priceToman),
            coinTomanPerCoin: BigInt(coin.priceToman),
          }),
        )
      : '—';
  return (
    <PortfolioCard
      title={t('home.totalValue')}
      total={total}
      unit={t('common.toman')}
      approximate={!cashOnly}
      note={firstDepositPending ? t('home.firstDepositNote') : undefined}
      hidden={hidden}
      onToggleHidden={() => setHidden(!hidden)}
      toggleLabels={[t('home.hideBalances'), t('home.showBalances')]}
      hiddenLabel={t('home.hiddenAmount')}
      rows={[
        {
          id: 'cash',
          tone: 'cash',
          icon: <WalletIcon size={18} />,
          label: t('wallet.cashWallet'),
          value: formatTomanFromRial(wallet.irr.available),
          unit: t('common.toman'),
        },
        {
          id: 'gold',
          tone: 'gold',
          icon: <GoldIcon size={18} />,
          label: t('home.gold'),
          value: formatGramsFromMg(BigInt(wallet.goldMg.available)),
          unit: t('wallet.gram'),
        },
        {
          id: 'coin',
          tone: 'gold',
          icon: <CoinIcon size={18} />,
          label: t('wallet.coin'),
          value: toPersianDigits(wallet.coins.available),
          unit: t('wallet.piece'),
        },
      ]}
    />
  );
}

/** One row for deposits under review: the newest one, or the pending total when there are several. */
function PendingDeposit() {
  const navigate = useNavigate();
  const deposits = useApiQuery(['deposits'], '/v1/deposits', depositListResponseSchema);
  const pending = (deposits.data?.deposits ?? []).filter((d) => PENDING_DEPOSIT.has(d.state));
  if (pending.length === 0) return null;
  const sumIrr = pending.reduce((acc, d) => acc + BigInt(d.amountIrr), 0n);
  const first = pending[0]!;
  return (
    <NoticeRow
      tone="warning"
      onPress={() =>
        void navigate(
          pending.length === 1
            ? { to: '/deposit/$id', params: { id: first.id } }
            : { to: '/transactions' },
        )
      }
    >
      {`${t('home.depositPendingBefore')} ${formatTomanFromRial(sumIrr)} ${t('home.depositPendingAfter')}`}
    </NoticeRow>
  );
}

interface StartStep {
  id: string;
  title: string;
  done: boolean;
  sub: string;
  onPress: () => void;
}

/** One step of "شروع کنید": a ticked circle when done, else its number, a chevron and a link. */
function StartRow({ step, n }: { step: StartStep; n: number }) {
  const body = (mark: ReactNode, end: ReactNode) => (
    <>
      {mark}
      <span className="menu-row__body">
        <span className="start-row__text">
          <span className="menu-row__title">{step.title}</span>
          <span className="start-row__sub">{step.sub}</span>
        </span>
        {end}
      </span>
    </>
  );
  if (step.done) {
    return (
      <div className="menu-row start-row start-row--done">
        {body(
          <span className="start-row__mark start-row__mark--done">
            <CheckIcon size={16} strokeWidth={2.5} />
          </span>,
          null,
        )}
      </div>
    );
  }
  return (
    <TapButton onPress={step.onPress} className="menu-row start-row sg-focusable">
      {body(
        <span className="start-row__mark" aria-hidden="true">
          {toPersianDigits(n)}
        </span>,
        <span className="menu-row__end">
          <ChevronIcon direction="end" size={18} className="menu-row__chevron" />
        </span>,
      )}
    </TapButton>
  );
}

/**
 * HomeNew.dc.html's "شروع کنید": identity, a bank account and the first deposit, shown until all
 * three are done. A step under review says so and opens its own page (OPEN_QUESTIONS MOB-8).
 */
function GettingStarted({ wallet }: { wallet: Wallet }) {
  const navigate = useNavigate();
  const me = useApiQuery(['profile'], '/v1/profile', profileResponseSchema);
  const banks = useApiQuery(['bank-accounts'], '/v1/bank-accounts', bankInstrumentListResponseSchema);
  const deposits = useApiQuery(['deposits'], '/v1/deposits', depositListResponseSchema);
  // Someone new always gets this card, so its place is kept; for the others it may never appear.
  if (!me.data || !banks.data || !deposits.data) return holdsAnything(wallet) || me.isError || banks.isError || deposits.isError ? null : <Skeleton height={240} />;

  const instruments = banks.data.instruments;
  const bankDone = instruments.some((b) => b.status === 'VERIFIED');
  const bankPending = !bankDone && instruments.some((b) => b.status === 'PENDING');
  const list = deposits.data.deposits;
  const depositDone = holdsAnything(wallet) || list.some((d) => d.state === 'APPROVED');
  const pendingDeposit = list.find((d) => PENDING_DEPOSIT.has(d.state));
  const kycDone = me.data.profile.level !== 'L0';

  const steps: StartStep[] = [
    {
      id: 'kyc',
      title: t('home.start.kyc'),
      done: kycDone,
      sub: kycDone ? t('home.start.done') : t('home.start.kycTodo'),
      onPress: () => void navigate({ to: '/kyc' }),
    },
    {
      id: 'bank',
      title: t('home.start.bank'),
      done: bankDone,
      sub: bankDone
        ? t('home.start.done')
        : bankPending
          ? t('home.start.pending')
          : t('home.start.bankTodo'),
      onPress: () =>
        void navigate({ to: instruments.length > 0 ? '/bank-accounts' : '/bank-accounts/add' }),
    },
    {
      id: 'deposit',
      title: t('home.start.deposit'),
      done: depositDone,
      sub: depositDone
        ? t('home.start.depositDone')
        : pendingDeposit
          ? t('home.start.pending')
          : t('home.start.depositTodo'),
      onPress: () =>
        void navigate(
          pendingDeposit
            ? { to: '/deposit/$id', params: { id: pendingDeposit.id } }
            : { to: '/deposit' },
        ),
    },
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  return (
    <section className="start" aria-labelledby="home-start-title">
      <div className="start__head">
        <h2 id="home-start-title" className="start__title">
          {t('home.start.title')}
        </h2>
        <span className="start__count">
          {`${toPersianDigits(done)} ${t('home.start.of')} ${toPersianDigits(steps.length)}`}
        </span>
      </div>
      <div className="menu-list">
        {steps.map((step, i) => (
          <StartRow key={step.id} step={step} n={i + 1} />
        ))}
      </div>
    </section>
  );
}

/** Before the first deposit: an empty wallet and no approved deposit yet. `known` once that can be told. */
function useFirstDeposit(wallet: Wallet | undefined): { known: boolean; pending: boolean } {
  const deposits = useApiQuery(['deposits'], '/v1/deposits', depositListResponseSchema);
  // A failed try is not waited for: the balances matter more than the note under them.
  const known = !deposits.isPending || deposits.failureCount > 0;
  if (!wallet || !deposits.data) return { known, pending: false };
  const pending = !holdsAnything(wallet) && !deposits.data.deposits.some((d) => d.state === 'APPROVED');
  return { known, pending };
}

function change(p: PublishedPriceView) {
  if (p.change24hToman === null) return null;
  const h = changeHundredthsOfPercent(BigInt(p.priceToman), BigInt(p.change24hToman));
  if (h === null) return null;
  return { direction: h < 0n ? ('down' as const) : ('up' as const), value: formatSignedPercent(h) };
}

/** Published BUY prices (server figures only), live over SSE. */
export function PriceStrip() {
  const online = useOnline();
  const navigate = useNavigate();
  const prices = useApiQuery(['prices', 'BUY'], '/v1/prices', publishedPriceListResponseSchema, {
    refetchInterval: 30_000,
  });
  useCustomerStream({ price: [['prices', 'BUY']] });
  if (prices.isPending) return <Skeleton height={156} />;
  const list = prices.data?.prices ?? [];
  const latest = list.reduce((a, p) => (p.publishedAt > a ? p.publishedAt : a), '');
  return (
    <section aria-label={t('trade.buyPrice')} className="home__prices">
      <SectionHeader
        title={t('trade.buyPrice')}
        live={latest ? `${t('home.updated')} ${formatTehranJalali(new Date(latest), 'HH:mm')}` : null}
      />
      <div className="home__grid">
        {/* One tile per instrument, always: a missing or outdated price must not move the layout. */}
        {INSTRUMENT_CODES.map((instrument) => {
          const p = list.find((x) => x.instrument === instrument);
          // a failed refresh leaves the last prices on screen, but they are no longer live
          const status =
            prices.isError || p?.stale || (p && !online) ? t('home.priceUpdating') : p ? undefined : t('home.noPrice');
          return (
            <PriceTile
              key={instrument}
              icon={instrument === 'GOLD_750' ? <GoldIcon size={18} /> : <CoinIcon size={18} />}
              name={t(`instrument.${instrument}`)}
              price={p ? formatToman(BigInt(p.priceToman)) : null}
              unit={instrument === 'GOLD_750' ? t('home.perGram') : t('home.perCoin')}
              change={p ? change(p) : null}
              status={status}
              onPress={
                p
                  ? () =>
                      void navigate({
                        to: '/prices/$instrument',
                        params: { instrument: SLUG[instrument] },
                      })
                  : undefined
              }
            />
          );
        })}
      </div>
    </section>
  );
}

export function Home() {
  const navigate = useNavigate();
  const wallet = useApiQuery(['wallet'], '/v1/wallet', walletResponseSchema);
  const prices = useApiQuery(['prices', 'BUY'], '/v1/prices', publishedPriceListResponseSchema, {
    refetchInterval: 30_000,
  });
  const firstDeposit = useFirstDeposit(wallet.data?.wallet);
  return (
    <Screen header={<HomeHeader />} gap={24}>
      {/* Shown together with the row for a deposit under review, so nothing moves down after it. */}
      {wallet.data && firstDeposit.known ? (
        <Holdings
          wallet={wallet.data.wallet}
          prices={prices.data?.prices}
          firstDepositPending={firstDeposit.pending}
        />
      ) : (
        <Skeleton height={248} />
      )}
      <HomeBanner />
      <PendingDeposit />
      <div className="home__actions">
        <div className="home__grid">
          <Button
            variant="buy"
            size="lg"
            fullWidth
            iconStart={<BuyGoldIcon size={18} />}
            onPress={() =>
              void navigate({ to: '/buy/$instrument', params: { instrument: 'gold' } })
            }
          >
            {t('home.buyGold')}
          </Button>
          <Button
            variant="secondary"
            size="lg"
            fullWidth
            iconStart={<SellGoldIcon size={18} />}
            onPress={() =>
              void navigate({ to: '/sell/$instrument', params: { instrument: 'gold' } })
            }
          >
            {t('home.sellGold')}
          </Button>
        </div>
        <CashStrip
          label={t('wallet.cashWallet')}
          icon={<WalletIcon size={18} />}
          actions={[
            {
              id: 'deposit',
              label: t('wallet.deposit'),
              icon: <DepositIcon size={16} />,
              onPress: () => void navigate({ to: '/deposit' }),
            },
            {
              id: 'withdraw',
              label: t('wallet.withdraw'),
              icon: <WithdrawIcon size={16} />,
              onPress: () => void navigate({ to: '/withdraw' }),
            },
          ]}
        />
      </div>
      {wallet.data ? <GettingStarted wallet={wallet.data.wallet} /> : null}
      <PriceStrip />
    </Screen>
  );
}
