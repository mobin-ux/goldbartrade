import {
  depositListResponseSchema,
  publishedPriceListResponseSchema,
  walletResponseSchema,
  withdrawalListResponseSchema,
  type PublishedPriceView,
  type Wallet,
} from '@sharghi/contracts';
import { formatGramsFromMg, formatToman, formatTomanFromRial, t, toPersianDigits } from '@sharghi/i18n';
import { holdingsBreakdownToman, wholePercent } from '@sharghi/money';
import {
  Amount,
  AppBar,
  AssetTotal,
  Button,
  BuyGoldIcon,
  CashCard,
  CoinIcon,
  DeliveryIcon,
  DepositIcon,
  GoldIcon,
  ItemList,
  ItemRow,
  SectionHeader,
  SellGoldIcon,
  Skeleton,
  WalletIcon,
  WithdrawIcon,
  type AssetMixPart,
  type CashCardRow,
} from '@sharghi/ui';
import { useNavigate } from '@tanstack/react-router';
import { useApiQuery } from '../api.js';
import { ErrorState, Screen } from './common.js';

export { TransactionsPage } from './activity.js';

const PENDING_DEPOSIT = new Set(['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT', 'FIRST_APPROVED']);
const OPEN_WITHDRAWAL = new Set(['REQUESTED', 'ON_HOLD', 'READY', 'SECOND_APPROVAL']);

const header = <AppBar variant="large" title={t('wallet.title')} />;

function priceOf(prices: readonly PublishedPriceView[] | undefined, instrument: PublishedPriceView['instrument']) {
  const p = prices?.find((x) => x.instrument === instrument);
  return p ? BigInt(p.priceToman) : null;
}

/** "ترکیب دارایی: ۴۱ درصد تومان، ۵۹ درصد طلا و سکه". */
function mixLabel(cash: bigint, metal: bigint) {
  return `${t('assets.mixLabelBefore')} ${toPersianDigits(cash)} ${t('assets.percentWord')} ${t('assets.mixCash')}، ${toPersianDigits(metal)} ${t('assets.percentWord')} ${t('assets.mixMetal')}`;
}

const useBuyPrices = () =>
  useApiQuery(['prices', 'BUY'], '/v1/prices', publishedPriceListResponseSchema, { refetchInterval: 30_000 });

/** Cash, gold and coins at the published buy prices (OPEN_QUESTIONS UI-1); display only. */
function useValuation(wallet: Wallet) {
  const prices = useBuyPrices();
  const gold = priceOf(prices.data?.prices, 'GOLD_750');
  const coin = priceOf(prices.data?.prices, 'EMAMI_COIN');
  if (gold === null || coin === null) return null;
  return holdingsBreakdownToman({
    cashIrr: BigInt(wallet.irr.available),
    goldMg: BigInt(wallet.goldMg.available),
    coins: BigInt(wallet.coins.available),
    goldTomanPerGram: gold,
    coinTomanPerCoin: coin,
  });
}

function Total({ wallet }: { wallet: Wallet }) {
  const v = useValuation(wallet);
  const cashPct = v ? wholePercent(v.cash, v.total) : null;
  const parts: AssetMixPart[] | null =
    cashPct === null
      ? null
      : [
          {
            id: 'cash',
            tone: 'cash',
            label: t('assets.mixCash'),
            percent: Number(cashPct),
            percentText: `${toPersianDigits(cashPct)}٪`,
          },
          {
            id: 'metal',
            tone: 'gold',
            label: t('assets.mixMetal'),
            percent: Number(100n - cashPct),
            percentText: `${toPersianDigits(100n - cashPct)}٪`,
          },
        ];
  return (
    <AssetTotal
      label={t('assets.totalValue')}
      total={v ? formatToman(v.total) : '—'}
      unit={t('common.toman')}
      mixLabel={cashPct === null ? '' : mixLabel(cashPct, 100n - cashPct)}
      parts={parts}
    />
  );
}

