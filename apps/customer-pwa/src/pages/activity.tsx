import {
  depositListResponseSchema,
  orderListResponseSchema,
  orderResponseSchema,
  walletAdjustmentListResponseSchema,
  withdrawalListResponseSchema,
  type DepositView,
  type OrderView,
  type WalletAdjustmentView,
  type WithdrawalView,
} from '@sharghi/contracts';
import {
  bankNameFa,
  cardBankCode,
  formatDateTimeLine,
  formatDayLabel,
  formatGramsFromMg,
  formatMaskedAccount,
  formatTehranJalali,
  formatToman,
  formatTomanFromRial,
  t,
  tDynamic,
  toPersianDigits,
} from '@sharghi/i18n';
import {
  Amount,
  AppBar,
  BuyArrowIcon,
  Button,
  CoinIcon,
  DepositIcon,
  DetailCard,
  DetailCodeRow,
  DetailHero,
  DetailRow,
  FilterChips,
  FlashToast,
  InlineNotice,
  ItemGroup,
  ItemList,
  ItemRow,
  ScreenFooter,
  SellArrowIcon,
  StatusWord,
  WithdrawIcon,
  type StatusWordTone,
} from '@sharghi/ui';
import { useNavigate, useParams, type NavigateOptions } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import { useApiQuery } from '../api.js';
import { useEntryFilter } from '../nav.js';
import { BackHeader, Empty, ErrorState, heldAmount, Loading, Screen, useCopy } from './common.js';

/* ───────── One list of trades, deposits and withdrawals (Transactions.dc.html) ───────── */

export type ActivityKind = 'buy' | 'sell' | 'deposit' | 'withdraw' | 'adjustment';
export const ACTIVITY_FILTERS = ['all', 'buy', 'sell', 'deposit', 'withdraw'] as const;
export type ActivityFilter = (typeof ACTIVITY_FILTERS)[number];

const PLUS = '+';
const MINUS = '–';

interface Entry {
  key: string;
  kind: ActivityKind;
  at: Date;
  icon: ReactNode;
  iconTone: 'gold' | 'cash';
  title: string;
  status: { tone: StatusWordTone; label: string } | null;
  note: string | null;
  value: { text: string; unit: string; muted: boolean };
  secondary: string | null;
  /** Its own page, when it has one. */
  to: NavigateOptions | null;
}

const toman = (irr: string) => `${formatTomanFromRial(irr)} ${t('common.toman')}`;

function quantityText(o: OrderView): { text: string; unit: string } {
  return o.instrument === 'GOLD_750'
    ? { text: formatGramsFromMg(BigInt(o.quantity)), unit: t('wallet.gram') }
    : { text: toPersianDigits(o.quantity), unit: t('wallet.piece') };
}

function orderEntry(o: OrderView): Entry {
  const buy = o.side === 'BUY';
  const qty = quantityText(o);
  const failed = o.status === 'FAILED';
  const pending = o.status === 'PENDING' || o.status === 'UNDER_REVIEW';
  return {
    key: `o-${o.id}`,
    kind: buy ? 'buy' : 'sell',
    at: new Date(o.createdAt),
    icon:
      o.instrument === 'EMAMI_COIN' ? (
        <CoinIcon size={22} />
      ) : buy ? (
        <BuyArrowIcon size={22} />
      ) : (
        <SellArrowIcon size={22} />
      ),
    iconTone: 'gold',
    title: tDynamic(`tx.title.${o.side}.${o.instrument}`),
    status: failed
      ? { tone: 'neutral', label: t('tx.status.notDone') }
      : pending
        ? { tone: 'warning', label: t('tx.status.waiting') }
        : null,
    note: failed ? (buy ? t('tx.note.refundedCash') : t('tx.note.refundedMetal')) : null,
    // A failed buy shows the Toman that came back; a failed sale, the metal that came back.
    value: failed
      ? buy
        ? { text: formatTomanFromRial(o.totalIrr), unit: t('common.toman'), muted: true }
        : { ...qty, muted: true }
      : { text: `${buy ? PLUS : MINUS}${qty.text}`, unit: qty.unit, muted: false },
    secondary: failed ? null : toman(o.totalIrr),
    to: { to: '/orders/$id', params: { id: o.id } },
  };
}

const DEPOSIT_PENDING = new Set(['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT', 'FIRST_APPROVED']);

