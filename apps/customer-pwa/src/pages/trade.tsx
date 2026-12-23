import {
  customerPreferencesResponseSchema,
  marketStatusResponseSchema,
  orderResponseSchema,
  publishedPriceListResponseSchema,
  publishedPriceResponseSchema,
  tradeTermsResponseSchema,
  walletResponseSchema,
  type InstrumentCode,
  type MarketStatus,
  type OrderView,
  type QuoteView,
  type TradeSide,
  type TradeTermsView,
  type Wallet,
} from '@sharghi/contracts';
import {
  fillMessage,
  formatFeePercent,
  formatGramsFromMg,
  formatTehranJalali,
  formatToman,
  formatTomanFromRial,
  t,
  tDynamic,
  tomanInWords,
  toPersianDigits,
} from '@sharghi/i18n';
import {
  ActionSheet,
  Amount,
  AmountField,
  AvailableButton,
  BuyGoldIcon,
  Button,
  ClockIcon,
  CoinIcon,
  DeliveryIcon,
  CountdownCard,
  DepositIcon,
  FactCard,
  FactCodeRow,
  FactList,
  FactTotal,
  FieldError,
  FlashToast,
  GoldIcon,
  InfoIcon,
  InlineNotice,
  ItemList,
  ItemRow,
  LiveMark,
  LockIcon,
  NoteLine,
  NoticeDialog,
  OutcomeHero,
  PresetChips,
  QuantityStepper,
  QuoteTimer,
  RateCompare,
  RateTile,
  ReasonCard,
  RefreshIcon,
  ScreenFooter,
  SectionHeader,
  SellArrowIcon,
  SellGoldIcon,
  ShortfallNotice,
  Skeleton,
  TradeFlowHint,
  TradePanel,
  TradePanelBody,
  TradeSideSwitch,
  TradeSummary,
  WalletIcon,
  type Fact,
  type PresetChip,
} from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, errorText, msLeft, requestQuote, submitOrder, useApiQuery, useCustomerStream, useMoneyMutation } from '../api.js';
import { asRial, rialToTomanCeil } from '@sharghi/money';
import { depositDraft } from '../drafts.js';
import { haptic } from '../haptics.js';
import { useGoBack } from '../nav.js';
import { useOnline } from '../online.js';
import { BackHeader, CloseHeader, ErrorState, Screen, useCopy, useFlash } from './common.js';
import { Home } from './home.js';
import {
  convertRaw,
  gramsToMg,
  maxCoins,
  mgToGrams,
  previewForm,
  shareOfGold,
  termsOf,
  type AmountUnit,
  type FormInput,
  type Holdings,
} from './trade-preview.js';

export { gramsToMg };

const SLUGS: Readonly<Record<string, InstrumentCode>> = { gold: 'GOLD_750', coin: 'EMAMI_COIN' };
const SLUG_OF: Readonly<Record<InstrumentCode, 'gold' | 'coin'>> = { GOLD_750: 'gold', EMAMI_COIN: 'coin' };
const WAITING = new Set(['PENDING', 'UNDER_REVIEW']);

const toman = (irr: string | bigint) => `${formatTomanFromRial(irr)} ${t('common.toman')}`;
const tomanWhole = (v: bigint) => `${formatToman(v)} ${t('common.toman')}`;

function qtyFigure(instrument: InstrumentCode, quantity: bigint): string {
  return instrument === 'GOLD_750' ? formatGramsFromMg(quantity) : toPersianDigits(quantity);
}
function qtyUnit(instrument: InstrumentCode): string {
  return instrument === 'GOLD_750' ? t('unit.grams') : t('unit.coins');
}
function qtyText(instrument: InstrumentCode, quantity: bigint): string {
  return `${qtyFigure(instrument, quantity)} ${qtyUnit(instrument)}`;
}

