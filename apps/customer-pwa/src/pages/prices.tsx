import {
  newIdempotencyKey,
  PRICE_HISTORY_RANGES,
  priceAlertListResponseSchema,
  priceHistoryResponseSchema,
  publishedPriceResponseSchema,
  tradeTermsResponseSchema,
  type InstrumentCode,
  type PriceAlertDirection,
  type PriceAlertView,
  type PriceHistoryRange,
} from '@sharghi/contracts';
import {
  fillMessage,
  formatGramsFromMg,
  formatSignedPercent,
  formatTehranJalali,
  formatToman,
  formatTomanFromRial,
  normaliseDigits,
  t,
  tDynamic,
  toPersianDigits,
} from '@sharghi/i18n';
import { asPpm, changeHundredthsOfPercent, computeBuyByQuantity, computeBuyByToman } from '@sharghi/money';
import {
  AlarmIcon,
  AppBar,
  Button,
  BuyGoldIcon,
  ChevronIcon,
  CoinIcon,
  FieldBox,
  FieldError,
  FlashToast,
  GoldIcon,
  IconButton,
  InfoIcon,
  ScreenFooter,
  SellGoldIcon,
  Skeleton,
  StatusBadge,
} from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useRouter, useSearch } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { api, ApiError, useApiQuery, useCustomerStream } from '../api.js';
import { ErrorState, Screen } from './common.js';

/* PriceDetail.dc.html (gold), PriceCoin.dc.html (coin) and PriceAlert.dc.html. */

export const PRICE_SLUG = { gold: 'GOLD_750', coin: 'EMAMI_COIN' } as const;
export type PriceSlug = keyof typeof PRICE_SLUG;
const SLUG_OF: Record<InstrumentCode, PriceSlug> = { GOLD_750: 'gold', EMAMI_COIN: 'coin' };

/** The board's sample amounts for "how much gold does my money buy" (Toman). */
const PRESETS_TOMAN = [1_000_000n, 5_000_000n, 10_000_000n] as const;

function usePrice(instrument: InstrumentCode) {
  const q = useApiQuery(['prices', 'BUY', instrument], `/v1/prices/${instrument}`, publishedPriceResponseSchema, {
    refetchInterval: 30_000,
  });
  useCustomerStream({ price: [['prices', 'BUY', instrument], ['prices', 'BUY']] });
  return q;
}

function useTerms(instrument: InstrumentCode) {
  return useApiQuery(
    ['trade-terms', instrument, 'BUY'],
    `/v1/quotes/terms?instrument=${instrument}&side=BUY`,
    tradeTermsResponseSchema,
  );
}

/** "۰٫۵٪" from 5000 ppm. */
function percentOfPpm(ppm: bigint): string {
  const hundredths = ppm / 100n;
  const whole = hundredths / 100n;
  const frac = (hundredths % 100n).toString().padStart(2, '0').replace(/0+$/, '');
  return toPersianDigits(frac ? `${whole}٫${frac}٪` : `${whole}٪`);
}

function minutesOf(seconds: number): string {
  return toPersianDigits(Math.max(1, Math.ceil(seconds / 60)));
}

/* ───────── chart ───────── */

const CHART_W = 320;
const CHART_H = 168;
const TOP = 12;
const BOTTOM = 156;

interface ChartPoint {
  at: Date;
  price: bigint;
}

/** Tooltip line under the value: "امروز · ۱۴:۳۰", "۲۱ آبان", "آذر ۱۴۰۴"; the last point is "اکنون". */
function pointLabel(range: PriceHistoryRange, at: Date, last: boolean, now: Date): string {
  if (last) return t('prices.now');
  if (range === 'day') {
    const sameDay = formatTehranJalali(at, 'yyyy/MM/dd') === formatTehranJalali(now, 'yyyy/MM/dd');
    return `${sameDay ? t('prices.today') : t('prices.yesterday')} · ${formatTehranJalali(at, 'HH:mm')}`;
  }
  if (range === 'year') return formatTehranJalali(at, 'MMMM yyyy');
  return formatTehranJalali(at, 'd MMMM');
}

