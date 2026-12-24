import type {
  InstrumentCode,
  PricingChangeField,
  StaffMarketView,
  StaffPricingChange,
  StaffPricingIntraday,
  StaffPricingView,
} from '@sharghi/contracts';
import { asPpm, isPriceSpike, priceMovePpm } from '@sharghi/money';
import { fillMessage, formatPpmPercent, formatTehranJalali, formatToman, normaliseDigits, t, toPersianDigits, type MessageKey } from '@sharghi/i18n';
import { Alert, Button, Dialog, TextField } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { useStaffAction, useStaffQuery, useStaffStream } from '../api.js';
import * as I from '../icons.js';
import { sentOrApplied, useRuleText } from '../two-person.js';
import { AdmCard, AdmPageHead, Flash, LoadError, StatusDot, TableSkeleton, useFlash, type StatusDotTone } from './common.js';
import { ago } from './dashboard.js';

type InstrumentView = StaffPricingView['instruments'][number];
type SpreadField = 'buySpreadPpm' | 'sellSpreadPpm' | 'feePpm';

const PRICING_KEY = ['staff-pricing'] as const;
const CHANGES_KEY = ['staff-pricing-changes'] as const;
const SPREAD_FIELDS: readonly SpreadField[] = ['buySpreadPpm', 'sellSpreadPpm', 'feePpm'];
/** PROVISIONAL (UI-24): manual-price lengths offered in the dialog; the server takes any future time. */
const MANUAL_MINUTES = [15, 30, 60] as const;

const tomanText = (v: string | bigint): string => formatToman(typeof v === 'bigint' ? v : BigInt(v));
const clock = (iso: string): string => formatTehranJalali(new Date(iso), 'HH:mm');
/** Board hour labels drop the leading zero ("۹:۰۰"). */
const hourLabel = (iso: string): string => clock(iso).replace(/^۰(?=[۰-۹]:)/, '');
const hourMark = (iso: string): string => `${hourLabel(iso).split(':')[0] ?? ''}:۰۰`;

/**
 * Percent text typed by staff → ppm string, exactly (no floats): "0.5" → "5000". Up to four
 * decimals (1 ppm); anything else is refused rather than rounded.
 */
export function percentToPpm(raw: string): string | null {
  const s = normaliseDigits(raw.trim()).replace(/[٫/]/g, '.');
  const m = /^(\d{1,2})(?:\.(\d{0,4}))?$/.exec(s);
  if (!m) return null;
  const whole = BigInt(m[1] ?? '0');
  const frac = BigInt((m[2] ?? '').padEnd(4, '0'));
  return (whole * 10_000n + frac).toString();
}

/** ppm → the percent text an input starts with: 5000 → "0.50", 5050 → "0.505". */
export function ppmToPercentInput(ppm: string): string {
  const v = BigInt(ppm);
  const frac = (v % 10_000n).toString().padStart(4, '0').replace(/0{1,2}$/, '');
  return `${(v / 10_000n).toString()}.${frac}`;
}

/** Toman typed with any digits and separators → integer string, or null. */
function parseToman(raw: string): string | null {
  const s = normaliseDigits(raw).replace(/[\s,٬]/g, '');
  return /^[1-9][0-9]{0,15}$/.test(s) ? s : null;
}

function signed(diff: bigint): string {
  if (diff === 0n) return t('admin.pricing.noChange');
  return fillMessage(t('admin.pricing.delta'), { sign: diff > 0n ? '+' : '−', n: tomanText(diff > 0n ? diff : -diff) });
}

interface Preview {
  customerBuyToman: string;
  customerSellToman: string;
}

/** "+۲٫۱۰٪ نسبت به قیمت مرجع فعلی (…)": what a second person needs to spot a wrong digit. */
export function moveText(currentMid: string, nextMid: string): string {
  const move = priceMovePpm(BigInt(currentMid), BigInt(nextMid));
  return fillMessage(t('admin.pricing.manualMove'), { move: `${move > 0n ? '+' : ''}${formatPpmPercent(move)}`, mid: tomanText(currentMid) });
}

/** Server-computed customer prices for a mid and spreads (the client never prices). */
function usePreview(instrument: InstrumentCode, mid: string | null, buy: string | null, sell: string | null) {
  const ready = mid !== null && buy !== null && sell !== null;
  const q = useStaffQuery<{ preview: Preview }>(
    ['pricing-preview', instrument, mid, buy, sell],
    ready ? `/v1/staff/pricing/preview?instrument=${instrument}&midToman=${mid}&buySpreadPpm=${buy}&sellSpreadPpm=${sell}` : '',
    { enabled: ready },
  );
  return ready ? q.data?.preview : undefined;
}

