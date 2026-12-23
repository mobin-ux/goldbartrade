import {
  deliveryListResponseSchema,
  deliveryOptionsResponseSchema,
  deliveryResponseSchema,
  type DeliveryDay,
  type DeliveryGallery,
  type DeliveryOptions,
  type DeliveryView,
  type InstrumentCode,
} from '@sharghi/contracts';
import { fillMessage, formatGramsFromMg, formatTehranJalali, formatToman, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import {
  Alert,
  Button,
  CalendarIcon,
  CoinIcon,
  ConfirmDialog,
  DeliveryIcon,
  DetailCard,
  DetailRow,
  FieldError,
  FlashToast,
  GoldIcon,
  InfoIcon,
  ItemList,
  ItemRow,
  MoneyHero,
  NoteLine,
  ScreenFooter,
  SectionHeader,
  Skeleton,
  StoreIcon,
} from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { ApiError, api, useApiQuery, useMoneyMutation } from '../api.js';
import { useOnline } from '../online.js';
import { haptic } from '../haptics.js';
import { BackHeader, CloseHeader, ErrorState, Screen, useFlash } from './common.js';

/* Delivery.dc.html (booking) and DeliveryDone.dc.html (the booked delivery). */

/** Board copy for a slot hour: "۱۰" on the hour, "۱۰:۳۰" otherwise (Tehran time). */
function slotHour(iso: string): string {
  const d = new Date(iso);
  return formatTehranJalali(d, formatTehranJalali(d, 'mm') === '۰۰' ? 'H' : 'H:mm');
}

export function slotText(start: string, end: string): string {
  return fillMessage(t('delivery.slot'), { from: slotHour(start), to: slotHour(end) });
}

/** "دوشنبه ۲۶ آبان" for a Tehran calendar date `yyyy-mm-dd` (noon avoids any day shift). */
export function dayText(date: string): string {
  return formatTehranJalali(new Date(`${date}T12:00:00+03:30`), 'EEEE d MMMM');
}

function grams(mg: bigint): string {
  return formatGramsFromMg(mg);
}

function galleryLine(g: DeliveryGallery): string | null {
  const parts = [g.address, g.hours].filter((x): x is string => x !== null && x.trim() !== '');
  return parts.length > 0 ? parts.join('، ') : null;
}

function deliveryErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    const known = tDynamic(`delivery.error.${err.code}`);
    if (known !== `delivery.error.${err.code}`) return known;
    return `${t('common.error')} (${err.code})`;
  }
  return t('common.error');
}

/** The board's choice chip: a real radio inside a label (struck through when disabled). */
export function ChipGroup<V extends string>({
  name,
  label,
  options,
  value,
  onChange,
}: {
  name: string;
  label: string;
  options: ReadonlyArray<{ value: V; label: string; disabled?: boolean }>;
  value: V | null;
  onChange: (v: V) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="choice-chips">
      {options.map((o) => (
        <label key={o.value} className="choice-chip">
          <input
            type="radio"
            name={name}
            className="sg-sr-only"
            checked={o.value === value}
            disabled={o.disabled ?? false}
            onChange={() => onChange(o.value)}
          />
          <span className="choice-chip__label">{o.label}</span>
        </label>
      ))}
    </div>
  );
}

function AssetChoice({
  value,
  onChange,
  options,
}: {
  value: InstrumentCode;
  onChange: (v: InstrumentCode) => void;
  options: DeliveryOptions;
}) {
  const items: ReadonlyArray<{ id: InstrumentCode; icon: ReactNode; title: string; note: string }> = [
    {
      id: 'GOLD_750',
      icon: <GoldIcon size={22} />,
      title: t('delivery.gold'),
      note: fillMessage(t('delivery.balanceGold'), { grams: grams(BigInt(options.gold.availableMg)) }),
    },
    {
      id: 'EMAMI_COIN',
      icon: <CoinIcon size={22} />,
      title: t('delivery.coin'),
      note: fillMessage(t('delivery.balanceCoin'), { count: toPersianDigits(options.coin.available) }),
    },
  ];
  return (
    <div role="radiogroup" aria-label={t('delivery.what')} className="sg-tiles">
      {items.map((it) => (
        <label key={it.id} className="sg-tile">
          <input
            type="radio"
            name="delivery-asset"
            checked={value === it.id}
            onChange={() => onChange(it.id)}
            className="sg-tile__radio"
          />
          <span aria-hidden="true" className="sg-tile__icon delivery__asset-icon">
            {it.icon}
          </span>
          <span className="sg-tile__text">
            <span className="sg-tile__title">{it.title}</span>
            <span className="sg-tile__subtitle" dir="auto">
              {it.note}
            </span>
          </span>
        </label>
      ))}
    </div>
  );
}