/** Labels under the chart, oldest on the left (the axis is LTR like the board). */
function axisLabels(range: PriceHistoryRange, points: readonly ChartPoint[]): string[] {
  const n = points.length;
  if (n === 0) return [];
  const count = range === 'day' || range === 'year' ? 5 : 4;
  const picks = [...new Set(Array.from({ length: count }, (_, k) => Math.round((k * (n - 1)) / (count - 1))))];
  return picks.map((i, k) => {
    const at = points[i]!.at;
    if (range === 'day') return i === n - 1 ? t('prices.now') : formatTehranJalali(at, 'HH:mm');
    if (range === 'year') return formatTehranJalali(at, k === 0 ? 'MMMM yyyy' : 'MMMM');
    return formatTehranJalali(at, 'd MMMM');
  });
}

function PriceChart({ instrument, name }: { instrument: InstrumentCode; name: string }) {
  const [range, setRange] = useState<PriceHistoryRange>('day');
  const [hover, setHover] = useState<number | null>(null);
  const q = useApiQuery(
    ['price-history', instrument, range],
    `/v1/prices/${instrument}/history?range=${range}`,
    priceHistoryResponseSchema,
    { refetchInterval: 60_000 },
  );
  const points: ChartPoint[] = useMemo(
    () => (q.data?.history.points ?? []).map((p) => ({ at: new Date(p.at), price: BigInt(p.priceToman) })),
    [q.data],
  );
  const now = new Date();
  // A single point is drawn as a flat line across the range.
  const drawn = points.length === 1 ? [points[0]!, points[0]!] : points;
  const n = drawn.length;
  const hi = points.reduce((a, p) => (p.price > a ? p.price : a), points[0]?.price ?? 0n);
  const lo = points.reduce((a, p) => (p.price < a ? p.price : a), points[0]?.price ?? 0n);
  const y = (price: bigint) =>
    hi === lo ? (TOP + BOTTOM) / 2 : TOP + (Number(hi - price) / Number(hi - lo)) * (BOTTOM - TOP);
  const x = (i: number) => (n <= 1 ? CHART_W : (i / (n - 1)) * CHART_W);
  const line = drawn.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p.price).toFixed(1)}`).join(' ');
  const area = n > 0 ? `${line} L${CHART_W} ${CHART_H} L0 ${CHART_H} Z` : '';
  const i = hover === null ? n - 1 : Math.max(0, Math.min(n - 1, hover));
  const pct = n <= 1 ? 100 : (i / (n - 1)) * 100;
  const tipTransform = pct < 18 ? 'translateX(-8px)' : pct > 82 ? 'translateX(calc(-100% + 8px))' : 'translateX(-50%)';
  const longRange = tDynamic(`prices.rangeLong.${range}`);
  const shown = drawn[i];
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setHover(Math.round(((e.clientX - box.left) / box.width) * (n - 1)));
  };

  return (
    <div className="price-card">
      <div role="tablist" aria-label={t('prices.rangeTabs')} className="price-tabs">
        {PRICE_HISTORY_RANGES.map((r) => (
          <button
            key={r}
            type="button"
            role="tab"
            aria-selected={r === range}
            className="price-tabs__tab sg-focusable"
            onClick={() => {
              setRange(r);
              setHover(null);
            }}
          >
            {tDynamic(`prices.range.${r}`)}
          </button>
        ))}
      </div>
      {q.isPending ? (
        <Skeleton height={CHART_H + 40} />
      ) : points.length === 0 || !shown ? (
        <p className="price-chart__empty">{t('prices.chartEmpty')}</p>
      ) : (
        <>
          <div
            className="price-chart"
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
          >
            <svg
              viewBox={`0 0 ${CHART_W} ${CHART_H}`}
              preserveAspectRatio="none"
              role="img"
              aria-label={fillMessage(t('prices.chartLabel'), {
                name,
                range: longRange,
                from: formatToman(points[0]!.price),
                to: formatToman(points[points.length - 1]!.price),
              })}
              className="price-chart__svg"
            >
              {[TOP, (TOP + BOTTOM) / 2, BOTTOM].map((gy) => (
                <line key={gy} x1="0" x2={CHART_W} y1={gy} y2={gy} className="price-chart__grid" vectorEffect="non-scaling-stroke" />
              ))}
              <path d={area} className="price-chart__area" />
              <line x1={x(i)} x2={x(i)} y1="0" y2={CHART_H} className="price-chart__cursor" vectorEffect="non-scaling-stroke" />
              <path d={line} className="price-chart__line" vectorEffect="non-scaling-stroke" />
            </svg>
            <span aria-hidden="true" className="price-chart__dot" style={{ left: `${pct}%`, top: `${y(shown.price) - 5}px` }} />
            <div className="price-chart__tip" style={{ left: `${pct}%`, transform: tipTransform }}>
              <span className="price-chart__tip-value">
                {formatToman(shown.price)} <span className="price-chart__tip-unit">{t('common.toman')}</span>
              </span>
              <span className="price-chart__tip-time">
                {pointLabel(range, shown.at, hover === null || i === n - 1, now)}
              </span>
            </div>
          </div>
          <div dir="ltr" className="price-chart__axis">
            {axisLabels(range, points).map((label, k) => (
              <span key={k}>{label}</span>
            ))}
          </div>
          <div className="price-chart__hint">
            <InfoIcon size={16} />
            <span>{t('prices.chartHint')}</span>
          </div>
          <div className="price-chart__extremes">
            <div>
              <span className="price-chart__extreme-label">{fillMessage(t('prices.highIn'), { range: longRange })}</span>
              <span className="price-chart__extreme-value">{formatToman(hi)}</span>
            </div>
            <div>
              <span className="price-chart__extreme-label">{fillMessage(t('prices.lowIn'), { range: longRange })}</span>
              <span className="price-chart__extreme-value">{formatToman(lo)}</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ───────── page pieces ───────── */

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="price-section">
      <div className="price-section__head">
        <h2 className="price-section__title">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function Faq({ items }: { items: ReadonlyArray<{ q: string; a: string }> }) {
  return (
    <div className="price-faq">
      {items.map((item, k) => (
        <details key={item.q} className="price-faq__item" {...(k === 0 ? { open: true } : {})}>
          <summary className="price-faq__q sg-focusable">
            <span>{item.q}</span>
            <span className="price-faq__chev">
              <ChevronIcon direction="down" size={18} />
            </span>
          </summary>
          <p className="price-faq__a">{item.a}</p>
        </details>
      ))}
    </div>
  );
}

/** "+۰٫۸۲٪" with the board's small triangle, then "۲۰۲٬۰۰۰ تومان گران‌تر از ۲۴ ساعت پیش". */
function Change24h({ priceToman, change }: { priceToman: bigint; change: bigint | null }) {
  if (change === null) return null;
  const h = changeHundredthsOfPercent(priceToman, change);
  const dir = change > 0n ? 'up' : change < 0n ? 'down' : 'flat';
  return (
    <div className="price-hero__change">
      {h !== null && dir !== 'flat' ? (
        <span className={`price-hero__pct price-hero__pct--${dir}`}>
          <svg width="7" height="7" viewBox="0 0 8 8" aria-hidden="true" className={dir === 'down' ? 'price-hero__tri--down' : undefined}>
            <path d="M4 1 7.5 7h-7z" fill="currentColor" />
          </svg>
          <bdi dir="ltr">{formatSignedPercent(h)}</bdi>
        </span>
      ) : null}
      <span className="price-hero__delta">
        {dir === 'flat'
          ? t('prices.flat24h')
          : `${formatToman(change < 0n ? -change : change)} ${dir === 'up' ? t('prices.up24h') : t('prices.down24h')}`}
      </span>
    </div>
  );
}

export function PriceDetailPage() {
  const { instrument: slug } = useParams({ strict: false }) as { instrument?: string };
  const navigate = useNavigate();
  const router = useRouter();
  const instrument: InstrumentCode = slug === 'coin' ? 'EMAMI_COIN' : 'GOLD_750';
  const gold = instrument === 'GOLD_750';
  const price = usePrice(instrument);
  const terms = useTerms(instrument);
  const [preset, setPreset] = useState(2);
  const title = gold ? t('prices.titleGold') : t('prices.titleCoin');

  const header = (
    <AppBar
      title={title}
      backLabel={t('common.back')}
      onBack={() => {
        if (router.history.length > 1) router.history.back();
        else void navigate({ to: '/' });
      }}
      end={
        <IconButton
          aria-label={t('prices.makeAlert')}
          icon={<AlarmIcon />}
          onPress={() => void navigate({ to: '/price-alerts', search: { asset: SLUG_OF[instrument] } })}
        />
      }
    />
  );
  const footer = (
    <ScreenFooter gap={8}>
      <div className="price-actions">
        <Button
          variant="secondary"
          size="lg"
          fullWidth
          iconStart={<SellGoldIcon size={18} />}
          onPress={() => void navigate({ to: '/sell/$instrument', params: { instrument: SLUG_OF[instrument] } })}
        >
          {t('prices.sell')}
        </Button>
        <Button
          variant="buy"
          size="lg"
          fullWidth
          iconStart={<BuyGoldIcon size={18} />}
          onPress={() => void navigate({ to: '/buy/$instrument', params: { instrument: SLUG_OF[instrument] } })}
        >
          {gold ? t('prices.buyGold') : t('prices.buyCoin')}
        </Button>
      </div>
    </ScreenFooter>
  );

  if (price.isError && !(price.error instanceof ApiError && price.error.status === 401)) {
    return (
      <Screen header={header}>
        <ErrorState onRetry={() => void price.refetch()} />
      </Screen>
    );
  }
  const p = price.data?.price;
  const tm = terms.data?.terms;
  const priceToman = p ? BigInt(p.priceToman) : null;
  const feePpm = tm ? BigInt(tm.feePpm) : null;
  const fee = feePpm !== null ? percentOfPpm(feePpm) : '…';
  const minutes = tm ? minutesOf(tm.reviewWindowSeconds) : '…';

  let converted: string | null = null;
  if (priceToman !== null && feePpm !== null) {
    if (gold) {
      const amounts = computeBuyByToman({ payToman: PRESETS_TOMAN[preset]!, priceTomanPerUnit: priceToman, feePpm: asPpm(feePpm), unit: 'GOLD' });
      converted = formatGramsFromMg(amounts.quantity);
    } else {
      const amounts = computeBuyByQuantity({ quantity: 1n, priceTomanPerUnit: priceToman, feePpm: asPpm(feePpm), unit: 'COIN' });
      converted = formatTomanFromRial(amounts.totalIrr);
    }
  }
  const presetLabel = (toman: bigint) => `${toPersianDigits((toman / 1_000_000n).toString())} ${t('prices.million')}`;

  const faq = gold
    ? [
        { q: t('prices.faq.karatQ'), a: t('prices.faq.karatA') },
        { q: t('prices.faq.minQ'), a: fillMessage(t('prices.faq.minA'), { min: tm ? formatToman(BigInt(tm.minNotionalToman)) : '…' }) },
        { q: t('prices.faq.deliveryGoldQ'), a: t('prices.faq.deliveryA') },
        { q: t('prices.faq.sellQ'), a: t('prices.faq.sellA') },
        { q: t('prices.faq.waitQ'), a: fillMessage(t('prices.faq.waitA'), { minutes }) },
      ]
    : [
        { q: t('prices.faq.coinQ'), a: t('prices.faq.coinA') },
        { q: t('prices.faq.sealQ'), a: t('prices.faq.sealA') },
        { q: t('prices.faq.deliveryCoinQ'), a: t('prices.faq.deliveryA') },
        { q: t('prices.faq.sellQ'), a: t('prices.faq.sellA') },
        { q: t('prices.faq.waitQ'), a: fillMessage(t('prices.faq.waitA'), { minutes }) },
      ];

  return (
    <Screen header={header} footer={footer} gap={24}>
      <section aria-label={t('prices.current')} className="price-hero">
        <div className="price-hero__top">
          <span className="price-hero__label">{t('prices.youBuyAt')}</span>
          {p?.stale ? (
            <StatusBadge tone="warning">{t('trade.priceStale')}</StatusBadge>
          ) : (
            <span className="price-hero__live">
              <span className="price-hero__live-dot" />
              <span>{t('prices.live')}</span>
            </span>
          )}
        </div>
        {p && priceToman !== null ? (
          <>
            <div className="price-hero__figure">
              <span className="price-hero__value-wrap">
                <span className="price-hero__value">{formatToman(priceToman)}</span>
                <span className="price-hero__unit">{t('common.toman')}</span>
              </span>
              <span className="price-hero__per">{gold ? t('prices.perGram') : t('prices.perCoin')}</span>
            </div>
            <Change24h priceToman={priceToman} change={p.change24hToman === null ? null : BigInt(p.change24hToman)} />
          </>
        ) : (
          <Skeleton height={68} />
        )}
      </section>

      <Section title={gold ? t('prices.convTitle') : t('prices.coinTitle')}>
        <div className="price-card">
          {gold ? (
            <div role="radiogroup" aria-label={t('prices.convPresets')} className="price-presets">
              {PRESETS_TOMAN.map((toman, k) => (
                <button
                  key={toman.toString()}
                  type="button"
                  role="radio"
                  aria-checked={k === preset}
                  className="price-presets__chip sg-focusable"
                  onClick={() => setPreset(k)}
                >
                  {presetLabel(toman)}
                </button>
              ))}
            </div>
          ) : null}
          <div className={gold ? 'price-conv price-conv--ruled' : 'price-conv'}>
            <span className="price-conv__label">
              {gold ? fillMessage(t('prices.convWith'), { amount: presetLabel(PRESETS_TOMAN[preset]!) }) : t('prices.coinNeed')}
            </span>
            <span className="price-conv__result">
              <span className="price-conv__value">≈ {converted ?? '…'}</span>
              <span className="price-conv__unit">{gold ? t('prices.convUnit') : t('common.toman')}</span>
            </span>
          </div>
          <p className="price-note">{fillMessage(gold ? t('prices.feeNoteGold') : t('prices.feeNoteCoin'), { fee })}</p>
        </div>
      </Section>

      <Section title={t('prices.chartTitle')}>
        <PriceChart instrument={instrument} name={gold ? t('alerts.gold') : t('alerts.coin')} />
      </Section>

      <Section title={t('prices.faqTitle')}>
        <Faq items={faq} />
      </Section>

      <Section title={t('prices.stepsTitle')}>
        <ol className="price-steps">
          {[t('prices.step1'), gold ? t('prices.step2Gold') : t('prices.step2Coin'), fillMessage(t('prices.step3'), { minutes })].map(
            (text, k) => (
              <li key={k} className="price-steps__item">
                <span aria-hidden="true" className="price-steps__n">
                  {toPersianDigits(k + 1)}
                </span>
                <span className="price-steps__text">{text}</span>
              </li>
            ),
          )}
        </ol>
      </Section>
    </Screen>
  );
}

/* ───────── /price-alerts (PriceAlert.dc.html) ───────── */

/** The board's segmented choice: real radio inputs inside labels. */
function Segments<V extends string>({
  name,
  label,
  options,
  value,
  onChange,
}: {
  name: string;
  label: string;
  options: ReadonlyArray<{ value: V; label: string }>;
  value: V;
  onChange: (v: V) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="board-seg">
      {options.map((o) => (
        <label key={o.value} className="board-seg__item">
          <input
            type="radio"
            name={name}
            className="sg-sr-only"
            checked={o.value === value}
            onChange={() => onChange(o.value)}
          />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

function BoardSwitch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="board-switch">
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        className="sg-sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="board-switch__track" aria-hidden="true">
        <span className="board-switch__knob" />
      </span>
    </label>
  );
}

/** Digits typed in the target box (Persian or Latin, separators ignored) → ASCII digits. */
function targetDigits(raw: string): string {
  return normaliseDigits(raw).replace(/\D/g, '').replace(/^0+/, '').slice(0, 15);
}

function AlertRow({
  alert,
  isNew,
  busy,
  onToggle,
}: {
  alert: PriceAlertView;
  isNew: boolean;
  busy: boolean;
  onToggle: (active: boolean) => void;
}) {
  const gold = alert.instrument === 'GOLD_750';
  const name = gold ? t('alerts.gold') : t('alerts.coin');
  const cond = fillMessage(alert.direction === 'ABOVE' ? t('alerts.aboveShort') : t('alerts.belowShort'), {
    price: formatToman(BigInt(alert.targetToman)),
  });
  const sub = alert.triggeredAt && !alert.active ? `${cond} · ${t('alerts.reached')}` : cond;
  return (
    <div className="alert-row">
      <span className="alert-row__tile">{gold ? <GoldIcon size={22} /> : <CoinIcon size={22} />}</span>
      <span className="alert-row__body">
        <span className="alert-row__text">
          <span className="alert-row__title">{name}</span>
          <span className="alert-row__sub">{sub}</span>
        </span>
        <span className="alert-row__end">
          {isNew ? (
            <span className="alert-row__new">
              <span className="alert-row__new-dot" />
              <span>{t('alerts.new')}</span>
            </span>
          ) : (
            <BoardSwitch
              label={fillMessage(t('alerts.switch'), { name, cond })}
              checked={alert.active}
              disabled={busy}
              onChange={onToggle}
            />
          )}
        </span>
      </span>
    </div>
  );
}

export function PriceAlertPage() {
  const router = useRouter();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const search = useSearch({ from: '/price-alerts' });
  const [instrument, setInstrument] = useState<InstrumentCode>(search.asset === 'coin' ? 'EMAMI_COIN' : 'GOLD_750');
  const [direction, setDirection] = useState<PriceAlertDirection>('ABOVE');
  const [raw, setRaw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);
  const [newId, setNewId] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const price = usePrice(instrument);
  const list = useApiQuery(['price-alerts'], '/v1/price-alerts', priceAlertListResponseSchema);
  useEffect(() => () => clearTimeout(timer.current), []);

  const showFlash = (text: string) => {
    clearTimeout(timer.current);
    setFlash(text);
    timer.current = setTimeout(() => setFlash(null), 2400);
  };
  const digits = targetDigits(raw);
  const current = price.data ? BigInt(price.data.price.priceToman) : null;
  const max = list.data?.maxActive ?? 0;

  async function submit() {
    setError(null);
    if (!digits) {
      setError(t('alerts.err.empty'));
      return;
    }
    const target = BigInt(digits);
    if (current !== null && (direction === 'ABOVE' ? current >= target : current <= target)) {
      setError(direction === 'ABOVE' ? t('alerts.err.reachedAbove') : t('alerts.err.reachedBelow'));
      return;
    }
    setBusy(true);
    try {
      const res = (await api('/v1/price-alerts', {
        method: 'POST',
        body: { instrument, direction, targetToman: digits },
        idempotencyKey: newIdempotencyKey(),
      })) as { alert: { id: string } };
      setNewId(res.alert.id);
      setRaw('');
      showFlash(t('alerts.created'));
      await queryClient.invalidateQueries({ queryKey: ['price-alerts'] });
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      setError(
        code === 'ALERT_TARGET_REACHED'
          ? direction === 'ABOVE'
            ? t('alerts.err.reachedAbove')
            : t('alerts.err.reachedBelow')
          : code === 'LIMIT_EXCEEDED'
            ? fillMessage(t('alerts.err.limit'), { max: toPersianDigits(max) })
            : code === 'PRICE_STALE'
              ? t('alerts.err.noPrice')
              : t('alerts.err.generic'),
      );
    } finally {
      setBusy(false);
    }
  }

  async function toggle(alert: PriceAlertView, active: boolean) {
    setToggling(alert.id);
    try {
      await api(`/v1/price-alerts/${alert.id}/active`, { method: 'POST', body: { active }, idempotencyKey: newIdempotencyKey() });
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      showFlash(
        code === 'ALERT_TARGET_REACHED'
          ? alert.direction === 'ABOVE'
            ? t('alerts.err.reachedAbove')
            : t('alerts.err.reachedBelow')
          : code === 'LIMIT_EXCEEDED'
            ? fillMessage(t('alerts.err.limit'), { max: toPersianDigits(max) })
            : t('alerts.err.toggle'),
      );
    } finally {
      setToggling(null);
      await queryClient.invalidateQueries({ queryKey: ['price-alerts'] });
    }
  }

  const header = (
    <AppBar
      title={t('alerts.title')}
      backLabel={t('common.back')}
      onBack={() => {
        if (router.history.length > 1) router.history.back();
        else void navigate({ to: '/prices/$instrument', params: { instrument: SLUG_OF[instrument] } });
      }}
    />
  );
  const footer = (
    <ScreenFooter gap={8}>
      <Button variant="primary" size="lg" fullWidth isPending={busy} onPress={() => void submit()}>
        {t('alerts.submit')}
      </Button>
    </ScreenFooter>
  );
  const alerts = list.data?.alerts ?? [];

  return (
    <Screen header={header} footer={footer} gap={24}>
      <p className="alert-intro">{t('alerts.intro')}</p>
      <div className="alert-form">
        <div className="alert-form__group">
          <span className="alert-form__label">{t('alerts.asset')}</span>
          <Segments
            name="asset"
            label={t('alerts.asset')}
            value={instrument}
            onChange={(v) => {
              setInstrument(v);
              setError(null);
            }}
            options={[
              { value: 'GOLD_750', label: t('alerts.gold') },
              { value: 'EMAMI_COIN', label: t('alerts.coin') },
            ]}
          />
        </div>
        <div className="alert-form__group">
          <span className="alert-form__label">{t('alerts.when')}</span>
          <Segments
            name="cond"
            label={t('alerts.condition')}
            value={direction}
            onChange={(v) => {
              setDirection(v);
              setError(null);
            }}
            options={[
              { value: 'ABOVE', label: t('alerts.above') },
              { value: 'BELOW', label: t('alerts.below') },
            ]}
          />
        </div>
        <div className="alert-form__group">
          <label htmlFor="alert-target" className="alert-form__label alert-form__label--strong">
            {t('alerts.target')}
          </label>
          <FieldBox state={error ? 'invalid' : 'default'}>
            <input
              id="alert-target"
              inputMode="numeric"
              autoComplete="off"
              enterKeyHint="done"
              value={digits ? formatToman(BigInt(digits)) : ''}
              onChange={(e) => {
                setRaw(e.target.value);
                setError(null);
              }}
              aria-invalid={error !== null}
              aria-describedby={error ? 'alert-target-now alert-target-error' : 'alert-target-now'}
              className="sg-field-box__input"
            />
            <span className="alert-form__suffix">{t('common.toman')}</span>
          </FieldBox>
          <p id="alert-target-now" className="alert-form__hint">
            {current !== null ? fillMessage(t('alerts.currentPrice'), { price: formatToman(current) }) : ' '}
          </p>
          {error ? <FieldError id="alert-target-error">{error}</FieldError> : null}
        </div>
      </div>
      {alerts.length > 0 ? (
        <section className="price-section">
          <div className="price-section__head">
            <h2 className="price-section__title">{t('alerts.listTitle')}</h2>
          </div>
          <div className="alert-list">
            {alerts.map((a) => (
              <AlertRow
                key={a.id}
                alert={a}
                isNew={a.id === newId}
                busy={toggling === a.id}
                onToggle={(active) => void toggle(a, active)}
              />
            ))}
          </div>
        </section>
      ) : null}
      {flash ? <FlashToast>{flash}</FlashToast> : null}
    </Screen>
  );
}