function depositEntry(d: DepositView): Entry {
  const rejected = d.state === 'REJECTED';
  return {
    key: `d-${d.id}`,
    kind: 'deposit',
    at: new Date(d.createdAt),
    icon: <DepositIcon size={22} />,
    iconTone: 'cash',
    title: t('tx.title.deposit'),
    status: rejected
      ? { tone: 'danger', label: t('tx.status.notApproved') }
      : DEPOSIT_PENDING.has(d.state)
        ? { tone: 'warning', label: t('tx.status.underReview') }
        : null,
    note: rejected
      ? d.rejectReason
        ? tDynamic(`tx.reason.${d.rejectReason}`)
        : null
      : DEPOSIT_PENDING.has(d.state)
        ? t('tx.note.depositPending')
        : null,
    value: rejected
      ? { text: formatTomanFromRial(d.amountIrr), unit: t('common.toman'), muted: true }
      : { text: `${PLUS}${formatTomanFromRial(d.amountIrr)}`, unit: t('common.toman'), muted: false },
    secondary: null,
    to: { to: '/deposit/$id', params: { id: d.id } },
  };
}

const WITHDRAWAL_OPEN = new Set(['REQUESTED', 'ON_HOLD', 'READY', 'SECOND_APPROVAL']);

function withdrawalEntry(w: WithdrawalView): Entry {
  const cancelled = w.state === 'CANCELLED';
  return {
    key: `w-${w.id}`,
    kind: 'withdraw',
    at: new Date(w.createdAt),
    icon: <WithdrawIcon size={22} />,
    iconTone: 'cash',
    title: t('tx.title.withdraw'),
    status:
      w.state === 'RETURNED'
        ? { tone: 'danger', label: t('tx.status.failed') }
        : cancelled
          ? { tone: 'neutral', label: t('tx.status.cancelled') }
          : WITHDRAWAL_OPEN.has(w.state)
            ? { tone: 'warning', label: t('tx.status.waiting') }
            : null,
    note: w.state === 'RETURNED' ? t('tx.note.returned') : cancelled ? t('tx.note.refundedCash') : null,
    value: cancelled
      ? { text: formatTomanFromRial(w.amountIrr), unit: t('common.toman'), muted: true }
      : { text: `${MINUS}${formatTomanFromRial(w.amountIrr)}`, unit: t('common.toman'), muted: false },
    secondary: null,
    to: { to: '/withdrawals/$id', params: { id: w.id } },
  };
}

/** A balance changed by staff: listed under «همه» so the figures in the wallet always add up. */
function adjustmentEntry(a: WalletAdjustmentView): Entry {
  const more = a.direction === 'CREDIT';
  const amount = heldAmount(a.unit, a.amount);
  return {
    key: `a-${a.id}`,
    kind: 'adjustment',
    at: new Date(a.createdAt),
    icon: a.unit === 'EMAMI_PC' ? <CoinIcon size={22} /> : a.unit === 'IRR' ? more ? <DepositIcon size={22} /> : <WithdrawIcon size={22} /> : more ? <BuyArrowIcon size={22} /> : <SellArrowIcon size={22} />,
    iconTone: a.unit === 'IRR' ? 'cash' : 'gold',
    title: t('tx.title.adjustment'),
    status: null,
    note: t('tx.note.adjustment'),
    value: { text: `${more ? PLUS : MINUS}${amount.text}`, unit: amount.unit, muted: false },
    secondary: null,
    to: null,
  };
}

/** Newest first, grouped by Tehran calendar day. */
export function groupByDay(entries: readonly Entry[], now: Date): { title: string; entries: Entry[] }[] {
  const sorted = [...entries].sort((a, b) => b.at.getTime() - a.at.getTime());
  const groups: { title: string; entries: Entry[] }[] = [];
  for (const e of sorted) {
    const title = formatDayLabel(e.at, now);
    const last = groups[groups.length - 1];
    if (last && last.title === title) last.entries.push(e);
    else groups.push({ title, entries: [e] });
  }
  return groups;
}