function Stepper({ value, max, onChange }: { value: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="delivery__count">
      <span className="delivery__label">{t('delivery.count')}</span>
      <div className="delivery__stepper">
        <Button variant="secondary" size="sm" isDisabled={value <= 1} onPress={() => onChange(value - 1)} aria-label={t('delivery.countLess')}>
          −
        </Button>
        <output className="delivery__stepper-value" aria-live="polite">
          {toPersianDigits(String(value))}
        </output>
        <Button variant="secondary" size="sm" isDisabled={value >= max} onPress={() => onChange(value + 1)} aria-label={t('delivery.countMore')}>
          +
        </Button>
      </div>
    </div>
  );
}

function SummaryCard({ rows }: { rows: ReadonlyArray<{ label: string; value: string }> }) {
  return (
    <DetailCard>
      {rows.map((r) => (
        <DetailRow key={r.label} label={r.label}>
          {r.value}
        </DetailRow>
      ))}
    </DetailCard>
  );
}

function GalleryCard({ gallery }: { gallery: DeliveryGallery }) {
  const line = galleryLine(gallery);
  return (
    <div className="delivery__place">
      <span className="delivery__place-icon" aria-hidden="true">
        <StoreIcon size={22} />
      </span>
      <span className="sg-tile__text">
        <span className="sg-tile__title">{gallery.name}</span>
        {line ? <span className="sg-tile__subtitle">{line}</span> : null}
      </span>
    </div>
  );
}

function OpenDeliveries({ list }: { list: readonly DeliveryView[] }) {
  const navigate = useNavigate();
  const open = list.filter((d) => d.status === 'REQUESTED' || d.status === 'READY');
  if (open.length === 0) return null;
  return (
    <section className="delivery__section">
      <SectionHeader title={t('delivery.yours')} />
      <ItemList variant="inset">
        {open.map((d) => (
          <ItemRow
            key={d.id}
            icon={d.instrument === 'GOLD_750' ? <GoldIcon size={22} /> : <CoinIcon size={22} />}
            iconTone="gold"
            title={amountLine(d)}
            note={`${dayText(tehranDate(d.slotStart))}، ${slotText(d.slotStart, d.slotEnd)}`}
            value={tDynamic(`delivery.done.${d.status}`)}
            chevron
            onPress={() => void navigate({ to: '/delivery/$id', params: { id: d.id } })}
          />
        ))}
      </ItemList>
    </section>
  );
}