/** "۳۰ ثانیه" / "۲ دقیقه" from a settings value. */
function durationText(seconds: number): string {
  return seconds > 0 && seconds % 60 === 0
    ? fillMessage(t('trade.minutes'), { n: toPersianDigits(seconds / 60) })
    : fillMessage(t('trade.seconds'), { n: toPersianDigits(seconds) });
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

function holdingsOf(w: Wallet): Holdings {
  return { cashIrr: BigInt(w.irr.available), goldMg: BigInt(w.goldMg.available), coins: BigInt(w.coins.available) };
}

function useTerms(instrument: InstrumentCode, side: TradeSide, enabled = true) {
  return useApiQuery(
    ['trade-terms', instrument, side],
    `/v1/quotes/terms?instrument=${instrument}&side=${side}`,
    tradeTermsResponseSchema,
    { refetchInterval: 10_000, enabled },
  );
}

function assetIcon(instrument: InstrumentCode, size: number, className?: string) {
  return instrument === 'GOLD_750' ? <GoldIcon size={size} className={className} /> : <CoinIcon size={size} className={className} />;
}

/* ───────── /trade: the trade menu sheet over home (TradeSheet.dc.html) ───────── */

export function TradeSheetPage() {
  const navigate = useNavigate();
  const close = useGoBack('/');
  const prices = useApiQuery(['prices', 'BUY'], '/v1/prices', publishedPriceListResponseSchema, { refetchInterval: 30_000 });
  const priceLine = (instrument: InstrumentCode, key: 'trade.sheet.perGram' | 'trade.sheet.perCoin') => {
    const p = prices.data?.prices.find((x) => x.instrument === instrument);
    return p ? fillMessage(t(key), { price: formatToman(BigInt(p.priceToman)) }) : undefined;
  };
  const go = (to: '/buy/$instrument' | '/sell/$instrument', instrument: 'gold' | 'coin') =>
    void navigate({ to, params: { instrument }, replace: true });
  return (
    <>
      <Home />
      <ActionSheet isOpen variant="menu" title={t('nav.trade')} closeLabel={t('trade.close')} onClose={close}>
        <ItemList variant="sheet">
          <ItemRow
            icon={<GoldIcon size={22} />}
            iconTone="gold"
            title={t('trade.sheet.buyGold')}
            note={priceLine('GOLD_750', 'trade.sheet.perGram')}
            chevron
            onPress={() => go('/buy/$instrument', 'gold')}
          />
          <ItemRow
            icon={<CoinIcon size={22} />}
            iconTone="gold"
            title={t('trade.sheet.buyCoin')}
            note={priceLine('EMAMI_COIN', 'trade.sheet.perCoin')}
            chevron
            onPress={() => go('/buy/$instrument', 'coin')}
          />
          <ItemRow
            icon={<SellArrowIcon size={22} />}
            iconTone="neutral"
            title={t('trade.sheet.sell')}
            note={t('trade.sheet.sellNote')}
            chevron
            onPress={() => go('/sell/$instrument', 'gold')}
          />
          <ItemRow
            icon={<DeliveryIcon size={22} />}
            iconTone="neutral"
            title={t('trade.sheet.delivery')}
            note={t('trade.sheet.deliveryNote')}
            chevron
            onPress={() => void navigate({ to: '/delivery', replace: true })}
          />
        </ItemList>
      </ActionSheet>
    </>
  );
}

export function BuyPage() {
  return <TradeRoute side="BUY" />;
}

export function SellPage() {
  return <TradeRoute side="SELL" />;
}

function TradeRoute({ side }: { side: TradeSide }) {
  const { instrument: slug } = useParams({ strict: false }) as { instrument?: string };
  const instrument = slug ? SLUGS[slug] : undefined;
  if (!instrument) {
    return (
      <Screen header={<FormHeader title={t('nav.trade')} />}>
        <ErrorState />
      </Screen>
    );
  }
  return <TradeFlow key={`${side}-${instrument}`} side={side} instrument={instrument} />;
}

function FormHeader({ title }: { title: string }) {
  return <BackHeader title={title} backTo="/" />;
}

/* ───────── The flow ───────── */

interface SheetState {
  quote: QuoteView;
  receivedAt: number;
}

interface PriceChange {
  oldPrice: bigint;
  newPrice: bigint;
  valid: boolean;
}

function TradeFlow({ side, instrument }: { side: TradeSide; instrument: InstrumentCode }) {
  const online = useOnline();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const gold = instrument === 'GOLD_750';
  const header = <FormHeader title={tDynamic(`trade.header.${instrument}`)} />;
  const market = useApiQuery(['market-status'], '/v1/market/status', marketStatusResponseSchema, { refetchInterval: 30_000 });
  const wallet = useApiQuery(['wallet'], '/v1/wallet', walletResponseSchema);
  const terms = useTerms(instrument, side);
  useCustomerStream({ price: [['trade-terms', instrument, side]] });

  // Settings "واحد پیش‌فرض ورود مبلغ خرید" sets where a purchase starts; the first edit fixes it.
  const prefs = useApiQuery(['preferences'], '/v1/preferences', customerPreferencesResponseSchema);
  const [picked, setUnit] = useState<AmountUnit | null>(null);
  const unit: AmountUnit = picked ?? (side === 'BUY' && prefs.data?.preferences.buyUnit !== 'GRAM' ? 'toman' : 'gram');
  const [raw, setRaw] = useState('');
  const [coins, setCoins] = useState(0n);
  const [preset, setPreset] = useState<string | null>(null);
  const [placed, setPlaced] = useState<{ orderId: string; inputMode: 'TOMAN' | 'QUANTITY' } | null>(null);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [change, setChange] = useState<PriceChange | null>(null);
  const flash = useFlash();
  const quote = useMoneyMutation((body: Parameters<typeof requestQuote>[0], key: string) => requestQuote(body, key));
  const submit = useMoneyMutation((quoteId: string, key: string) => submitOrder(quoteId, key));

  if (placed) {
    return (
      <OrderOutcome
        side={side}
        instrument={instrument}
        orderId={placed.orderId}
        inputMode={placed.inputMode}
        onRetry={() => {
          setPlaced(null);
          setSheet(null);
        }}
      />
    );
  }
  if (market.isError || wallet.isError) {
    return (
      <Screen header={header}>
        <ErrorState onRetry={() => void Promise.all([market.refetch(), wallet.refetch()])} />
      </Screen>
    );
  }
  if (!market.data || !wallet.data) {
    return (
      <Screen header={header}>
        <Skeleton height={52} />
        <Skeleton height={320} />
      </Screen>
    );
  }
  const status = market.data.market;
  const sideDisabled = status.disabledSides.some((d) => d.instrument === instrument && d.side === side);
  if (!sheet && (!status.open || sideDisabled)) {
    return <TradeClosed side={side} instrument={instrument} status={status} wallet={wallet.data.wallet} header={header} />;
  }
  if (terms.isError) {
    return (
      <Screen header={header}>
        <ErrorState onRetry={() => void terms.refetch()} />
      </Screen>
    );
  }
  if (!terms.data) {
    return (
      <Screen header={header}>
        <Skeleton height={52} />
        <Skeleton height={320} />
      </Screen>
    );
  }

  const view = terms.data.terms;
  const tm = termsOf(view);
  const holdings = holdingsOf(wallet.data.wallet);
  const input: FormInput = { side, instrument, unit, raw, coins };
  const preview = previewForm(input, tm, holdings);
  const amounts = preview.amounts;
  const asset = tDynamic(`trade.asset.${instrument}`);
  const feePct = formatFeePercent(view.feePpm);
  const byToman = gold && side === 'BUY' && unit === 'toman';

  const setAmount = (nextRaw: string, nextPreset: string | null = null, nextUnit: AmountUnit = unit) => {
    setUnit(nextUnit);
    setRaw(nextRaw);
    setPreset(nextPreset);
  };
  const setCount = (n: bigint, nextPreset: string | null = null) => {
    setCoins(n < 0n ? 0n : n);
    setPreset(nextPreset);
  };
  const switchSide = (next: 'buy' | 'sell') =>
    void navigate({ to: next === 'buy' ? '/buy/$instrument' : '/sell/$instrument', params: { instrument: SLUG_OF[instrument] }, replace: true });

  const askQuote = (after?: (q: QuoteView) => void) => {
    if (!preview.request) return;
    quote.mutate(preview.request, {
      onSuccess: (res) => {
        setSheet({ quote: res.quote, receivedAt: Date.now() });
        after?.(res.quote);
      },
    });
  };

  const presets: PresetChip[] = gold
    ? side === 'BUY'
      ? [1n, 5n, 10n].map((m) => {
          const value = (m * 1_000_000n).toString();
          return {
            id: value,
            label: `${toPersianDigits(m)} ${t('trade.million')}`,
            selected: preset === value,
            onPress: () => setAmount(value, value, 'toman'),
          };
        })
      : [25n, 50n, 100n].map((p) => ({
          id: `p${p}`,
          label: p === 100n ? t('trade.all') : `${toPersianDigits(p)}٪`,
          selected: preset === `p${p}`,
          onPress: () => setAmount(mgToGrams(shareOfGold(holdings.goldMg, p)), `p${p}`, 'gram'),
        }))
    : (side === 'BUY' ? [1n, 2n, 5n] : [1n, -1n]).map((n) => {
        const id = n < 0n ? 'all' : n.toString();
        return {
          id,
          label: n < 0n ? t('trade.all') : `${toPersianDigits(n)} ${t('unit.coins')}`,
          selected: preset === id,
          onPress: () => setCount(n < 0n ? holdings.coins : n, id),
        };
      });

  const error = preview.error;
  const errorText_ =
    error === null
      ? null
      : error.kind === 'min'
        ? fillMessage(t('trade.minAmount'), { amount: formatToman(error.minToman) })
        : error.kind === 'cash'
          ? t('trade.insufficient.IRR')
          : error.kind === 'gold'
            ? t('trade.insufficient.GOLD_750')
            : t('trade.insufficient.EMAMI_COIN');
  const errorLine = errorText_ ? (
    <FieldError
      id="amount-help"
      {...(error?.kind === 'gold'
        ? { action: { label: t('trade.sellAll'), onPress: () => setAmount(mgToGrams(holdings.goldMg), 'p100', 'gram') } }
        : {})}
    >
      {errorText_}
    </FieldError>
  ) : null;

  const amountBlock = gold ? (
    <AmountField
      id="amount"
      label={
        side === 'BUY'
          ? unit === 'toman'
            ? t('trade.buyAmount')
            : t('trade.goldAmount')
          : unit === 'gram'
            ? t('trade.sellAmount')
            : t('trade.sellValue')
      }
      available={
        <AvailableButton
          label={t('trade.balance')}
          value={side === 'BUY' ? formatTomanFromRial(holdings.cashIrr) : formatGramsFromMg(holdings.goldMg)}
          unit={side === 'BUY' ? t('common.toman') : t('unit.grams')}
          action={t('trade.all')}
          aria-label={t('trade.useAll')}
          onPress={() =>
            side === 'BUY'
              ? setAmount((holdings.cashIrr / 10n).toString(), null, 'toman')
              : setAmount(mgToGrams(holdings.goldMg), 'p100', 'gram')
          }
        />
      }
      value={raw}
      onChange={(v) => setAmount(v)}
      maxDecimals={unit === 'gram' ? 3 : 0}
      unitLabel={unit === 'gram' ? t('unit.grams') : t('common.toman')}
      unitAriaLabel={unit === 'toman' ? t('trade.unitTo.gram') : t('trade.unitTo.toman')}
      onToggleUnit={() => setAmount(convertRaw(raw, unit, tm.priceToman), null, unit === 'toman' ? 'gram' : 'toman')}
      clearLabel={t('trade.clearAmount')}
      wordsId="amount-words"
      helpId="amount-help"
      invalid={error !== null}
      {...(unit === 'toman' && preview.entered && !error ? { words: tomanInWords(BigInt(raw)) } : {})}
    >
      <PresetChips label={t('trade.presets')} items={presets} />
      {errorLine}
    </AmountField>
  ) : (
    <QuantityStepper
      labelId="qty-label"
      label={side === 'BUY' ? t('trade.coinCount') : t('trade.sellCount')}
      available={
        <AvailableButton
          label={`${side === 'BUY' ? t('trade.maxBuyable') : t('trade.holdings')}:`}
          value={toPersianDigits(side === 'BUY' ? maxCoins(holdings, tm) : holdings.coins)}
          unit={t('unit.coins')}
          action={t('trade.all')}
          aria-label={t('trade.pickMax')}
          onPress={() => setCount(side === 'BUY' ? maxCoins(holdings, tm) : holdings.coins)}
        />
      }
      value={toPersianDigits(coins)}
      unit={t('unit.coins')}
      incLabel={t('trade.coinMore')}
      decLabel={t('trade.coinLess')}
      onInc={() => setCount(side === 'BUY' ? coins + 1n : coins + 1n > holdings.coins ? holdings.coins : coins + 1n)}
      onDec={() => setCount(coins - 1n)}
      incDisabled={side === 'SELL' && coins >= holdings.coins}
      decDisabled={coins <= 0n}
      invalid={error !== null}
    >
      <PresetChips label={t('trade.qtyPresets')} items={presets} />
      {errorLine}
    </QuantityStepper>
  );

  const feeHint = fillMessage(
    t(byToman ? 'trade.feeHint.byToman' : side === 'BUY' ? 'trade.feeHint.BUY' : 'trade.feeHint.SELL'),
    { fee: feePct, asset },
  );
  const result =
    side === 'SELL'
      ? { label: t('trade.walletCredit'), value: formatTomanFromRial(amounts?.totalIrr ?? 0n), unit: t('common.toman') }
      : byToman
        ? { label: t('trade.goldReceived'), value: formatGramsFromMg(amounts?.quantity ?? 0n), unit: t('unit.grams') }
        : { label: t('trade.payTotal'), value: formatTomanFromRial(amounts?.totalIrr ?? 0n), unit: t('common.toman') };

  const cta = `${tDynamic(`trade.continue.${side}`)} ${asset}`;
  const walletHint = <WalletIcon size={16} className="sg-trade-hint__cash" />;
  const assetHint = assetIcon(instrument, 16, 'sg-trade-hint__gold');

  return (
    <Screen header={header}>
      <div className="trade__form">
        <div className="trade__side">
          <TradeSideSwitch
            value={side === 'BUY' ? 'buy' : 'sell'}
            onChange={switchSide}
            aria-label={t('trade.sideGroup')}
            aria-describedby="side-hint"
            buy={{ label: t('trade.buy'), icon: <BuyGoldIcon size={20} /> }}
            sell={{ label: t('trade.sell'), icon: <SellGoldIcon size={20} /> }}
          />
          <TradeFlowHint
            id="side-hint"
            from={side === 'BUY' ? { icon: walletHint, label: t('trade.give.BUY') } : { icon: assetHint, label: tDynamic(`trade.give.SELL.${instrument}`) }}
            to={side === 'BUY' ? { icon: assetHint, label: tDynamic(`trade.get.BUY.${instrument}`) } : { icon: walletHint, label: t('trade.get.SELL') }}
          />
        </div>
        <TradePanel label={t('trade.orderDetails')}>
          <RateTile
            icon={assetIcon(instrument, 20)}
            label={tDynamic(`trade.rate.${side}.${instrument}`)}
            value={formatToman(tm.priceToman)}
            unit={t('common.toman')}
            trailing={online ? <LiveMark label={t('trade.live')} /> : undefined}
          />
          <TradePanelBody>
            {amountBlock}
            {error?.kind === 'cash' ? (
              <ShortfallNotice
                action={
                  <Button variant="secondary" size="sm" iconStart={<DepositIcon size={18} />} onPress={() => {
                      // Only fills the deposit form in; the customer still decides the amount there.
                      depositDraft.keep({ shortToman: rialToTomanCeil(asRial(error.shortIrr)) });
                      void navigate({ to: '/deposit' });
                    }}>
                    {t('trade.depositToman')}
                  </Button>
                }
              >
                {fillMessage(t('trade.shortfall'), { amount: formatToman(rialToTomanCeil(asRial(error.shortIrr))) })}
              </ShortfallNotice>
            ) : null}
          </TradePanelBody>
          <TradeSummary
            feeLabel={t('trade.fee')}
            feeAriaLabel={t('trade.feeExplain')}
            onFeeInfo={() => flash.show(feeHint)}
            fee={formatToman(amounts?.feeTomanDisplay ?? 0n)}
            unit={t('common.toman')}
            resultLabel={result.label}
            result={result.value}
            resultUnit={result.unit}
          />
        </TradePanel>
        {quote.isError ? <InlineNotice tone="danger">{errorText(quote.error, t('common.error'))}</InlineNotice> : null}
        <Button
          variant={side === 'BUY' ? 'buy' : 'primary'}
          size="lg"
          fullWidth
          isDisabled={!preview.request || !online}
          loading={quote.isPending && !sheet}
          onPress={() => askQuote()}
        >
          {cta}
        </Button>
      </div>
      {sheet ? (
        <ConfirmSheet
          side={side}
          instrument={instrument}
          sheet={sheet}
          terms={view}
          holdings={holdings}
          submitting={submit.isPending}
          error={submit.error}
          paused={change !== null || quote.isPending}
          onCancel={() => {
            setSheet(null);
            setChange(null);
            submit.reset();
          }}
          onExpired={() => {
            void terms.refetch().then((r) => {
              const fresh = r.data ? termsOf(r.data.terms) : tm;
              const again = previewForm(input, fresh, holdings);
              setChange({ oldPrice: BigInt(sheet.quote.priceToman), newPrice: fresh.priceToman, valid: again.request !== null });
            });
          }}
          onSubmit={() =>
            submit.mutate(sheet.quote.id, {
              onSuccess: (res) => {
                queryClient.setQueryData(['order', res.order.id], res);
                void queryClient.invalidateQueries({ queryKey: ['wallet'] });
                setSheet(null);
                setPlaced({ orderId: res.order.id, inputMode: sheet.quote.inputMode });
              },
            })
          }
        />
      ) : null}
      {change && sheet ? (
        <PriceChangedDialog
          side={side}
          instrument={instrument}
          change={change}
          validitySeconds={view.quoteValiditySeconds}
          renewing={quote.isPending}
          onRenew={() => {
            submit.reset();
            askQuote(() => setChange(null));
          }}
          onCancel={() => {
            setChange(null);
            setSheet(null);
            submit.reset();
          }}
        />
      ) : null}
      {flash.message ? <FlashToast>{flash.message}</FlashToast> : null}
    </Screen>
  );
}

/** Rows shared by the confirm sheet and the pending screen (from a quote or an order). */
function orderFacts(side: TradeSide, instrument: InstrumentCode, o: QuoteView | OrderView, inputMode: 'TOMAN' | 'QUANTITY') {
  const qty = BigInt(o.quantity);
  const feeRow: Fact = { id: 'fee', label: fillMessage(t('trade.feeRow'), { fee: formatFeePercent(o.feePpm) }), value: tomanWhole(BigInt(o.feeToman)) };
  const gold = instrument === 'GOLD_750';
  if (side === 'BUY' && inputMode === 'TOMAN') {
    return {
      rows: [{ id: 'pay', label: t('trade.paid'), value: toman(o.totalIrr) }, feeRow],
      total: { label: t('trade.goldReceived'), value: formatGramsFromMg(qty), unit: t('unit.grams') },
    };
  }
  const value: Fact = { id: 'value', label: gold ? t('trade.goldValue') : t('trade.coinValue'), value: toman(o.notionalIrr) };
  if (side === 'BUY') {
    return {
      rows: [{ id: 'qty', label: gold ? t('trade.goldAmount') : t('trade.coinCount'), value: qtyText(instrument, qty) }, value, feeRow],
      total: { label: t('trade.payTotal'), value: formatTomanFromRial(o.totalIrr), unit: t('common.toman') },
    };
  }
  return {
    rows: [{ id: 'qty', label: gold ? t('trade.sellAmount') : t('trade.sellCount'), value: qtyText(instrument, qty) }, value, feeRow],
    total: { label: t('trade.walletCredit'), value: formatTomanFromRial(o.totalIrr), unit: t('common.toman') },
  };
}

function ConfirmSheet(props: {
  side: TradeSide;
  instrument: InstrumentCode;
  sheet: SheetState;
  terms: TradeTermsView;
  holdings: Holdings;
  submitting: boolean;
  error: Error | null;
  paused: boolean;
  onCancel: () => void;
  onExpired: () => void;
  onSubmit: () => void;
}) {
  const { side, instrument, sheet, holdings } = props;
  const online = useOnline();
  const q = sheet.quote;
  const now = useTick(true);
  const left = msLeft(q.expiresAt, q.now, sheet.receivedAt, now);
  const expiredOnServer = props.error instanceof ApiError && props.error.code === 'QUOTE_EXPIRED';
  const notCovered = props.error instanceof ApiError && props.error.code === 'INSUFFICIENT_CAPACITY';
  const expired = left === 0 || expiredOnServer;
  const total = Math.max(1, Math.round((Date.parse(q.expiresAt) - Date.parse(q.createdAt)) / 1000));
  const seconds = Math.ceil(left / 1000);
  const firedFor = useRef<string | null>(null);
  const { onExpired, paused } = props;
  useEffect(() => {
    if (expired && !paused && firedFor.current !== q.id) {
      firedFor.current = q.id;
      onExpired();
    }
  }, [expired, paused, q.id, onExpired]);

  const facts = orderFacts(side, instrument, q, q.inputMode);
  const qty = BigInt(q.quantity);
  const after: Fact =
    side === 'BUY'
      ? { id: 'after', label: t('trade.afterBuy'), value: toman(holdings.cashIrr > BigInt(q.totalIrr) ? holdings.cashIrr - BigInt(q.totalIrr) : 0n) }
      : {
          id: 'after',
          label: tDynamic(`trade.afterSell.${instrument}`),
          value: qtyText(instrument, (instrument === 'GOLD_750' ? holdings.goldMg : holdings.coins) > qty ? (instrument === 'GOLD_750' ? holdings.goldMg : holdings.coins) - qty : 0n),
        };
  const held = side === 'BUY' ? t('trade.held.BUY') : tDynamic(`trade.held.${instrument}`);
  return (
    <ActionSheet
      isOpen
      busy={props.submitting}
      title={tDynamic(`trade.confirm.${side}`)}
      closeLabel={t('trade.close')}
      onClose={props.onCancel}
      footer={
        <>
          <Button variant="secondary" size="lg" isDisabled={props.submitting} onPress={props.onCancel}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={side === 'BUY' ? 'buy' : 'primary'}
            size="lg"
            loading={props.submitting}
            isDisabled={expired || props.submitting || !online}
            onPress={props.onSubmit}
          >
            {tDynamic(`trade.submit.${side}`)}
          </Button>
        </>
      }
    >
      <RateTile
        variant="sheet"
        icon={assetIcon(instrument, 20)}
        label={tDynamic(`trade.rate.${side}.${instrument}`)}
        value={formatToman(BigInt(q.priceToman))}
        unit={t('common.toman')}
        trailing={
          <QuoteTimer
            secondsLeft={seconds}
            totalSeconds={total}
            text={fillMessage(t('trade.seconds'), { n: toPersianDigits(seconds) })}
            aria-label={fillMessage(t('trade.timerLabel'), { n: toPersianDigits(seconds) })}
          />
        }
      />
      <FactList facts={[...facts.rows, after]}>
        <FactTotal label={facts.total.label} value={facts.total.value} unit={facts.total.unit} />
      </FactList>
      <p className="sg-sheet-note">
        <ClockIcon size={16} />
        <span>{fillMessage(t('trade.reviewNote'), { window: durationText(props.terms.reviewWindowSeconds), held })}</span>
      </p>
      {props.error && !expiredOnServer ? <InlineNotice tone="danger">{notCovered ? t('trade.notCovered') : errorText(props.error, t('common.error'))}</InlineNotice> : null}
    </ActionSheet>
  );
}

function PriceChangedDialog(props: {
  side: TradeSide;
  instrument: InstrumentCode;
  change: PriceChange;
  validitySeconds: number;
  renewing: boolean;
  onRenew: () => void;
  onCancel: () => void;
}) {
  const { oldPrice, newPrice, valid } = props.change;
  const online = useOnline();
  const diff = newPrice - oldPrice;
  const abs = diff < 0n ? -diff : diff;
  const sign = diff >= 0n ? '+' : '−';
  // Hundredths of a percent, rounded half away from zero, for display only.
  const hundredths = oldPrice > 0n ? (abs * 20_000n + oldPrice) / (2n * oldPrice) : 0n;
  const percent = `${sign}${toPersianDigits(`${(hundredths / 100n).toString()}٫${(hundredths % 100n).toString().padStart(2, '0')}`)}٪`;
  return (
    <NoticeDialog
      isOpen
      icon={<RefreshIcon size={28} />}
      title={t('trade.priceChanged')}
      description={valid ? t('trade.priceChangedText') : t('trade.priceChangedInvalid')}
      actions={
        <>
          {valid ? (
            <Button variant="primary" size="lg" fullWidth loading={props.renewing} isDisabled={props.renewing || !online} onPress={props.onRenew}>
              {t('trade.continueNewPrice')}
            </Button>
          ) : (
            <Button variant="primary" size="lg" fullWidth onPress={props.onCancel}>
              {t('trade.editAmount')}
            </Button>
          )}
          <Button variant="ghost" fullWidth onPress={props.onCancel}>
            {t('common.cancel')}
          </Button>
        </>
      }
      {...(valid
        ? {
            note: (
              <>
                <ClockIcon size={14} />
                <span>{fillMessage(t('trade.newPriceLock'), { window: durationText(props.validitySeconds) })}</span>
              </>
            ),
          }
        : {})}
    >
      <RateCompare
        kind={tDynamic(`trade.rateKind.${props.side}.${props.instrument}`)}
        oldLabel={t('trade.prevPrice')}
        oldValue={formatToman(oldPrice)}
        newLabel={t('trade.newPrice')}
        newValue={formatToman(newPrice)}
        unit={t('common.toman')}
        delta={{ amount: `${sign}${formatToman(abs)}`, percent }}
      />
    </NoticeDialog>
  );
}

/* ───────── TradeClosed.dc.html ───────── */

function TradeClosed({
  side,
  instrument,
  status,
  wallet,
  header,
}: {
  side: TradeSide;
  instrument: InstrumentCode;
  status: MarketStatus;
  wallet: Wallet;
  header: ReactNode;
}) {
  const price = useApiQuery(['price', instrument, side], `/v1/prices/${instrument}?side=${side}`, publishedPriceResponseSchema);
  const next = status.nextOpenAt ? new Date(status.nextOpenAt) : null;
  const message =
    status.messageFa ??
    (next
      ? fillMessage(t('trade.closed.reopens'), { day: formatTehranJalali(next, 'EEEE d MMMM'), time: formatTehranJalali(next, 'HH:mm') })
      : t('trade.closed.later'));
  const p = price.data?.price;
  return (
    <Screen header={header}>
      <div className="trade__form">
        <section aria-label={t('trade.closed.status')} className="trade__closed">
          <div className="trade__closed-row">
            <ClockIcon size={22} className="trade__closed-icon" />
            <div className="trade__closed-text">
              <h1 className="trade__closed-title">{t('market.closed')}</h1>
              <p className="trade__closed-message">{message}</p>
            </div>
          </div>
        </section>
        {p ? (
          <RateTile
            variant="closed"
            icon={assetIcon(instrument, 20)}
            label={tDynamic(`trade.closed.lastPrice.${side}.${instrument}`)}
            value={formatToman(BigInt(p.priceToman))}
            unit={t('common.toman')}
            trailing={<span className="sg-rate-tile__time">{formatTehranJalali(new Date(p.publishedAt), 'EEEE HH:mm')}</span>}
          />
        ) : null}
        <section className="trade__holdings">
          <SectionHeader title={t('trade.closed.holdings')} />
          <ItemList variant="inset" className="sg-item-list--compact">
            <ItemRow
              icon={<WalletIcon size={22} />}
              iconTone="cash"
              title={t('wallet.cashWallet')}
              value={<Amount size="sm" value={formatTomanFromRial(wallet.irr.available)} unit={t('common.toman')} />}
            />
            <ItemRow
              icon={<GoldIcon size={22} />}
              iconTone="gold"
              title={t('trade.closed.gold')}
              value={<Amount size="sm" value={formatGramsFromMg(BigInt(wallet.goldMg.available))} unit={t('unit.grams')} />}
            />
            <ItemRow
              icon={<CoinIcon size={22} />}
              iconTone="gold"
              title={t('wallet.coin')}
              value={<Amount size="sm" value={toPersianDigits(wallet.coins.available)} unit={t('unit.coins')} />}
            />
          </ItemList>
        </section>
      </div>
    </Screen>
  );
}

/* ───────── After submit: pending, rejected, receipt ───────── */

function OrderOutcome(props: {
  side: TradeSide;
  instrument: InstrumentCode;
  orderId: string;
  /** The submitted quote's input mode (the order view does not carry it). */
  inputMode: 'TOMAN' | 'QUANTITY';
  onRetry: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [receivedAt] = useState(() => Date.now());
  const flash = useFlash();
  const order = useApiQuery(['order', props.orderId], `/v1/orders/${props.orderId}`, orderResponseSchema, {
    refetchInterval: (q) => (q.state.data && !WAITING.has(q.state.data.order.status) ? false : 2_000),
  });
  const wallet = useApiQuery(['wallet'], '/v1/wallet', walletResponseSchema);
  useCustomerStream({ order: [['order', props.orderId]] });
  const status = order.data?.order.status;
  useEffect(() => {
    if (!status || WAITING.has(status)) return;
    haptic(status === 'FAILED' ? 'error' : 'success');
    void queryClient.invalidateQueries({ queryKey: ['wallet'] });
  }, [status, queryClient]);
  const now = useTick(status !== undefined && WAITING.has(status));
  const home = () => void navigate({ to: '/', replace: true });
  const { side, instrument } = props;
  const copy = useCopy(flash.show);

  if (order.isError) {
    return (
      <Screen header={<CloseHeader title={t('trade.statusTitle')} />}>
        <ErrorState onRetry={() => void order.refetch()} />
      </Screen>
    );
  }
  if (!order.data) {
    return (
      <Screen header={<CloseHeader title={t('trade.statusTitle')} />}>
        <Skeleton height={120} />
        <Skeleton height={200} />
      </Screen>
    );
  }
  const o = order.data.order;
  const qty = BigInt(o.quantity);
  const { inputMode } = props;

  if (WAITING.has(o.status)) {
    const left = msLeft(o.reviewDeadline, o.now, receivedAt, now);
    const windowMs = Math.max(1, Date.parse(o.reviewDeadline) - Date.parse(o.createdAt));
    const secs = Math.ceil(left / 1000);
    const clock = toPersianDigits(`${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`);
    const facts = orderFacts(side, instrument, o, inputMode);
    const rows: Fact[] = [
      { id: 'rate', label: tDynamic(`trade.lockedRate.${instrument}`), value: tomanWhole(BigInt(o.priceToman)) },
      ...facts.rows,
      { id: 'total', label: facts.total.label, value: `${facts.total.value} ${facts.total.unit}` },
    ];
    const heldText =
      side === 'BUY'
        ? fillMessage(t('trade.heldCash'), { amount: formatTomanFromRial(o.totalIrr) })
        : fillMessage(t('trade.heldMetal'), { amount: qtyText(instrument, qty) });
    return (
      <Screen
        header={<CloseHeader title={t('trade.statusTitle')} />}
        footer={
          <ScreenFooter>
            <Button variant="secondary" size="lg" fullWidth onPress={home}>
              {t('trade.backHome')}
            </Button>
          </ScreenFooter>
        }
      >
        <div className="trade__outcome">
          <OutcomeHero
            kind="pending"
            status={t('trade.awaiting')}
            title={tDynamic(`trade.placed.${side}.${instrument}`)}
            value={qtyFigure(instrument, qty)}
            unit={qtyUnit(instrument)}
          />
          <CountdownCard
            title={t('trade.finalizing')}
            subtitle={o.status === 'UNDER_REVIEW' ? t('trade.underReview') : t('trade.notifyNote')}
            time={clock}
            timeLabel={fillMessage(t('trade.timeLeft'), { time: clock })}
            percent={(left / windowMs) * 100}
          />
          <FactCard>
            <FactList facts={rows} />
          </FactCard>
          <NoteLine icon={<LockIcon size={18} />}>{heldText}</NoteLine>
        </div>
      </Screen>
    );
  }

  if (o.status === 'FAILED') {
    return (
      <Screen
        header={<CloseHeader title={t('trade.statusTitle')} />}
        footer={
          <ScreenFooter>
            <Button variant={side === 'BUY' ? 'buy' : 'primary'} size="lg" fullWidth onPress={props.onRetry}>
              {t('trade.newPriceOrder')}
            </Button>
            <Button variant="ghost" fullWidth onPress={home}>
              {t('trade.backHome')}
            </Button>
          </ScreenFooter>
        }
      >
        <div className="trade__outcome">
          <OutcomeHero
            kind="failed"
            status={t('trade.failed')}
            value={side === 'BUY' ? formatTomanFromRial(o.totalIrr) : qtyFigure(instrument, qty)}
            unit={side === 'BUY' ? t('common.toman') : qtyUnit(instrument)}
            message={tDynamic(`trade.refund.${side === 'BUY' ? 'IRR' : instrument}`)}
          />
          <ReasonCard label={t('trade.reason')}>{tDynamic(`orderOutcome.${o.outcomeReason ?? 'OTHER'}`)}</ReasonCard>
          <NoteLine icon={<InfoIcon size={18} />}>{t('trade.retryNote')}</NoteLine>
        </div>
      </Screen>
    );
  }

  const w = wallet.data?.wallet;
  const balance = w ? (instrument === 'GOLD_750' ? BigInt(w.goldMg.available) : BigInt(w.coins.available)) : null;
  const rows: Fact[] = [
    { id: 'rate', label: tDynamic(`trade.unitRate.${instrument}`), value: tomanWhole(BigInt(o.priceToman)) },
    side === 'BUY'
      ? { id: 'paid', label: t('trade.paid'), value: toman(o.totalIrr) }
      : { id: 'sold', label: tDynamic(`trade.soldQty.${instrument}`), value: qtyText(instrument, qty) },
    { id: 'fee', label: fillMessage(t('trade.feeRow'), { fee: formatFeePercent(o.feePpm) }), value: tomanWhole(BigInt(o.feeToman)) },
    {
      id: 'balance',
      label: tDynamic(`trade.${side === 'BUY' ? 'newBalance' : 'leftBalance'}.${instrument}`),
      value: balance === null ? '—' : qtyText(instrument, balance),
    },
  ];
  const at = new Date(o.decidedAt ?? o.createdAt);
  return (
    <Screen
      header={<CloseHeader title={t('trade.receiptTitle')} />}
      footer={
        <ScreenFooter>
          <Button variant="primary" size="lg" fullWidth onPress={home}>
            {t('trade.backHome')}
          </Button>
        </ScreenFooter>
      }
    >
      <div className="trade__outcome">
        <OutcomeHero
          kind="done"
          status={tDynamic(`trade.success.${side}`)}
          value={side === 'BUY' ? qtyFigure(instrument, qty) : formatTomanFromRial(o.totalIrr)}
          unit={side === 'BUY' ? qtyUnit(instrument) : t('common.toman')}
          message={side === 'BUY' ? tDynamic(`trade.doneMsg.BUY.${instrument}`) : t('trade.doneMsg.SELL')}
        />
        <FactCard>
          <FactList facts={rows}>
            <FactCodeRow
              label={t('trade.trackingCode')}
              code={o.humanCode}
              copyLabel={t('tx.copyCode')}
              onCopy={() => copy(o.humanCode, t('tx.copied'))}
            />
            <div className="sg-fact">
              <span>{t('trade.time')}</span>
              <span className="sg-fact__value sg-fact__value--text">
                {fillMessage(t('trade.atTime'), { date: formatTehranJalali(at, 'd MMMM yyyy'), time: formatTehranJalali(at, 'HH:mm') })}
              </span>
            </div>
          </FactList>
        </FactCard>
      </div>
      {flash.message ? <FlashToast>{flash.message}</FlashToast> : null}
    </Screen>
  );
}
