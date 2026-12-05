import {
  marketStatusResponseSchema,
  orderResponseSchema,
  publishedPriceResponseSchema,
  walletResponseSchema,
  type CreateQuote,
  type InstrumentCode,
  type OrderView,
  type QuoteView,
  type TradeSide,
} from '@sharghi/contracts';
import { formatGramsFromMg, formatTehranJalali, formatToman, formatTomanFromRial, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, AmountInput, Button, ListRow, RowList, StatusBadge, SummaryRow } from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { ApiError, errorText, msLeft, requestQuote, submitOrder, useApiQuery, useCustomerStream, useMoneyMutation } from '../api.js';
import { ErrorState, Loading, Page } from './common.js';

const SLUGS: Readonly<Record<string, InstrumentCode>> = { gold: 'GOLD_750', coin: 'EMAMI_COIN' };

/** "8.5" grams → 8500 mg, by string arithmetic only (no floating point). */
export function gramsToMg(value: string): bigint | null {
  const m = /^(\d+)(?:\.(\d{0,3}))?$/.exec(value);
  if (!m) return null;
  return BigInt(m[1]!) * 1000n + BigInt((m[2] ?? '').padEnd(3, '0'));
}

const tomanText = (irr: string): string => `${formatTomanFromRial(irr)} ${t('common.toman')}`;

function quantityText(instrument: InstrumentCode, quantity: string): string {
  return instrument === 'GOLD_750' ? `${formatGramsFromMg(BigInt(quantity))} ${t('unit.grams')}` : `${toPersianDigits(quantity)} ${t('unit.coins')}`;
}