function Field({ id, label, suffix, value, onChange, invalid, hint }: { id: string; label: string; suffix: string; value: string; onChange: (v: string) => void; invalid?: boolean; hint?: string }) {
  return (
    <div className="adm-field">
      <label htmlFor={id} className="adm-field__label">
        {label}
      </label>
      <div className="adm-inp" data-invalid={invalid ? 'true' : undefined}>
        <input id={id} dir="ltr" inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined} />
        <span className="adm-inp__suffix">{suffix}</span>
      </div>
      {hint ? <p className="adm-field__hint">{hint}</p> : null}
    </div>
  );
}

function liveLine(i: InstrumentView, now: string): { text: string; tone: 'live' | 'stale' | 'manual' } | null {
  const p = i.latest;
  if (!p) return null;
  if (p.source === 'MANUAL' && i.manual) return { text: fillMessage(t('admin.pricing.manualUntil'), { time: clock(i.manual.effectiveUntil) }), tone: 'manual' };
  const at = i.latestTick?.observedAt ?? p.publishedAt;
  return p.stale
    ? { text: fillMessage(t('admin.pricing.staleAgo'), { ago: ago(at, now) }), tone: 'stale' }
    : { text: fillMessage(t('admin.pricing.liveAgo'), { ago: ago(at, now) }), tone: 'live' };
}

/** One instrument card: mid, per-instrument spreads and fee, previewed customer prices. */
function InstrumentCard({ i, now, onManual, onFlash }: { i: InstrumentView; now: string; onManual: () => void; onFlash: (m: string) => void }) {
  const rule = useRuleText();
  const [text, setText] = useState<Record<SpreadField, string>>(() => ({
    buySpreadPpm: ppmToPercentInput(i.settings.buySpreadPpm),
    sellSpreadPpm: ppmToPercentInput(i.settings.sellSpreadPpm),
    feePpm: ppmToPercentInput(i.settings.feePpm),
  }));
  const action = useStaffAction([...CHANGES_KEY]);
  const ppm = { buySpreadPpm: percentToPpm(text.buySpreadPpm), sellSpreadPpm: percentToPpm(text.sellSpreadPpm), feePpm: percentToPpm(text.feePpm) };
  const valid = SPREAD_FIELDS.every((f) => ppm[f] !== null);
  const changed = SPREAD_FIELDS.filter((f) => ppm[f] !== null && ppm[f] !== i.settings[f]);
  const p = i.latest;
  const preview = usePreview(i.instrument, p?.midToman ?? null, ppm.buySpreadPpm, ppm.sellSpreadPpm);
  const buy = preview?.customerBuyToman ?? p?.customerBuyToman;
  const sell = preview?.customerSellToman ?? p?.customerSellToman;
  const live = liveLine(i, now);
  const step = tomanText(i.priceStepToman);
  const name = t(`instrument.${i.instrument}` as const);
  const headId = `pc-${i.instrument}`;

  async function submit() {
    if (changed.length === 0) {
      onFlash(t('admin.pricing.nothingChanged'));
      return;
    }
    const payload: Record<string, string> = { scope: i.instrument, instrumentCode: i.instrument };
    for (const f of changed) payload[f] = ppm[f] as string;
    const res = await action.run('/v1/staff/approvals', { type: 'UPDATE_SPREAD_FEE', payload });
    if (res) onFlash(sentOrApplied(res, 'admin.pricing.submitted'));
  }

  return (
    <AdmCard titleId={headId} title={name} caption={fillMessage(t(i.instrument === 'GOLD_750' ? 'admin.pricing.perGram' : 'admin.pricing.perCoin'), { step })} testId={`price-${i.instrument}`}>
      <div className="adm-card__body adm-pc">
        <div className="adm-pc__mid-row">
          <span className="adm-pc__mid">
            <span className="adm-caption">{t('admin.pricing.mid')}</span>
            <span className="adm-pc__mid-value">
              {`${p ? tomanText(p.midToman) : '—'} `}
              <span className="adm-pc__unit">{t('common.toman')}</span>
            </span>
          </span>
          {live ? (
            <span className={`adm-pc__live adm-pc__live--${live.tone}`}>
              <span className="adm-pc__live-dot" />
              {live.text}
            </span>
          ) : null}
        </div>
        <div className="adm-pc__inputs">
          {SPREAD_FIELDS.map((f) => (
            <Field
              key={f}
              id={`${i.instrument}-${f}`}
              label={t(`admin.pricing.field.${f}` as MessageKey)}
              suffix="٪"
              value={text[f]}
              invalid={ppm[f] === null}
              onChange={(v) => setText((s) => ({ ...s, [f]: v }))}
              {...(f === 'feePpm' ? { hint: t('admin.pricing.feeHint') } : {})}
            />
          ))}
        </div>
        {!valid ? <p className="adm-error-text">{t('admin.pricing.percentInvalid')}</p> : null}
        <div className="adm-pc__tiles">
          <div className="adm-tile adm-tile--buy">
            <span className="adm-tile__label">{t('admin.pricing.publishedBuy')}</span>
            <span className="adm-tile__value">{buy ? tomanText(buy) : '—'}</span>
            <span className="adm-caption">{buy && p ? signed(BigInt(buy) - BigInt(p.customerBuyToman)) : '—'}</span>
          </div>
          <div className="adm-tile adm-tile--sell">
            <span className="adm-tile__label">{t('admin.pricing.publishedSell')}</span>
            <span className="adm-tile__value">{sell ? tomanText(sell) : '—'}</span>
            <span className="adm-caption">{sell && p ? signed(BigInt(sell) - BigInt(p.customerSellToman)) : '—'}</span>
          </div>
        </div>
        {buy && sell ? <p className="adm-caption">{fillMessage(t('admin.pricing.gap'), { gap: tomanText(BigInt(buy) - BigInt(sell)), step })}</p> : null}
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
        <div className="adm-actions">
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            disabled={!valid || action.busy}
            onClick={() => void submit()}
          >
            <I.CheckCircleIcon />
            <span>{rule('admin.pricing.submitSecond')}</span>
          </button>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={onManual}>
            <I.PencilIcon />
            <span>{t('admin.pricing.manualOpen')}</span>
          </button>
        </div>
      </div>
    </AdmCard>
  );
}

