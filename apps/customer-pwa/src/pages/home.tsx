import {
  depositListResponseSchema,
  notificationListResponseSchema,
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
  StatusBadge,
  WalletIcon,
  WithdrawIcon,
} from '@sharghi/ui';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useApiQuery, useCustomerStream } from '../api.js';
import { Screen } from './common.js';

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

/** Dark hero: ≈ total at the published buy prices (OPEN_QUESTIONS UI-1), then cash, gold and coins. */
function Holdings({
  wallet,
  prices,
}: {
  wallet: Wallet;
  prices: readonly PublishedPriceView[] | undefined;
}) {
  const [hidden, setHidden] = useState(false);
  const gold = priceOf(prices, 'GOLD_750');
  const coin = priceOf(prices, 'EMAMI_COIN');
  const total =
    gold && coin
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
      approximate
      hidden={hidden}
      onToggleHidden={() => setHidden((h) => !h)}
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

function change(p: PublishedPriceView) {
  if (p.change24hToman === null) return null;
  const h = changeHundredthsOfPercent(BigInt(p.priceToman), BigInt(p.change24hToman));
  if (h === null) return null;
  return { direction: h < 0n ? ('down' as const) : ('up' as const), value: formatSignedPercent(h) };
}

/** Published BUY prices (server figures only), live over SSE. */
export function PriceStrip() {
  const navigate = useNavigate();
  const prices = useApiQuery(['prices', 'BUY'], '/v1/prices', publishedPriceListResponseSchema, {
    refetchInterval: 30_000,
  });
  useCustomerStream({ price: [['prices', 'BUY']] });
  if (prices.isPending) return <Skeleton height={150} />;
  if (prices.isError || prices.data.prices.length === 0) return null;
  const latest = prices.data.prices.reduce(
    (a, p) => (p.publishedAt > a ? p.publishedAt : a),
    prices.data.prices[0]!.publishedAt,
  );
  return (
    <section aria-label={t('trade.buyPrice')} className="home__prices">
      <SectionHeader
        title={t('trade.buyPrice')}
        live={`${t('home.updated')} ${formatTehranJalali(new Date(latest), 'HH:mm')}`}
      />
      <div className="home__grid">
        {prices.data.prices.map((p) => (
          <PriceTile
            key={p.instrument}
            icon={p.instrument === 'GOLD_750' ? <GoldIcon size={18} /> : <CoinIcon size={18} />}
            name={t(`instrument.${p.instrument}`)}
            price={formatToman(BigInt(p.priceToman))}
            unit={p.instrument === 'GOLD_750' ? t('home.perGram') : t('home.perCoin')}
            change={change(p)}
            extra={
              p.stale ? <StatusBadge tone="warning">{t('trade.priceStale')}</StatusBadge> : null
            }
            onPress={() =>
              void navigate({ to: '/buy/$instrument', params: { instrument: SLUG[p.instrument] } })
            }
          />
        ))}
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
  return (
    <Screen header={<HomeHeader />} gap={24}>
      {wallet.data ? (
        <Holdings wallet={wallet.data.wallet} prices={prices.data?.prices} />
      ) : (
        <Skeleton height={228} />
      )}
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
      <PriceStrip />
    </Screen>
  );
}