function useTick(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

/** `/trade`: the trade sheet (buy gold / buy coin / sell gold / sell coin). */
export function TradeSheetPage() {
  const navigate = useNavigate();
  const go = (side: 'buy' | 'sell', instrument: 'gold' | 'coin') => void navigate({ to: side === 'buy' ? '/buy/$instrument' : '/sell/$instrument', params: { instrument } });
  return (
    <Page header="brand" title={t('nav.trade')}>
      <RowList>
        <ListRow title={t('trade.title.BUY.GOLD_750')} onPress={() => go('buy', 'gold')} />
        <ListRow title={t('trade.title.BUY.EMAMI_COIN')} onPress={() => go('buy', 'coin')} />
        <ListRow title={t('trade.title.SELL.GOLD_750')} onPress={() => go('sell', 'gold')} />
        <ListRow title={t('trade.title.SELL.EMAMI_COIN')} onPress={() => go('sell', 'coin')} />
      </RowList>
    </Page>
  );
}

export function BuyPage() {
  return <TradePage side="BUY" />;
}

export function SellPage() {
  return <TradePage side="SELL" />;
}

/** One trade shell for every side × instrument (plan §5): form → confirm → pending → receipt / rejected. */
function TradePage({ side }: { side: TradeSide }) {
  const { instrument: slug } = useParams({ strict: false }) as { instrument?: string };
  const instrument = slug ? SLUGS[slug] : undefined;
  if (!instrument) return <Page title={t('nav.trade')}><ErrorState /></Page>;
  return <TradeFlow key={`${side}-${instrument}`} side={side} instrument={instrument} />;
}

type Step = { kind: 'form' } | { kind: 'confirm'; quote: QuoteView; receivedAt: number } | { kind: 'order'; orderId: string };

function TradeFlow({ side, instrument }: { side: TradeSide; instrument: InstrumentCode }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const title = tDynamic(`trade.title.${side}.${instrument}`);
  const market = useApiQuery(['market-status'], '/v1/market/status', marketStatusResponseSchema, { refetchInterval: 30_000 });
  const price = useApiQuery(['price', instrument, side], `/v1/prices/${instrument}?side=${side}`, publishedPriceResponseSchema, { refetchInterval: 10_000 });
  const wallet = useApiQuery(['wallet'], '/v1/wallet', walletResponseSchema);
  const [step, setStep] = useState<Step>({ kind: 'form' });
  const [amount, setAmount] = useState('');
  const quote = useMoneyMutation((body: CreateQuote, key: string) => requestQuote(body, key));
  const submit = useMoneyMutation((quoteId: string, key: string) => submitOrder(quoteId, key));
  useCustomerStream({ price: [['price', instrument, side]] });

  if (step.kind === 'order') {
    return <OrderStatus title={title} side={side} instrument={instrument} orderId={step.orderId} onRetry={() => setStep({ kind: 'form' })} />;
  }
  if (market.isPending || price.isPending || wallet.isPending) return <Page title={title}><Loading /></Page>;
  if (market.isError || wallet.isError) return <Page title={title}><ErrorState onRetry={() => void market.refetch()} /></Page>;

  const status = market.data.market;
  const sideDisabled = status.disabledSides.some((d) => d.instrument === instrument && d.side === side);
  if (step.kind === 'form' && (!status.open || sideDisabled)) {
    return (
      <Page title={t('market.closedTitle')}>
        <Alert tone="warning" title={status.messageFa ?? t('market.closed')}>
          {status.nextOpenAt ? formatTehranJalali(new Date(status.nextOpenAt)) : null}
        </Alert>
        <Button variant="secondary" fullWidth onPress={() => void navigate({ to: '/' })}>{t('trade.backHome')}</Button>
      </Page>
    );
  }

  const w = wallet.data.wallet;
  const availableIrr = BigInt(w.irr.available);
  const availableQty = BigInt(instrument === 'GOLD_750' ? w.goldMg.available : w.coins.available);
  const byToman = side === 'BUY' && instrument === 'GOLD_750';
  const quantity = instrument === 'GOLD_750' ? gramsToMg(amount) : /^\d+$/.test(amount) ? BigInt(amount) : null;

  let request: CreateQuote | null = null;
  let insufficient = false;
  if (byToman) {
    if (/^\d+$/.test(amount) && BigInt(amount) > 0n) {
      request = { instrument, side, inputMode: 'TOMAN', amountToman: amount };
      insufficient = BigInt(amount) * 10n > availableIrr;
    }
  } else if (quantity !== null && quantity > 0n) {
    request = { instrument, side, inputMode: 'QUANTITY', quantity: quantity.toString() };
    insufficient = side === 'SELL' && quantity > availableQty;
  }

  function requote(body: CreateQuote) {
    quote.mutate(body, { onSuccess: (res) => setStep({ kind: 'confirm', quote: res.quote, receivedAt: Date.now() }) });
  }

  if (step.kind === 'confirm') {
    return (
      <ConfirmStep
        side={side}
        instrument={instrument}
        quote={step.quote}
        receivedAt={step.receivedAt}
        availableIrr={availableIrr}
        submitting={submit.isPending}
        requoting={quote.isPending}
        error={submit.error}
        onEdit={() => setStep({ kind: 'form' })}
        onRequote={() => request && requote(request)}
        onSubmit={() =>
          submit.mutate(step.quote.id, {
            onSuccess: (res) => {
              queryClient.setQueryData(['order', res.order.id], res);
              void queryClient.invalidateQueries({ queryKey: ['wallet'] });
              setStep({ kind: 'order', orderId: res.order.id });
            },
          })
        }
      />
    );
  }

  const unitPrice = price.data ? `${formatToman(BigInt(price.data.price.priceToman))} ${t('common.toman')}` : '—';
  const balance =
    side === 'BUY' ? tomanText(w.irr.available) : quantityText(instrument, availableQty.toString());
  return (
    <Page title={title}>
      <SummaryRow label={`${side === 'BUY' ? t('trade.buyPrice') : t('trade.sellPrice')} · ${t('trade.live')}`} value={unitPrice} strong />
      <AmountInput
        label={byToman ? t('trade.buyAmount') : instrument === 'GOLD_750' ? (side === 'BUY' ? t('trade.goldAmount') : t('trade.sellAmount')) : side === 'BUY' ? t('trade.coinCount') : t('trade.sellCount')}
        unit={byToman ? t('common.toman') : instrument === 'GOLD_750' ? t('unit.grams') : t('unit.coins')}
        maxDecimals={instrument === 'GOLD_750' && !byToman ? 3 : 0}
        value={amount}
        onChange={setAmount}
        hint={`${t('trade.balance')} ${balance}`}
        isInvalid={insufficient}
        errorMessage={insufficient ? tDynamic(`trade.insufficient.${side === 'BUY' ? 'IRR' : instrument}`) : undefined}
      />
      {side === 'SELL' && availableQty > 0n ? (
        <Button variant="ghost" size="sm" onPress={() => setAmount(instrument === 'GOLD_750' ? mgToGrams(availableQty) : availableQty.toString())}>
          {t('trade.sellAll')}
        </Button>
      ) : null}
      {insufficient && side === 'BUY' ? (
        <Button variant="tonal" onPress={() => void navigate({ to: '/deposit' })}>{t('trade.depositToman')}</Button>
      ) : null}
      {quote.isError ? <Alert tone="danger" title={errorText(quote.error, t('common.error'))} /> : null}
      <Button variant="primary" fullWidth loading={quote.isPending} isDisabled={!request || insufficient || quote.isPending} onPress={() => request && requote(request)}>
        {tDynamic(`trade.continue.${side}`)}
      </Button>
    </Page>
  );
}

function mgToGrams(mg: bigint): string {
  const frac = (mg % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return frac === '' ? (mg / 1000n).toString() : `${(mg / 1000n).toString()}.${frac}`;
}

function ConfirmStep(props: {
  side: TradeSide;
  instrument: InstrumentCode;
  quote: QuoteView;
  receivedAt: number;
  availableIrr: bigint;
  submitting: boolean;
  requoting: boolean;
  error: Error | null;
  onEdit: () => void;
  onRequote: () => void;
  onSubmit: () => void;
}) {
  const { side, instrument, quote: q } = props;
  const now = useTick(true);
  const left = msLeft(q.expiresAt, q.now, props.receivedAt, now);
  const expired = left === 0 || (props.error instanceof ApiError && props.error.code === 'QUOTE_EXPIRED');
  const short = side === 'BUY' && BigInt(q.totalIrr) > props.availableIrr;
  const unit = instrument === 'GOLD_750' ? t('unit.perGram') : t('unit.perCoin');
  return (
    <Page title={tDynamic(`trade.confirm.${side}`)}>
      <SummaryRow label={`${t('trade.lockedPrice')} (${unit})`} value={`${formatToman(BigInt(q.priceToman))} ${t('common.toman')}`} />
      <SummaryRow label={side === 'BUY' ? (instrument === 'GOLD_750' ? t('trade.goldReceived') : t('trade.coinCount')) : t('trade.sellAmount')} value={quantityText(instrument, q.quantity)} />
      <SummaryRow label={t('trade.fee')} value={`${formatToman(BigInt(q.feeToman))} ${t('common.toman')}`} />
      <SummaryRow label={side === 'BUY' ? t('trade.payTotal') : t('trade.walletCredit')} value={tomanText(q.totalIrr)} strong divider />
      {expired ? (
        <Alert
          tone="warning"
          title={t('trade.priceChanged')}
          actions={
            <div className="app__row">
              <Button size="sm" variant="primary" loading={props.requoting} isDisabled={props.requoting} onPress={props.onRequote}>{t('trade.newPriceOrder')}</Button>
              <Button size="sm" variant="secondary" onPress={props.onEdit}>{t('trade.editAmount')}</Button>
            </div>
          }
        >
          {t('trade.newPriceLock')}
        </Alert>
      ) : (
        <>
          <p className="sg-t-caption app__muted">{t('trade.reviewNote')}</p>
          <p className="sg-t-body-strong" aria-live="polite">{toPersianDigits(Math.ceil(left / 1000))}</p>
        </>
      )}
      {short ? <Alert tone="danger" title={t('trade.insufficient.IRR')} /> : null}
      {props.error && !expired ? <Alert tone="danger" title={errorText(props.error, t('common.error'))} /> : null}
      <Button variant="primary" fullWidth loading={props.submitting} isDisabled={expired || short || props.submitting} onPress={props.onSubmit}>
        {tDynamic(`trade.submit.${side}`)}
      </Button>
      <Button variant="secondary" fullWidth isDisabled={props.submitting} onPress={props.onEdit}>{t('trade.editAmount')}</Button>
    </Page>
  );
}

const WAITING = new Set(['PENDING', 'UNDER_REVIEW']);

function OrderStatus(props: { title: string; side: TradeSide; instrument: InstrumentCode; orderId: string; onRetry: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [receivedAt] = useState(() => Date.now());
  const order = useApiQuery(['order', props.orderId], `/v1/orders/${props.orderId}`, orderResponseSchema, {
    refetchInterval: (q) => (q.state.data && !WAITING.has(q.state.data.order.status) ? false : 2_000),
  });
  useCustomerStream({ order: [['order', props.orderId]] });
  const status = order.data?.order.status;
  useEffect(() => {
    if (status && !WAITING.has(status)) void queryClient.invalidateQueries({ queryKey: ['wallet'] });
  }, [status, queryClient]);
  const now = useTick(status === 'PENDING');
  if (order.isPending) return <Page title={props.title}><Loading /></Page>;
  if (order.isError) return <Page title={props.title}><ErrorState onRetry={() => void order.refetch()} /></Page>;
  const o: OrderView = order.data.order;
  const home = <Button variant="secondary" fullWidth onPress={() => void navigate({ to: '/' })}>{t('trade.backHome')}</Button>;

  if (o.status === 'PENDING' || o.status === 'UNDER_REVIEW') {
    const left = msLeft(o.reviewDeadline, o.now, receivedAt, now);
    return (
      <Page title={t('trade.pendingTitle')}>
        <StatusBadge tone="warning">{left === 0 || o.status === 'UNDER_REVIEW' ? t('trade.finalizing') : t('trade.awaiting')}</StatusBadge>
        {o.status === 'PENDING' && left > 0 ? <p className="sg-t-display" aria-live="polite">{toPersianDigits(Math.ceil(left / 1000))}</p> : null}
        {o.status === 'UNDER_REVIEW' ? <Alert tone="info" title={t('trade.underReview')} /> : null}
        <OrderRows o={o} instrument={props.instrument} />
        <p className="sg-t-caption app__muted">{t('trade.notifyNote')}</p>
        {home}
      </Page>
    );
  }

  if (o.status === 'FAILED') {
    return (
      <Page title={t('trade.failed')}>
        <Alert tone="danger" title={tDynamic(`orderOutcome.${o.outcomeReason ?? 'OTHER'}`)}>
          {tDynamic(`trade.refund.${props.side === 'BUY' ? 'IRR' : props.instrument}`)}
        </Alert>
        <SummaryRow label={t('trade.trackingCode')} value={<span className="sg-ltr">{o.humanCode}</span>} />
        <Button variant="primary" fullWidth onPress={props.onRetry}>{t('trade.newPriceOrder')}</Button>
        {home}
      </Page>
    );
  }

  return (
    <Page title={tDynamic(`trade.receipt.${props.side}`)}>
      <StatusBadge tone="success">{t('trade.done')}</StatusBadge>
      <OrderRows o={o} instrument={props.instrument} />
      {home}
    </Page>
  );
}

function OrderRows({ o, instrument }: { o: OrderView; instrument: InstrumentCode }) {
  return (
    <RowList>
      <SummaryRow label={t('trade.trackingCode')} value={<span className="sg-ltr">{o.humanCode}</span>} />
      <SummaryRow label={t('trade.time')} value={formatTehranJalali(new Date(o.decidedAt ?? o.createdAt))} />
      <SummaryRow label={t('trade.lockedPrice')} value={`${formatToman(BigInt(o.priceToman))} ${t('common.toman')}`} />
      <SummaryRow
        label={o.side === 'SELL' ? t('trade.sellAmount') : instrument === 'GOLD_750' ? t('trade.goldReceived') : t('trade.coinCount')}
        value={quantityText(instrument, o.quantity)}
      />
      <SummaryRow label={t('trade.fee')} value={`${formatToman(BigInt(o.feeToman))} ${t('common.toman')}`} />
      <SummaryRow label={o.side === 'BUY' ? t('trade.paid') : t('trade.walletCredit')} value={tomanText(o.totalIrr)} strong />
    </RowList>
  );
}