export function TransactionsPage() {
  const navigate = useNavigate();
  const [kept, setFilter] = useEntryFilter();
  const filter = ACTIVITY_FILTERS.find((f) => f === kept) ?? 'all';
  const orders = useApiQuery(['orders'], '/v1/orders', orderListResponseSchema);
  const deposits = useApiQuery(['deposits'], '/v1/deposits', depositListResponseSchema);
  const withdrawals = useApiQuery(['withdrawals'], '/v1/withdrawals', withdrawalListResponseSchema);
  const adjustments = useApiQuery(['wallet-adjustments'], '/v1/wallet/adjustments', walletAdjustmentListResponseSchema);
  const queries = [orders, deposits, withdrawals, adjustments];
  const header = <AppBar variant="large" title={t('tx.title')} />;

  if (queries.some((q) => q.isPending)) {
    return (
      <Screen header={header}>
        <Loading />
      </Screen>
    );
  }
  if (!orders.data || !deposits.data || !withdrawals.data || !adjustments.data) {
    return (
      <Screen header={header}>
        <ErrorState onRetry={() => queries.forEach((q) => void q.refetch())} />
      </Screen>
    );
  }

  const entries = [
    ...orders.data.orders.map(orderEntry),
    ...deposits.data.deposits.map(depositEntry),
    ...withdrawals.data.withdrawals.map(withdrawalEntry),
    ...adjustments.data.adjustments.map(adjustmentEntry),
  ].filter((e) => filter === 'all' || e.kind === filter);
  const groups = groupByDay(entries, new Date());

  return (
    <Screen header={header}>
      <FilterChips
        label={t('tx.filter')}
        value={filter}
        onChange={setFilter}
        options={ACTIVITY_FILTERS.map((id) => ({ id, label: t(`tx.filter.${id}`) }))}
      />
      {groups.length === 0 ? (
        <Empty />
      ) : (
        <div className="activity__groups">
          {groups.map((g) => (
            <ItemGroup key={g.title} title={g.title}>
              <ItemList>
                {g.entries.map(({ to, ...e }) => (
                  <ItemRow
                    key={e.key}
                    icon={e.icon}
                    iconTone={e.iconTone}
                    title={e.title}
                    meta={
                      <>
                        <span>{formatTehranJalali(e.at, 'HH:mm')}</span>
                        {e.status ? <StatusWord tone={e.status.tone}>{e.status.label}</StatusWord> : null}
                      </>
                    }
                    note={e.note}
                    value={
                      <Amount
                        value={e.value.text}
                        unit={e.value.unit}
                        tone={e.value.muted ? 'muted' : 'primary'}
                        ltr
                      />
                    }
                    secondary={e.secondary}
                    {...(to ? { onPress: () => void navigate(to) } : {})}
                  />
                ))}
              </ItemList>
            </ItemGroup>
          ))}
        </div>
      )}
    </Screen>
  );
}

/* ───────── Detail screens (TxDetail, TxSell, TxCoin, TxDeposit, TxFailed) ───────── */

function useFlash(): [string | null, (message: string) => void] {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (message === null) return;
    const timer = setTimeout(() => setMessage(null), 2200);
    return () => clearTimeout(timer);
  }, [message]);
  return [message, setMessage];
}

function DetailScreen({ footer, children }: { footer?: ReactNode; children: ReactNode }) {
  return (
    <Screen
      header={<BackHeader title={t('tx.detail')} backTo="/transactions" />}
      gap={20}
      {...(footer ? { footer } : {})}
    >
      {children}
    </Screen>
  );
}

function CodeRow({ code }: { code: string }) {
  const [flash, setFlash] = useFlash();
  const copy = useCopy(setFlash);
  return (
    <>
      <DetailCodeRow
        label={t('tx.row.code')}
        code={code}
        copyLabel={t('tx.copyCode')}
        onCopy={() => {
          copy(code, t('tx.copied'));
        }}
      />
      {flash ? <FlashToast>{flash}</FlashToast> : null}
    </>
  );
}

/** "بانک ملت، ۶۱۰۴ ۳۳•• •••• ۴۲۱۸" — the bank's name only when it is known. */
/** "بانک ملت، ۶۱۰۴ ۳۳•• •••• ۴۲۱۸" (the mask written left-to-right). */
export function accountLine(bank: string | null, masked: string | null): ReactNode {
  if (!masked) return '—';
  const mask = <span dir="ltr">{formatMaskedAccount(masked)}</span>;
  return bank ? (
    <>
      {`${bank}، `}
      {mask}
    </>
  ) : (
    mask
  );
}