/** Manual mid for a limited time: SET_MANUAL_PRICE, published only after the second approval. */
function ManualPriceDialog({ i, limitPpm, onClose, onFlash }: { i: InstrumentView; limitPpm: number; onClose: () => void; onFlash: (m: string) => void }) {
  const rule = useRuleText();
  const [mid, setMid] = useState(i.latest?.midToman ? tomanText(i.latest.midToman) : '');
  const [minutes, setMinutes] = useState<number>(MANUAL_MINUTES[0]);
  const action = useStaffAction([...CHANGES_KEY]);
  const midToman = parseToman(mid);
  const preview = usePreview(i.instrument, midToman, i.settings.buySpreadPpm, i.settings.sellSpreadPpm);
  const current = i.latest?.midToman ?? i.latestTick?.midToman ?? null;
  // the server decides again when the request is made and when it is approved
  const tooFar = midToman !== null && current !== null && isPriceSpike(BigInt(current), BigInt(midToman), asPpm(BigInt(limitPpm)));
  const name = t(`instrument.${i.instrument}` as const);

  async function submit() {
    if (!midToman) return;
    const effectiveUntil = new Date(Date.now() + minutes * 60_000).toISOString();
    const res = await action.run('/v1/staff/approvals', { type: 'SET_MANUAL_PRICE', payload: { instrumentCode: i.instrument, midToman, effectiveUntil } });
    if (res) {
      onFlash(sentOrApplied(res, 'admin.pricing.manualSubmitted'));
      onClose();
    }
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={fillMessage(t('admin.pricing.manualTitle'), { instrument: name })}
      description={rule('admin.pricing.manualText')}
      footerRow
      footer={
        <>
          <Button variant="secondary" onPress={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={action.busy} isDisabled={!midToman || tooFar || action.busy} onPress={() => void submit()}>
            {rule('admin.pricing.submitSecond')}
          </Button>
        </>
      }
    >
      <div className="adm-dialog-body">
        <TextField
          label={t('admin.pricing.mid')}
          value={mid}
          onChange={setMid}
          inputDir="ltr"
          inputMode="numeric"
          {...(mid && !midToman
            ? { errorMessage: t('admin.pricing.midInvalid'), isInvalid: true }
            : tooFar
              ? { errorMessage: fillMessage(t('admin.err.PRICE_MOVE_TOO_LARGE'), { limit: formatPpmPercent(BigInt(limitPpm)) }), isInvalid: true }
              : {})}
        />
        {midToman && current ? <p className="adm-caption">{moveText(current, midToman)}</p> : null}
        <fieldset className="adm-choices">
          <legend className="adm-field__label">{t('admin.pricing.manualDuration')}</legend>
          {MANUAL_MINUTES.map((m) => (
            <label key={m} className="adm-choice">
              <input type="radio" name="manual-minutes" checked={minutes === m} onChange={() => setMinutes(m)} />
              <span>{fillMessage(t('admin.pricing.minutes'), { n: toPersianDigits(m) })}</span>
            </label>
          ))}
        </fieldset>
        {preview ? (
          <p className="adm-caption">{fillMessage(t('admin.pricing.manualPreview'), { buy: tomanText(preview.customerBuyToman), sell: tomanText(preview.customerSellToman) })}</p>
        ) : null}
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
      </div>
    </Dialog>
  );
}

/** Today's mid (hourly), inside the band between the current sell and buy prices. */
function MidChart({ i }: { i: InstrumentView }) {
  const q = useStaffQuery<{ intraday: StaffPricingIntraday }>(['staff-pricing-intraday', i.instrument], `/v1/staff/pricing/intraday?instrument=${i.instrument}`, {
    refetchIntervalMs: 60_000,
  });
  const points = q.data?.intraday.points ?? [];
  const p = i.latest;
  const body: ReactNode = (() => {
    if (q.isLoading) return <TableSkeleton />;
    if (!p || points.length === 0) return <p className="adm-empty">{t('admin.pricing.chartEmpty')}</p>;
    // Chart geometry only (pixels), never money: Number() is safe here.
    const mid = Number(p.midToman);
    const buy = Number(p.customerBuyToman);
    const sell = Number(p.customerSellToman);
    const values = points.map((pt) => Number(pt.midToman));
    const band = Math.max(buy - mid, mid - sell, 1);
    const dev = Math.max(...values.map((v) => Math.abs(v - mid)));
    // the band sits at 11.5%–88.5% as on the board, unless today's mid went further out
    const half = Math.max(band, (dev * 38.5) / 46);
    const y = (v: number) => 50 - ((v - mid) / half) * 38.5;
    const x = (k: number) => (points.length === 1 ? 500 : (k / (points.length - 1)) * 1000);
    const path = values.map((v, k) => `${k === 0 ? 'M' : 'L'}${x(k).toFixed(1)} ${y(v).toFixed(2)}`).join(' ');
    const yBuy = y(buy);
    const ySell = y(sell);
    // hour marks under the plot: every other hourly point (the last point is the latest tick)
    const hourly = points.length > 1 ? points.slice(0, -1) : points;
    const labels = hourly.filter((_, k) => k % 2 === 0);
    return (
      <>
        <div dir="ltr" className="adm-chart">
          <div className="adm-chart__plot-col">
            <div className="adm-chart__plot">
              {[ySell, 50, yBuy].map((top) => (
                <span key={top} className="adm-chart__grid" style={{ top: `${top}%` }} />
              ))}
              <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true" className="adm-chart__svg">
                <rect x="0" y={yBuy} width="1000" height={Math.max(0, ySell - yBuy)} fill="var(--brand-gold-bg-subtle)" />
                <path d={path} fill="none" stroke="var(--text-primary)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
              <div className="adm-chart__hits">
                {points.map((pt, k) => (
                  <div key={pt.at} className="adm-chart__hit" tabIndex={0} aria-label={`${hourLabel(pt.at)} · ${t('admin.pricing.legendMid')}: ${tomanText(pt.midToman)}`}>
                    <span className="adm-chart__dot" style={{ top: `calc(${y(values[k]!).toFixed(2)}% - 4px)` }} />
                    <span className="adm-chart__tip" dir="rtl" style={{ top: `calc(${y(values[k]!).toFixed(2)}% - 40px)` }}>
                      {hourLabel(pt.at)} · {tomanText(pt.midToman)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="adm-chart__hours">
              {labels.map((pt) => (
                <span key={pt.at} className="adm-caption">
                  {hourMark(pt.at)}
                </span>
              ))}
            </div>
          </div>
          <div className="adm-chart__axis">
            <span style={{ top: `calc(${ySell}% - 9px)` }}>{tomanText(p.customerSellToman)}</span>
            <span style={{ top: 'calc(50% - 9px)' }}>{tomanText(p.midToman)}</span>
            <span style={{ top: `calc(${yBuy}% - 9px)` }}>{tomanText(p.customerBuyToman)}</span>
          </div>
        </div>
        <div className="adm-legend">
          <span className="adm-legend__item">
            <span className="adm-legend__swatch" style={{ background: 'var(--text-primary)' }} />
            <span>{t('admin.pricing.legendMid')}</span>
          </span>
          <span className="adm-legend__item">
            <span className="adm-legend__swatch" style={{ background: 'var(--brand-gold-bg)' }} />
            <span>{t('admin.pricing.legendRange')}</span>
          </span>
        </div>
      </>
    );
  })();
  return (
    <AdmCard titleId="pc-t" title={t('admin.pricing.chartTitle')}>
      <div className="adm-card__body">{body}</div>
    </AdmCard>
  );
}

interface SourceRow {
  id: string;
  name: MessageKey;
  role: MessageKey;
  last: string | null;
  diff: string | null;
  updated: string | null;
  status: MessageKey;
  tone: StatusDotTone;
}

/** Price sources for the gold feed. There is no backup source yet (UI-23): the row says so. */
function SourcesCard({ i, now }: { i: InstrumentView; now: string }) {
  const tick = i.latestTick;
  const mid = i.latest?.midToman ?? null;
  const manualOn = i.latest?.source === 'MANUAL' && i.manual !== null;
  const primaryStale = !tick || i.latest?.stale === true;
  const diffText = (v: string): string => {
    if (!mid) return '—';
    const d = ((BigInt(v) - BigInt(mid)) * 1_000_000n) / BigInt(mid);
    return `${d > 0n ? '+' : ''}${formatPpmPercent(d)}`;
  };
  const rows: SourceRow[] = [
    {
      id: 'primary',
      name: 'admin.pricing.src.primary',
      role: 'admin.pricing.role.primary',
      last: tick ? tomanText(tick.midToman) : null,
      diff: tick ? diffText(tick.midToman) : null,
      updated: tick ? ago(tick.observedAt, now) : null,
      status: primaryStale ? 'admin.pricing.status.stale' : manualOn ? 'admin.pricing.status.ready' : 'admin.pricing.status.active',
      tone: primaryStale ? 'warning' : manualOn ? 'neutral' : 'success',
    },
    { id: 'backup', name: 'admin.pricing.src.backup', role: 'admin.pricing.role.backup', last: null, diff: null, updated: null, status: 'admin.pricing.status.notConnected', tone: 'neutral' },
    {
      id: 'manual',
      name: 'admin.pricing.src.manual',
      role: 'admin.pricing.role.manual',
      last: manualOn && i.manual ? tomanText(i.manual.midToman) : null,
      diff: manualOn && i.manual ? diffText(i.manual.midToman) : null,
      updated: manualOn && i.latest ? ago(i.latest.publishedAt, now) : null,
      status: manualOn ? 'admin.pricing.status.active' : 'admin.pricing.status.off',
      tone: manualOn ? 'success' : 'neutral',
    },
  ];
  return (
    <AdmCard titleId="src-t" title={t('admin.pricing.sources')} caption={t('admin.pricing.sourcesHint')} flushTable>
      <div className="adm-hscroll">
        <table className="adm-tbl" aria-label={t('admin.pricing.sources')}>
          <thead>
            <tr>
              <th scope="col">{t('admin.pricing.col.source')}</th>
              <th scope="col">{t('admin.pricing.col.role')}</th>
              <th scope="col" className="adm-tbl__end">{t('admin.pricing.col.last')}</th>
              <th scope="col" className="adm-tbl__end adm-o1">{t('admin.pricing.col.diff')}</th>
              <th scope="col" className="adm-tbl__end">{t('admin.pricing.col.updated')}</th>
              <th scope="col">{t('admin.pricing.col.status')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{t(r.name)}</td>
                <td>{t(r.role)}</td>
                <td className="adm-tbl__end">{r.last ?? '—'}</td>
                <td className="adm-tbl__end adm-o1" dir="ltr">{r.diff ?? '—'}</td>
                <td className="adm-tbl__end">{r.updated ?? '—'}</td>
                <td>
                  <StatusDot tone={r.tone}>{t(r.status)}</StatusDot>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdmCard>
  );
}

const SECONDS_FIELDS: ReadonlySet<PricingChangeField> = new Set(['stalenessSeconds', 'quoteValiditySeconds']);

function fieldValue(field: PricingChangeField, v: string): string {
  return SECONDS_FIELDS.has(field) ? `${toPersianDigits(v)} ${t('admin.pricing.seconds')}` : formatPpmPercent(v);
}

/** "اسپرد خرید طلا ۰٫۴۵٪ ← ۰٫۵۰٪", as on the board's history rows. */
export function changeText(c: StaffPricingChange): string {
  if (c.kind === 'MANUAL_PRICE' && c.manual && c.instrument) {
    return fillMessage(t('admin.pricing.manualFor'), { instrument: t(`admin.pricing.short.${c.instrument}` as const), n: toPersianDigits(c.manual.minutes) });
  }
  const scope = c.instrument ? ` ${t(`admin.pricing.short.${c.instrument}` as const)}` : '';
  return c.fields
    .map((f) => {
      const name = `${t(`admin.pricing.field.${f.field}` as MessageKey)}${c.kind === 'RULE' ? '' : scope}`;
      return f.from === null ? `${name} ${fieldValue(f.field, f.to)}` : `${name} ${fieldValue(f.field, f.from)} ← ${fieldValue(f.field, f.to)}`;
    })
    .join(' · ');
}

const STATE_TONE: Record<StaffPricingChange['state'], StatusDotTone> = {
  PUBLISHED: 'success',
  ACTIVE: 'success',
  PENDING: 'warning',
  REJECTED: 'danger',
  EXPIRED: 'neutral',
};

function dayClock(iso: string, now: string): string {
  const day = (d: string) => formatTehranJalali(new Date(d), 'yyyy/MM/dd');
  const today = day(now);
  const yesterday = day(new Date(Date.parse(now) - 86_400_000).toISOString());
  const d = day(iso);
  const prefix = d === today ? t('tx.today') : d === yesterday ? t('tx.yesterday') : d;
  return `${prefix} ${clock(iso)}`;
}

function HistoryCard({ now }: { now: string }) {
  const q = useStaffQuery<{ changes: StaffPricingChange[] }>([...CHANGES_KEY], '/v1/staff/pricing/changes', { refetchIntervalMs: 30_000 });
  return (
    <AdmCard titleId="ph-t" title={t('admin.pricing.history')} flushTable>
      {q.isLoading ? (
        <div className="adm-card__body">
          <TableSkeleton />
        </div>
      ) : q.error ? (
        <div className="adm-card__body">
          <LoadError error={q.error} />
        </div>
      ) : (q.data?.changes.length ?? 0) === 0 ? (
        <p className="adm-empty adm-card__body">{t('admin.pricing.historyEmpty')}</p>
      ) : (
        <div className="adm-hscroll">
          <table className="adm-tbl" aria-label={t('admin.pricing.historyAria')}>
            <thead>
              <tr>
                <th scope="col">{t('admin.pricing.col.time')}</th>
                <th scope="col">{t('admin.pricing.col.change')}</th>
                <th scope="col">{t('admin.pricing.col.maker')}</th>
                <th scope="col" className="adm-o1">{t('admin.pricing.col.checker')}</th>
                <th scope="col">{t('admin.pricing.col.status')}</th>
              </tr>
            </thead>
            <tbody>
              {q.data?.changes.map((c) => (
                <tr key={c.id}>
                  <td>{dayClock(c.at, now)}</td>
                  <td>{changeText(c)}</td>
                  <td>{c.makerName}</td>
                  <td className="adm-o1">{c.checkerName ?? '—'}</td>
                  <td>
                    <StatusDot tone={STATE_TONE[c.state]}>{t(`admin.pricing.state.${c.state}` as const)}</StatusDot>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdmCard>
  );
}

type RuleId = 'stale' | 'spike' | 'quote' | 'manualMax' | 'maxSpreadFee';
const RULES: ReadonlyArray<{ id: RuleId; key: string; title: MessageKey; hint: MessageKey; unit: 'seconds' | 'percent' }> = [
  { id: 'stale', key: 'pricing.staleness_seconds', title: 'admin.pricing.rule.stale', hint: 'admin.pricing.rule.staleHint', unit: 'seconds' },
  { id: 'spike', key: 'pricing.spike_ppm_per_minute', title: 'admin.pricing.rule.spike', hint: 'admin.pricing.rule.spikeHint', unit: 'percent' },
  { id: 'quote', key: 'trading.quote_validity_seconds', title: 'admin.pricing.rule.quote', hint: 'admin.pricing.rule.quoteHint', unit: 'seconds' },
  { id: 'manualMax', key: 'pricing.manual_max_move_ppm', title: 'admin.pricing.rule.manualMax', hint: 'admin.pricing.rule.manualMaxHint', unit: 'percent' },
  { id: 'maxSpreadFee', key: 'pricing.max_spread_fee_ppm', title: 'admin.pricing.rule.maxSpreadFee', hint: 'admin.pricing.rule.maxSpreadFeeHint', unit: 'percent' },
];

const percentNumber = (raw: string): number | null => {
  const ppm = percentToPpm(raw);
  return ppm === null ? null : Number(ppm);
};

/** Pricing rules: each change is an UPDATE_SETTING_MONEY request for the second approval. */
function RulesCard({ view, onFlash }: { view: StaffPricingView; onFlash: (m: string) => void }) {
  const rule = useRuleText();
  const current: Record<RuleId, number> = {
    stale: view.settings.stalenessSeconds,
    spike: view.settings.spikePpmPerMinute,
    quote: view.settings.quoteValiditySeconds,
    manualMax: view.settings.manualMaxMovePpm,
    maxSpreadFee: view.settings.maxSpreadFeePpm,
  };
  const [text, setText] = useState<Record<RuleId, string>>(() => ({
    stale: String(current.stale),
    spike: ppmToPercentInput(String(current.spike)),
    quote: String(current.quote),
    manualMax: ppmToPercentInput(String(current.manualMax)),
    maxSpreadFee: ppmToPercentInput(String(current.maxSpreadFee)),
  }));
  const action = useStaffAction([...CHANGES_KEY]);
  const parsed: Record<RuleId, number | null> = {
    stale: /^[1-9][0-9]{0,4}$/.test(normaliseDigits(text.stale.trim())) ? Number(normaliseDigits(text.stale.trim())) : null,
    spike: percentNumber(text.spike),
    quote: /^[1-9][0-9]{0,4}$/.test(normaliseDigits(text.quote.trim())) ? Number(normaliseDigits(text.quote.trim())) : null,
    manualMax: percentNumber(text.manualMax),
    maxSpreadFee: percentNumber(text.maxSpreadFee),
  };
  const valid = RULES.every((r) => parsed[r.id] !== null);
  const changed = RULES.filter((r) => parsed[r.id] !== null && parsed[r.id] !== current[r.id]);

  async function submit() {
    let last: Record<string, unknown> = {};
    for (const r of changed) {
      const res = await action.run('/v1/staff/approvals', { type: 'UPDATE_SETTING_MONEY', payload: { key: r.key, value: parsed[r.id] } });
      if (!res) return;
      last = res;
    }
    onFlash(sentOrApplied(last, 'admin.pricing.rule.submitted'));
  }

  return (
    <AdmCard titleId="rl-t" title={t('admin.pricing.rules')}>
      <div className="adm-card__body adm-rules">
        {RULES.map((r) => (
          <div key={r.id} className="adm-rule">
            <div className="adm-rule__text">
              <label htmlFor={`rule-${r.id}`} className="adm-rule__title">
                {t(r.title)}
              </label>
              <p className="adm-rule__hint">{t(r.hint)}</p>
            </div>
            <div className="adm-rule__control">
              <div className="adm-inp adm-inp--rule" data-invalid={parsed[r.id] === null ? 'true' : undefined}>
                <input id={`rule-${r.id}`} dir="ltr" inputMode="decimal" value={text[r.id]} onChange={(e) => setText((s) => ({ ...s, [r.id]: e.target.value }))} />
                <span className="adm-inp__suffix">{r.unit === 'seconds' ? t('admin.pricing.seconds') : '٪'}</span>
              </div>
            </div>
          </div>
        ))}
        <div className="adm-rule">
          <div className="adm-rule__text">
            <span className="adm-rule__title">{t('admin.pricing.rule.extra')}</span>
            <p className="adm-rule__hint">{t('admin.pricing.rule.extraHint')}</p>
          </div>
          <div className="adm-rule__control">
            <Link to="/market" className="adm-btn adm-btn--ghost adm-btn--sm">
              <span>{t('admin.pricing.rule.edit')}</span>
            </Link>
          </div>
        </div>
        {!valid ? <p className="adm-error-text">{t('admin.pricing.rule.invalid')}</p> : null}
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
        {changed.length > 0 && valid ? (
          <div className="adm-actions adm-rules__submit">
            <button type="button" className="adm-btn adm-btn--primary" disabled={action.busy} onClick={() => void submit()}>
              <I.CheckCircleIcon />
              <span>{rule('admin.pricing.submitSecond')}</span>
            </button>
          </div>
        ) : null}
      </div>
    </AdmCard>
  );
}

/** "توقف قیمت‌دهی" = the global kill switch (UI-22): customers can neither buy nor sell. */
function StopPricingButton() {
  const market = useStaffQuery<{ market: StaffMarketView }>(['staff-market'], '/v1/staff/market');
  const action = useStaffAction(['staff-market']);
  const [open, setOpen] = useState(false);
  const killed = market.data?.market.status.closedReason === 'GLOBAL_KILL';
  return (
    <>
      <button type="button" className={`adm-btn ${killed ? 'adm-btn--primary' : 'adm-btn--danger-soft'}`} disabled={!market.data} onClick={() => setOpen(true)}>
        <I.PowerIcon />
        <span>{killed ? t('admin.pricing.resume') : t('admin.pricing.stop')}</span>
      </button>
      <Dialog
        isOpen={open}
        onOpenChange={setOpen}
        role="alertdialog"
        title={killed ? t('admin.pricing.resumeTitle') : t('admin.pricing.stopTitle')}
        description={killed ? t('admin.pricing.resumeText') : t('admin.pricing.stopText')}
        footerRow
        footer={
          <>
            <Button variant="secondary" onPress={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant={killed ? 'primary' : 'danger'}
              loading={action.busy}
              isDisabled={action.busy}
              onPress={() =>
                void action.run('/v1/staff/market', { kill: { scope: 'GLOBAL', enabled: !killed } }, 'PATCH').then((res) => {
                  if (res) setOpen(false);
                })
              }
            >
              {killed ? t('admin.pricing.resume') : t('admin.pricing.stop')}
            </Button>
          </>
        }
      >
        {action.error ? <Alert tone="danger" title={action.error} /> : null}
      </Dialog>
    </>
  );
}

export function PricingPage() {
  useStaffStream({ price: [[...PRICING_KEY], ['staff-shell'], ['staff-pricing-intraday']] });
  const q = useStaffQuery<{ pricing: StaffPricingView }>([...PRICING_KEY], '/v1/staff/pricing', { refetchIntervalMs: 15_000 });
  const [manualFor, setManualFor] = useState<InstrumentCode | null>(null);
  const flash = useFlash();
  const view = q.data?.pricing;
  const gold = view?.instruments.find((i) => i.instrument === 'GOLD_750') ?? view?.instruments[0];
  const manual = view?.instruments.find((i) => i.instrument === manualFor);

  return (
    <>
      <AdmPageHead title={t('admin.pricing')} subtitle={t('admin.pricing.subtitle')}>
        <StopPricingButton />
      </AdmPageHead>
      {q.isLoading ? <TableSkeleton /> : null}
      {q.error ? <LoadError error={q.error} /> : null}
      {view ? (
        <>
          <div className="adm-pc-grid">
            {view.instruments.map((i) => (
              // keyed by the current figures so an approved change refills the inputs
              <InstrumentCard
                key={`${i.instrument}:${i.settings.buySpreadPpm}:${i.settings.sellSpreadPpm}:${i.settings.feePpm}`}
                i={i}
                now={view.now}
                onManual={() => setManualFor(i.instrument)}
                onFlash={flash.show}
              />
            ))}
          </div>
          <div className="adm-split">
            <div className="adm-stack">
              {gold ? <MidChart i={gold} /> : null}
              {gold ? <SourcesCard i={gold} now={view.now} /> : null}
              <HistoryCard now={view.now} />
            </div>
            <div className="adm-stack">
              <RulesCard
                key={`${view.settings.stalenessSeconds}:${view.settings.spikePpmPerMinute}:${view.settings.quoteValiditySeconds}:${view.settings.manualMaxMovePpm}:${view.settings.maxSpreadFeePpm}`}
                view={view}
                onFlash={flash.show}
              />
            </div>
          </div>
          {manual ? <ManualPriceDialog i={manual} limitPpm={view.settings.manualMaxMovePpm} onClose={() => setManualFor(null)} onFlash={flash.show} /> : null}
        </>
      ) : null}
      <Flash message={flash.message} />
    </>
  );
}