/** Tehran calendar date of an instant, `yyyy-mm-dd` in Latin digits. */
function tehranDate(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

function amountLine(d: DeliveryView): string {
  if (d.instrument === 'GOLD_750') return `${grams(BigInt(d.quantity))} ${t('wallet.gram')}`;
  return fillMessage(t('delivery.nCoins'), { n: toPersianDigits(d.quantity) });
}

/* ───────── /delivery (Delivery.dc.html) ───────── */

export function DeliveryPage() {
  const options = useApiQuery(['delivery-options'], '/v1/deliveries/options', deliveryOptionsResponseSchema);
  const list = useApiQuery(['deliveries'], '/v1/deliveries', deliveryListResponseSchema);
  const header = <BackHeader title={t('delivery.title')} backTo="/assets" />;
  if (options.isError) {
    return (
      <Screen header={header} gap={24}>
        <ErrorState onRetry={() => void options.refetch()} />
      </Screen>
    );
  }
  if (!options.data) {
    return (
      <Screen header={header} gap={24}>
        <Skeleton height={140} />
        <Skeleton height={200} />
      </Screen>
    );
  }
  const o = options.data.options;
  if (!o.open) {
    return (
      <Screen header={header} gap={24}>
        <p className="delivery__intro">{t('delivery.intro')}</p>
        <Alert tone="info" title={t('delivery.closedTitle')}>
          {t('delivery.closed')}
        </Alert>
        <OpenDeliveries list={list.data?.deliveries ?? []} />
      </Screen>
    );
  }
  return <BookingForm options={o} header={header} deliveries={list.data?.deliveries ?? []} />;
}

function BookingForm({ options: o, header, deliveries }: { options: DeliveryOptions; header: ReactNode; deliveries: readonly DeliveryView[] }) {
  const online = useOnline();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const goldMg = BigInt(o.gold.availableMg);
  const coins = BigInt(o.coin.available);
  const sizes = o.gold.sizes.map((s) => BigInt(s.sizeMg));
  const smallest = sizes.length > 0 ? sizes.reduce((a, b) => (b < a ? b : a)) : null;
  const goldPossible = smallest !== null && goldMg >= smallest;

  const [instrument, setInstrument] = useState<InstrumentCode>(goldPossible || coins === 0n ? 'GOLD_750' : 'EMAMI_COIN');
  const fitting = sizes.filter((s) => s <= goldMg);
  const [sizeMg, setSizeMg] = useState<string | null>(fitting.length > 0 ? fitting[fitting.length - 1]!.toString() : null);
  const [count, setCount] = useState(1);
  const firstOpenDay = o.days.find((d) => d.slots.some((s) => !s.full)) ?? o.days[0];
  const [day, setDay] = useState<string | null>(firstOpenDay?.date ?? null);
  const [slot, setSlot] = useState<string | null>(null);

  const gold = instrument === 'GOLD_750';
  const size = gold && sizeMg ? BigInt(sizeMg) : null;
  const maxCount = Math.max(
    0,
    Math.min(o.maxItems, Number(gold ? (size ? goldMg / size : 0n) : coins)),
  );
  const n = Math.min(count, Math.max(maxCount, 1));
  const feeEach = gold ? (o.gold.sizes.find((s) => s.sizeMg === sizeMg)?.feeToman ?? null) : o.coin.feeToman;
  const feeTotal = feeEach === null ? null : BigInt(feeEach) * BigInt(n);
  const cashShort = feeTotal !== null && feeTotal > BigInt(o.cashAvailableToman);

  const selectedDay: DeliveryDay | undefined = o.days.find((d) => d.date === day);
  const slotOk = selectedDay?.slots.some((s) => s.start === slot && !s.full) ?? false;

  const book = useMoneyMutation((_vars: undefined, key) =>
    api(
      '/v1/deliveries',
      {
        method: 'POST',
        idempotencyKey: key,
        body: {
          instrument,
          ...(gold && sizeMg ? { barSizeMg: sizeMg } : {}),
          count: n,
          slotStart: slot,
        },
      },
      deliveryResponseSchema,
    ),
  );

  let blocker: string | null = null;
  if (gold && !goldPossible) blocker = fillMessage(t('delivery.notEnoughGold'), { grams: smallest ? grams(smallest) : '…' });
  else if (!gold && coins === 0n) blocker = t('delivery.notEnoughCoin');
  else if (cashShort) blocker = t('delivery.notEnoughCash');

  const canSubmit = blocker === null && maxCount >= 1 && (!gold || size !== null) && slotOk && feeTotal !== null;

  const quantity = gold ? (size ?? 0n) * BigInt(n) : BigInt(n);
  const rows = [
    {
      label: t('delivery.toYou'),
      value: gold
        ? fillMessage(t('delivery.toYouBars'), {
            grams: grams(quantity),
            bars: n === 1 ? t('delivery.oneBar') : fillMessage(t('delivery.nBars'), { n: toPersianDigits(String(n)) }),
          })
        : fillMessage(t('delivery.nCoins'), { n: toPersianDigits(String(n)) }),
    },
    {
      label: t('delivery.remaining'),
      value: gold
        ? `${grams(goldMg - quantity >= 0n ? goldMg - quantity : 0n)} ${t('wallet.gram')}`
        : fillMessage(t('delivery.nPieces'), { n: toPersianDigits(String(coins - quantity >= 0n ? coins - quantity : 0n)) }),
    },
    { label: t('delivery.fee'), value: feeTotal === null ? '—' : fillMessage(t('delivery.feeValue'), { toman: formatToman(feeTotal) }) },
  ];

  const submit = () =>
    book.mutate(undefined, {
      onSuccess: (res) => {
        void queryClient.invalidateQueries({ queryKey: ['wallet'] });
        void queryClient.invalidateQueries({ queryKey: ['deliveries'] });
        void queryClient.invalidateQueries({ queryKey: ['delivery-options'] });
        haptic('success');
        void navigate({ to: '/delivery/$id', params: { id: res.delivery.id }, replace: true });
      },
      onError: (err) => {
        if (err instanceof ApiError && (err.code === 'DELIVERY_SLOT_FULL' || err.code === 'DELIVERY_SLOT_INVALID')) {
          setSlot(null);
          void queryClient.invalidateQueries({ queryKey: ['delivery-options'] });
        }
      },
    });

  const footer = (
    <ScreenFooter gap={8}>
      {book.isError ? <FieldError id="delivery-error">{deliveryErrorText(book.error)}</FieldError> : null}
      <Button variant="primary" size="lg" fullWidth isDisabled={!canSubmit || book.isPending || !online} onPress={submit}>
        {t('delivery.submit')}
      </Button>
    </ScreenFooter>
  );

  return (
    <Screen header={header} gap={24} footer={footer}>
      <p className="delivery__intro">{t('delivery.intro')}</p>
      <section className="delivery__section">
        <SectionHeader title={t('delivery.what')} />
        <div className="delivery__stack">
          <AssetChoice
            value={instrument}
            options={o}
            onChange={(v) => {
              setInstrument(v);
              setCount(1);
            }}
          />
          {gold ? (
            <div className="delivery__group">
              <span className="delivery__label">{t('delivery.barSize')}</span>
              <ChipGroup
                name="delivery-size"
                label={t('delivery.barSize')}
                value={sizeMg}
                onChange={(v) => {
                  setSizeMg(v);
                  setCount(1);
                }}
                options={sizes.map((s) => ({
                  value: s.toString(),
                  label: fillMessage(t('delivery.grams'), { grams: formatGramsShort(s) }),
                  disabled: s > goldMg,
                }))}
              />
              <p className="delivery__hint">{t('delivery.sizeHint')}</p>
            </div>
          ) : null}
          {maxCount > 1 ? <Stepper value={n} max={maxCount} onChange={setCount} /> : null}
          <SummaryCard rows={rows} />
          {blocker ? (
            <NoteLine icon={<InfoIcon size={18} />}>{blocker}</NoteLine>
          ) : null}
        </div>
      </section>
      <section className="delivery__section">
        <SectionHeader title={t('delivery.place')} />
        <GalleryCard gallery={o.gallery} />
      </section>
      <section className="delivery__section">
        <SectionHeader title={t('delivery.when')} />
        {o.days.length === 0 ? (
          <p className="delivery__hint">{t('delivery.noSlots')}</p>
        ) : (
          <div className="delivery__stack delivery__stack--12">
            <ChipGroup
              name="delivery-day"
              label={t('delivery.dayGroup')}
              value={day}
              onChange={(v) => {
                setDay(v);
                setSlot(null);
              }}
              options={o.days.map((d) => ({ value: d.date, label: dayText(d.date), disabled: d.slots.every((s) => s.full) }))}
            />
            {selectedDay ? (
              <ChipGroup
                name="delivery-time"
                label={t('delivery.timeGroup')}
                value={slot}
                onChange={setSlot}
                options={selectedDay.slots.map((s) => ({ value: s.start, label: slotText(s.start, s.end), disabled: s.full }))}
              />
            ) : null}
            <p className="delivery__hint">{t('delivery.fullHint')}</p>
          </div>
        )}
      </section>
      <OpenDeliveries list={deliveries} />
    </Screen>
  );
}

/** Bar size for a chip: "۱", "۲٫۵", "۵" (no trailing zeros, unlike the 3-decimal balance). */
function formatGramsShort(mg: bigint): string {
  const whole = mg / 1000n;
  const frac = (mg % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return toPersianDigits(frac ? `${whole}٫${frac}` : whole.toString());
}

/* ───────── /delivery/$id (DeliveryDone.dc.html) ───────── */

/** An iCalendar file for the booked slot, saved by the browser (no network call). */
function downloadCalendar(d: DeliveryView, gallery: DeliveryGallery): void {
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = (s: string) => s.replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const body = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Sharghi Gold//Delivery//FA',
    'BEGIN:VEVENT',
    `UID:${d.id}@sharghi-gold`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(d.slotStart)}`,
    `DTEND:${stamp(d.slotEnd)}`,
    `SUMMARY:${esc(fillMessage(t('delivery.done.calendarEvent'), { code: d.code }))}`,
    `LOCATION:${esc([gallery.name, gallery.address].filter(Boolean).join('، '))}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([body], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${d.code}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DeliveryDonePage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const flash = useFlash();
  const [confirming, setConfirming] = useState(false);
  const q = useApiQuery(['deliveries', id], `/v1/deliveries/${id}`, deliveryResponseSchema);
  const cancel = useMoneyMutation((_vars: undefined, key) =>
    api(`/v1/deliveries/${id}/cancel`, { method: 'POST', idempotencyKey: key, body: {} }),
  );
  const header = <CloseHeader title={t('delivery.done.title')} />;
  if (q.isError) {
    return (
      <Screen header={header} gap={20}>
        <ErrorState onRetry={() => void q.refetch()} />
      </Screen>
    );
  }
  if (!q.data) {
    return (
      <Screen header={header} gap={20}>
        <Skeleton height={120} />
        <Skeleton height={180} />
      </Screen>
    );
  }
  const { delivery: d, gallery } = q.data;
  const gold = d.instrument === 'GOLD_750';
  const open = d.status === 'REQUESTED' || d.status === 'READY';
  const value = gold ? grams(BigInt(d.quantity)) : toPersianDigits(d.quantity);
  const unit = gold ? t('wallet.gram') : t('wallet.piece');
  const message =
    d.status === 'CANCELLED'
      ? t('delivery.done.messageCancelled')
      : d.status === 'DELIVERED'
        ? t('delivery.done.messageDelivered')
        : gold
          ? t('delivery.done.messageGold')
          : t('delivery.done.messageCoin');
  const fee = BigInt(d.feeToman);

  const footer = (
    <ScreenFooter gap={4}>
      <Button variant="primary" size="lg" fullWidth onPress={() => void navigate({ to: '/', replace: true })}>
        {t('delivery.done.home')}
      </Button>
      {open ? (
        <Button
          variant="ghost"
          fullWidth
          iconStart={<CalendarIcon size={18} />}
          onPress={() => {
            downloadCalendar(d, gallery);
            flash.show(t('delivery.done.calendarAdded'));
          }}
        >
          {t('delivery.done.calendar')}
        </Button>
      ) : null}
      {open ? (
        <Button variant="danger-soft" fullWidth onPress={() => setConfirming(true)}>
          {t('delivery.cancel')}
        </Button>
      ) : null}
    </ScreenFooter>
  );

  return (
    <Screen header={header} gap={20} footer={footer}>
      <MoneyHero
        tone={d.status === 'CANCELLED' ? 'cancelled' : d.status === 'READY' ? 'pending' : 'done'}
        status={tDynamic(`delivery.done.${d.status}`)}
        value={value}
        unit={unit}
        message={message}
      />
      <DetailCard>
        <DetailRow label={t('delivery.done.time')}>
          {fillMessage(t('delivery.done.slotLine'), {
            day: dayText(tehranDate(d.slotStart)),
            from: slotHour(d.slotStart),
            to: slotHour(d.slotEnd),
          })}
        </DetailRow>
        <DetailRow label={t('delivery.done.place')}>{gallery.name}</DetailRow>
        <DetailRow label={t('delivery.fee')}>
          {fee === 0n ? '۰' : fillMessage(t('delivery.feeValue'), { toman: formatToman(fee) })}
        </DetailRow>
        <DetailRow label={t('delivery.done.code')} ltr>
          {d.code}
        </DetailRow>
      </DetailCard>
      {open ? (
        <NoteLine icon={<InfoIcon size={18} />}>
          {gold
            ? fillMessage(t('delivery.done.reservedGold'), { grams: value })
            : fillMessage(t('delivery.done.reservedCoin'), { n: value })}
        </NoteLine>
      ) : null}
      {open ? (
        <NoteLine icon={<DeliveryIcon size={18} />}>
          {d.status === 'READY' ? t('delivery.done.codeSent') : t('delivery.done.codeLater')}
        </NoteLine>
      ) : null}
      {flash.message ? <FlashToast>{flash.message}</FlashToast> : null}
      <ConfirmDialog
        isOpen={confirming}
        onCancel={() => setConfirming(false)}
        icon={<DeliveryIcon size={28} />}
        title={t('delivery.cancelTitle')}
        description={fillMessage(t('delivery.cancelText'), { what: `${value} ${unit}` })}
        cancelLabel={t('common.cancel')}
        confirmLabel={t('delivery.cancelAction')}
        busy={cancel.isPending}
        error={cancel.isError ? <FieldError id="delivery-cancel-error">{deliveryErrorText(cancel.error)}</FieldError> : null}
        onConfirm={() =>
          cancel.mutate(undefined, {
            onSuccess: () => {
              setConfirming(false);
              void queryClient.invalidateQueries({ queryKey: ['deliveries'] });
              void queryClient.invalidateQueries({ queryKey: ['delivery-options'] });
              void queryClient.invalidateQueries({ queryKey: ['wallet'] });
            },
          })
        }
      />
    </Screen>
  );
}