export function OrderDetailView({ order: o }: { order: OrderView }) {
  const buy = o.side === 'BUY';
  const gold = o.instrument === 'GOLD_750';
  const qty = quantityText(o);
  const status =
    o.status === 'COMPLETED'
      ? { tone: 'success' as const, label: t('tx.status.done') }
      : o.status === 'FAILED'
        ? { tone: 'danger' as const, label: t('tx.status.notDone') }
        : { tone: 'warning' as const, label: t('tx.status.waiting') };
  const heroAmount = buy ? (
    <Amount value={qty.text} unit={gold ? t('wallet.gram') : t('tx.coinUnit')} size="xl" />
  ) : (
    <Amount value={formatTomanFromRial(o.totalIrr)} unit={t('common.toman')} size="xl" />
  );
  const price = `${formatToman(BigInt(o.priceToman))} ${t('common.toman')}`;
  return (
    <DetailScreen>
      <DetailHero status={status} title={tDynamic(`tx.title.${o.side}.${o.instrument}`)} amount={heroAmount} />
      <DetailCard>
        {buy && gold ? <DetailRow label={t('tx.row.asset')}>{t('wallet.gold')}</DetailRow> : null}
        {buy ? <DetailRow label={t('tx.row.paid')}>{toman(o.totalIrr)}</DetailRow> : null}
        {!buy ? (
          <DetailRow label={gold ? t('tx.row.soldQty') : t('tx.row.soldCount')}>
            {`${qty.text} ${qty.unit}`}
          </DetailRow>
        ) : null}
        <DetailRow label={tDynamic(`tx.row.${buy ? 'buyRate' : 'sellRate'}.${o.instrument}`)}>{price}</DetailRow>
        <DetailRow label={t('tx.row.fee')}>{`${formatToman(BigInt(o.feeToman))} ${t('common.toman')}`}</DetailRow>
        {!buy ? <DetailRow label={t('tx.row.paidTo')}>{t('wallet.cashWallet')}</DetailRow> : null}
        <DetailRow label={t('tx.row.date')}>{formatDateTimeLine(new Date(o.createdAt))}</DetailRow>
        <CodeRow code={o.humanCode} />
      </DetailCard>
    </DetailScreen>
  );
}

export function OrderDetailPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const order = useApiQuery(['order', id], `/v1/orders/${id}`, orderResponseSchema);
  if (order.isPending || order.isError) {
    return (
      <Screen header={<BackHeader title={t('tx.detail')} backTo="/transactions" />} gap={20}>
        {order.isPending ? <Loading /> : <ErrorState onRetry={() => void order.refetch()} />}
      </Screen>
    );
  }
  return <OrderDetailView order={order.data.order} />;
}

/** An approved deposit (TxDeposit.dc.html). */
export function DepositDetailView({ deposit: d }: { deposit: DepositView }) {
  return (
    <DetailScreen>
      <DetailHero
        status={{ tone: 'success', label: t('tx.status.done') }}
        title={t('tx.title.deposit')}
        amount={<Amount value={formatTomanFromRial(d.amountIrr)} unit={t('common.toman')} size="xl" />}
      />
      <DetailCard>
        <DetailRow label={t('tx.row.method')}>{t('tx.row.methodCardReceipt')}</DetailRow>
        <DetailRow label={t('tx.row.card')}>
          {accountLine(d.sourceCardMasked ? bankNameFa(cardBankCode(d.sourceCardMasked)) : null, d.sourceCardMasked)}
        </DetailRow>
        <DetailRow label={t('tx.row.bankTracking')}>{toPersianDigits(d.trackingNumber)}</DetailRow>
        {d.decidedAt ? (
          <DetailRow label={t('tx.row.approvedAt')}>{formatDateTimeLine(new Date(d.decidedAt))}</DetailRow>
        ) : null}
      </DetailCard>
    </DetailScreen>
  );
}

/** A withdrawal the bank sent back (TxFailed.dc.html). */
export function ReturnedWithdrawalView({ withdrawal: w }: { withdrawal: WithdrawalView }) {
  const navigate = useNavigate();
  return (
    <DetailScreen
      footer={
        <ScreenFooter>
          <Button variant="primary" size="lg" fullWidth onPress={() => void navigate({ to: '/withdraw' })}>
            {t('tx.retry')}
          </Button>
          <Button variant="ghost" fullWidth onPress={() => void navigate({ to: '/bank-accounts' })}>
            {t('tx.manageBanks')}
          </Button>
        </ScreenFooter>
      }
    >
      <DetailHero
        status={{ tone: 'danger', label: t('tx.status.failed') }}
        title={t('tx.title.withdraw')}
        amount={<Amount value={formatTomanFromRial(w.amountIrr)} unit={t('common.toman')} size="xl" />}
      />
      <InlineNotice tone="danger">{t('tx.withdrawReturned')}</InlineNotice>
      <DetailCard>
        <DetailRow label={t('tx.row.destination')}>{accountLine(bankNameFa(w.ibanBankCode), w.ibanMasked)}</DetailRow>
        <DetailRow label={t('tx.row.date')}>{formatDateTimeLine(new Date(w.createdAt))}</DetailRow>
      </DetailCard>
    </DetailScreen>
  );
}