function Cash({ wallet }: { wallet: Wallet }) {
  const navigate = useNavigate();
  const deposits = useApiQuery(['deposits'], '/v1/deposits', depositListResponseSchema);
  const withdrawals = useApiQuery(['withdrawals'], '/v1/withdrawals', withdrawalListResponseSchema);
  const pendingDeposits = (deposits.data?.deposits ?? []).filter((d) => PENDING_DEPOSIT.has(d.state));
  const openWithdrawals = (withdrawals.data?.withdrawals ?? []).filter((w) => OPEN_WITHDRAWAL.has(w.state));
  const amount = (irr: string) => `${formatTomanFromRial(irr)} ${t('common.toman')}`;

  const rows: CashCardRow[] = [];
  if (wallet.irr.pendingDeposits !== '0') {
    const only = pendingDeposits.length === 1 ? pendingDeposits[0] : undefined;
    rows.push({
      id: 'pending-deposit',
      tone: 'warning',
      label: t('wallet.pendingDeposit'),
      amount: amount(wallet.irr.pendingDeposits),
      onPress: () =>
        void navigate(only ? { to: '/deposit/$id', params: { id: only.id } } : { to: '/transactions' }),
    });
  }
  if (wallet.irr.reservedWithdrawal !== '0') {
    const only = openWithdrawals.length === 1 ? openWithdrawals[0] : undefined;
    rows.push({
      id: 'reserved-withdrawal',
      tone: 'neutral',
      label: t('wallet.reservedWithdrawal'),
      amount: amount(wallet.irr.reservedWithdrawal),
      onPress: () =>
        void navigate(only ? { to: '/withdrawals/$id', params: { id: only.id } } : { to: '/transactions' }),
    });
  }

  return (
    <CashCard
      title={t('wallet.cashWallet')}
      icon={<WalletIcon size={20} />}
      link={{ label: t('assets.transactions'), onPress: () => void navigate({ to: '/transactions' }) }}
      availableLabel={t('wallet.available')}
      amount={formatTomanFromRial(wallet.irr.available)}
      unit={t('common.toman')}
      rows={rows}
      {...(wallet.irr.pendingDeposits !== '0' ? { note: t('wallet.pendingNote') } : {})}
      actions={
        <>
          <Button variant="secondary" fullWidth iconStart={<DepositIcon size={18} />} onPress={() => void navigate({ to: '/deposit' })}>
            {t('wallet.deposit')}
          </Button>
          <Button variant="secondary" fullWidth iconStart={<WithdrawIcon size={18} />} onPress={() => void navigate({ to: '/withdraw' })}>
            {t('wallet.withdraw')}
          </Button>
        </>
      }
    />
  );
}

function Metals({ wallet }: { wallet: Wallet }) {
  const navigate = useNavigate();
  const v = useValuation(wallet);
  const estimate = (toman: bigint | undefined) =>
    toman === undefined ? undefined : `≈ ${formatToman(toman)} ${t('common.toman')}`;
  return (
    <div className="assets__metals">
      <section className="assets__metals-list">
        <SectionHeader title={t('assets.metals')} />
        <ItemList variant="inset">
          <ItemRow
            icon={<GoldIcon size={22} />}
            iconTone="gold"
            title={t('wallet.gold')}
            value={<Amount value={formatGramsFromMg(BigInt(wallet.goldMg.available))} unit={t('wallet.gram')} />}
            secondary={estimate(v?.gold)}
            chevron
            onPress={() => void navigate({ to: '/buy/$instrument', params: { instrument: 'gold' } })}
          />
          <ItemRow
            icon={<CoinIcon size={22} />}
            iconTone="gold"
            title={t('wallet.coin')}
            value={<Amount value={toPersianDigits(wallet.coins.available)} unit={t('wallet.piece')} />}
            secondary={estimate(v?.coins)}
            chevron
            onPress={() => void navigate({ to: '/buy/$instrument', params: { instrument: 'coin' } })}
          />
        </ItemList>
      </section>
      <div className="home__grid assets__grid">
        <Button
          variant="buy"
          fullWidth
          iconStart={<BuyGoldIcon size={18} />}
          onPress={() => void navigate({ to: '/buy/$instrument', params: { instrument: 'gold' } })}
        >
          {t('home.buyGold')}
        </Button>
        <Button
          variant="secondary"
          fullWidth
          iconStart={<SellGoldIcon size={18} />}
          onPress={() => void navigate({ to: '/sell/$instrument', params: { instrument: 'gold' } })}
        >
          {t('home.sellGold')}
        </Button>
      </div>
    </div>
  );
}

function DeliveryRow() {
  const navigate = useNavigate();
  return (
    <ItemList variant="inset">
      <ItemRow
        icon={<DeliveryIcon size={22} />}
        iconTone="neutral"
        title={t('assets.delivery')}
        note={t('assets.deliveryNote')}
        chevron
        onPress={() => void navigate({ to: '/delivery' })}
      />
    </ItemList>
  );
}

/** Assets tab (Wallet.dc.html), ending with the physical delivery row (Phase 6b). */
export function WalletPage() {
  const wallet = useApiQuery(['wallet'], '/v1/wallet', walletResponseSchema);
  // Asked for along with the wallet, so the total and its bar do not push the page down a moment later.
  const prices = useBuyPrices();
  if (wallet.isError) {
    return (
      <Screen header={header} gap={20}>
        <ErrorState onRetry={() => void wallet.refetch()} />
      </Screen>
    );
  }
  if (!wallet.data || (prices.isPending && prices.failureCount === 0)) {
    return (
      <Screen header={header} gap={20}>
        <Skeleton height={120} />
        <Skeleton height={300} />
      </Screen>
    );
  }
  const w = wallet.data.wallet;
  return (
    <Screen header={header} gap={20}>
      <Total wallet={w} />
      <Cash wallet={w} />
      <Metals wallet={w} />
      <DeliveryRow />
    </Screen>
  );
}
