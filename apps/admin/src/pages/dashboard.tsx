import type { DashboardAlert, ReportRunView, ReportVolumeView, StaffDashboard, StaffOrderList } from '@sharghi/contracts';
import { fillMessage, formatGramsFromMg, formatPpmPercent, formatTehranJalali, formatToman, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Link } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { useStaffAction, useStaffQuery, useStaffStream } from '../api.js';
import * as I from '../icons.js';
import { useTwoPersonRequired } from '../two-person.js';
import { AdmCard, AdmPageHead, Flash, LoadError, mmss, StatusDot, TableSkeleton, toman, useFlash, useServerNow } from './common.js';
import { saveCsv } from './csv.js';
import { addDays, jalali } from './jalali.js';
import { orderQty, orderStatus, SideChip } from './orders.js';
import { axisTop, bucketVolume, type VolumeBucket } from './reports.js';

const KEY = ['staff-dashboard'] as const;
const PPM = 1_000_000n;
const LATEST_ORDERS = 7;

/** part / whole in ppm (truncated), or null when there is nothing to divide by. */
export function shareOf(part: number | bigint, whole: number | bigint): bigint | null {
  const w = BigInt(whole);
  return w > 0n ? (BigInt(part) * PPM) / w : null;
}

/** "3 hours ago" from two instants; whole units, rounded down. */
export function ago(iso: string, now: string): string {
  const s = Math.max(0, Math.floor((Date.parse(now) - Date.parse(iso)) / 1000));
  if (s < 60) return `${toPersianDigits(s)} ${t('admin.dashboardPage.secondsAgo')}`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${toPersianDigits(m)} ${t('admin.dashboardPage.minutesAgo')}`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${toPersianDigits(h)} ${t('admin.dashboardPage.hoursAgo')}`;
  return `${toPersianDigits(Math.floor(h / 24))} ${t('admin.dashboardPage.daysAgo')}`;
}

const grams = (mg: string | bigint): string => `${formatGramsFromMg(BigInt(mg))} ${t('unit.grams')}`;
const signedGrams = (mg: string): string => `${BigInt(mg) > 0n ? '+' : ''}${grams(mg)}`;
const tomanText = (irr: string): string => `${toman(irr)} ${t('common.toman')}`;
const clock = (iso: string): string => formatTehranJalali(new Date(iso), 'HH:mm');

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

/** AdminDashboard (Phase 5 slice 7a, P5-33), drawn as the board. Every figure comes from `GET /v1/staff/dashboard`. */
export function DashboardPage() {
  const q = useStaffQuery<{ dashboard: StaffDashboard }>([...KEY], '/v1/staff/dashboard', { refetchIntervalMs: 15_000 });
  useStaffStream({ desk: [[...KEY], ['staff-dashboard-orders']], price: [[...KEY]] });
  const flash = useFlash();
  if (q.isPending || q.isError || !q.data?.dashboard) {
    return (
      <>
        <AdmPageHead title={t('admin.dashboard')} />
        {q.isPending ? <TableSkeleton /> : <LoadError error={q.error} />}
      </>
    );
  }
  const d = q.data.dashboard;
  const kills = d.kills
    .map((k) => (k.scope === 'GLOBAL' ? t('admin.market.globalKill') : `${t(`instrument.${k.instrument!}` as const)} · ${k.side === 'BUY' ? t('admin.market.customerBuy') : t('admin.market.customerSell')}`))
    .join('، ');

  return (
    <>
      <AdmPageHead
        title={t('admin.dashboard')}
        subtitle={`${formatTehranJalali(new Date(d.now), 'EEEE d MMMM yyyy')} · ${t('admin.dashboardPage.updated')} ${clock(d.now)}`}
        extra={d.kills.length > 0 ? <StatusDot tone="danger">{`${t('admin.dashboardPage.killsActive')}: ${kills}`}</StatusDot> : null}
      >
        <DayReportButton today={d.today.date} onFlash={flash.show} />
        <Link to="/market" className="adm-btn adm-btn--danger-soft">
          <I.PowerIcon />
          <span>{t('admin.dashboardPage.emergencyStop')}</span>
        </Link>
      </AdmPageHead>

      <Queues d={d} fetchedAt={q.dataUpdatedAt} />
      <Positions d={d} />

      <div className="adm-split">
        <div className="adm-stack">
          <VolumeCard today={d.today.date} />
          <MidPriceCard d={d} />
        </div>
        <div className="adm-stack">
          <TodayCard d={d} />
          <AlertsCard alerts={d.alerts} />
        </div>
      </div>
      <LatestOrdersCard />
      <Flash message={flash.message} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Needs action
// ---------------------------------------------------------------------------

function QueueCard({ to, count, label, hint, icon, urgent = false }: { to: string; count: number; label: string; hint?: ReactNode | undefined; icon: ReactNode; urgent?: boolean }) {
  return (
    <Link to={to} className={`adm-qi${urgent ? ' adm-qi--urgent' : ''}`}>
      <span className="adm-qi__top">
        <span className="adm-qi__icon">{icon}</span>
        <span className="adm-qi__count">{toPersianDigits(count)}</span>
      </span>
      <span className="adm-qi__text">
        <span className="adm-qi__label">{label}</span>
        {hint ? <span className="adm-caption">{hint}</span> : null}
      </span>
    </Link>
  );
}

function Queues({ d, fetchedAt }: { d: StaffDashboard; fetchedAt: number }) {
  const qs = d.queues;
  const serverNow = useServerNow(d.now, fetchedAt);
  const desk = qs.deskOpen + qs.manualReview;
  const total = desk + qs.depositsPending + qs.withdrawalsPending + qs.kycPending + qs.approvalsPending + qs.deliveriesNew + qs.ticketsOpen;
  const oldest = (at: string | null) => (at ? `${t('admin.dashboardPage.oldest')} ${ago(at, d.now)}` : undefined);
  const waiting = (n: number, irr: string) => (n > 0 ? `${tomanText(irr)} ${t('admin.dashboardPage.waiting')}` : undefined);
  return (
    <section aria-labelledby="att-t" className="adm-att">
      <div className="adm-att__head">
        <h2 id="att-t" className="adm-att__title">
          {t('admin.dashboardPage.needsAction')}
        </h2>
        <span className="adm-caption">
          {toPersianDigits(total)} {t('admin.dashboardPage.openTotal')}
        </span>
      </div>
      <div className="adm-att__grid">
        <QueueCard
          to="/desk"
          urgent={desk > 0}
          icon={<I.DeskIcon size={18} />}
          count={desk}
          label={t('admin.dashboardPage.deskOrders')}
          hint={qs.nearestDeadline ? `${t('admin.dashboardPage.nearestDeadline')} ${mmss((Date.parse(qs.nearestDeadline) - serverNow) / 1000)}` : undefined}
        />
        <QueueCard to="/deposits" icon={<I.DepositsIcon size={18} />} count={qs.depositsPending} label={t('admin.dashboardPage.deposits')} hint={waiting(qs.depositsPending, qs.depositsPendingIrr)} />
        <QueueCard to="/withdrawals" icon={<I.WithdrawalsIcon size={18} />} count={qs.withdrawalsPending} label={t('admin.dashboardPage.withdrawals')} hint={waiting(qs.withdrawalsPending, qs.withdrawalsPendingIrr)} />
        <QueueCard to="/kyc" icon={<I.KycIcon size={18} />} count={qs.kycPending} label={t('admin.dashboardPage.kyc')} hint={oldest(qs.kycOldestAt)} />
        <QueueCard to="/approvals" icon={<I.ApprovalsIcon size={18} />} count={qs.approvalsPending} label={t('admin.dashboardPage.approvals')} hint={oldest(qs.approvalsOldestAt)} />
        <QueueCard to="/delivery" icon={<I.DeliveryIcon size={18} />} count={qs.deliveriesNew} label={t('admin.dashboardPage.delivery')} />
        <QueueCard
          to="/support"
          urgent={qs.ticketsOverdue > 0}
          icon={<I.SupportIcon size={18} />}
          count={qs.ticketsOpen}
          label={t('admin.dashboardPage.support')}
          hint={qs.ticketsOverdue > 0 ? fillMessage(t('admin.sup.kpi.overdue'), { n: toPersianDigits(qs.ticketsOverdue) }) : undefined}
        />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Positions (the dark strip)
// ---------------------------------------------------------------------------

export function StripItem({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode | undefined; tone?: 'up' | 'gold' | 'down' | undefined }) {
  return (
    <div className="adm-strip__item">
      <span className="adm-strip__label">{label}</span>
      <span className="adm-strip__value">{value}</span>
      {hint ? (
        <span className="adm-strip__hint">
          {tone ? <span className={`adm-strip__tone--${tone}`}>{hint}</span> : hint}
        </span>
      ) : null}
    </div>
  );
}

function Positions({ d }: { d: StaffDashboard }) {
  const gold = d.capacity.find((c) => c.instrument === 'GOLD_750');
  const coin = d.capacity.find((c) => c.instrument === 'EMAMI_COIN');
  const covered = gold?.coveragePpm ? BigInt(gold.coveragePpm) >= PPM : null;
  const open = d.positions.gold;
  const band = (inBand: boolean | null, bandQty: string | null, unit: (v: string) => string) =>
    bandQty === null ? t('admin.dashboardPage.noTarget') : `${inBand ? t('admin.dashboardPage.inBand') : t('admin.dashboardPage.outOfBand')} ±${unit(bandQty)}`;
  const coinHint = [
    coin?.coveragePpm ? `${t('admin.dashboardPage.coverageShort')} ${formatPpmPercent(coin.coveragePpm)}` : null,
    d.positions.coins.band !== null ? (d.positions.coins.inBand ? t('admin.dashboardPage.inBand') : t('admin.dashboardPage.outOfBand')) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="adm-strip" role="group" aria-label={t('admin.dashboardPage.positions')}>
      <StripItem
        label={t('admin.dashboardPage.coverage')}
        value={gold?.coveragePpm ? formatPpmPercent(gold.coveragePpm) : '—'}
        hint={covered === null ? undefined : covered ? t('admin.dashboardPage.coverageHint') : t('admin.dashboardPage.coverageLow')}
        tone={covered === null ? undefined : covered ? 'up' : 'down'}
      />
      <StripItem label={t('admin.dashboardPage.companyGold')} value={grams(d.positions.gold.companyOwned)} hint={t('admin.dashboardPage.companyGoldHint')} />
      <StripItem label={t('admin.dashboardPage.sellCapacity')} value={gold ? grams(gold.capacity) : '—'} hint={t('admin.dashboardPage.sellCapacityHint')} />
      <StripItem
        label={t('admin.dashboardPage.goldOpen')}
        value={open.open === null ? '—' : signedGrams(open.open)}
        hint={band(open.inBand, open.band, grams)}
        tone={open.inBand === false ? 'gold' : undefined}
      />
      <StripItem
        label={t('admin.dashboardPage.companyCoins')}
        value={`${toPersianDigits(d.positions.coins.companyOwned)} ${t('unit.coins')}`}
        hint={coinHint || undefined}
        tone={d.positions.coins.inBand === false ? 'gold' : undefined}
      />
      <StripItem label={t('admin.dashboardPage.liquidity')} value={tomanText(d.freeLiquidityIrr)} hint={t('admin.dashboardPage.liquidityHint')} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Charts
// ---------------------------------------------------------------------------

type VolumeDays = '14' | '30' | '90';
const VOLUME_DAYS: readonly VolumeDays[] = ['14', '30', '90'];

/** Pill radios (the boards' `data-choice="chip"`). */
export function ChipGroup<T extends string>({ name, label, value, options, onChange }: { name: string; label: string; value: T; options: readonly { id: T; label: string }[]; onChange: (id: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="adm-chips">
      {options.map((o) => (
        <label key={o.id} className="adm-chip">
          <input type="radio" name={name} value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

function VolumeCard({ today }: { today: string }) {
  const [days, setDays] = useState<VolumeDays>('14');
  const range = { from: addDays(today, 1 - Number(days)), to: today };
  const qs = `from=${range.from}&to=${range.to}`;
  // the same query as AdminReports, so the two screens share one cache entry
  const q = useStaffQuery<{ volume: ReportVolumeView }>(['staff-reports', 'volume', qs], `/v1/staff/reports/volume?${qs}`);
  return (
    <AdmCard
      titleId="vol-t"
      title={t('admin.dashboardPage.volume')}
      actions={
        <ChipGroup
          name="rng"
          label={t('admin.reports.range')}
          value={days}
          onChange={setDays}
          options={VOLUME_DAYS.map((id) => ({ id, label: t(`admin.dashboardPage.days${id}` as const) }))}
        />
      }
    >
      <div className="adm-card__body">
        {q.isPending ? (
          <TableSkeleton />
        ) : q.isError ? (
          <LoadError error={q.error} />
        ) : (
          <VolumeBars
            buckets={bucketVolume(q.data.volume.days, days === '90' ? 'week' : 'day')}
            top={boardAxisTop}
            caption={`${t('admin.dashboardPage.volumeUnit')} · ${jalaliSpan(range.from, range.to)}`}
          />
        )}
      </div>
    </AdmCard>
  );
}

/** "11 to 24 Aban", or "28 Mehr to 10 Aban" across months. */
export function jalaliSpan(from: string, to: string): string {
  const sameMonth = jalali(from, 'yyyy/MM') === jalali(to, 'yyyy/MM');
  return `${jalali(from, sameMonth ? 'd' : 'd MMMM')} ${t('admin.reports.until')} ${jalali(to, 'd MMMM')}`;
}

/** The dashboard board's axis: three steps of 1, 1.5, 2, 2.5 or 5 × 10ⁿ grams at or above `max` (412 → 450). */
export function boardAxisTop(max: number): number {
  if (max <= 0) return 3;
  const raw = max / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 1.5, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  return step * 3;
}

/** Customer buy / sell bars per bucket (AdminDashboard, AdminReports): 210px plot, axis in whole grams. */
export function VolumeBars({ buckets, caption, top: axis = axisTop }: { buckets: VolumeBucket[]; caption: string; top?: (maxGrams: number) => number }) {
  const maxMg = buckets.reduce((m, b) => (b.buyMg > m ? b.buyMg : b.sellMg > m ? b.sellMg : m), 0n);
  // the axis is in whole grams; heights are presentation only
  const top = axis(Math.ceil(Number(maxMg) / 1000));
  const pct = (mg: bigint): string => `${Math.min(100, (Number(mg) / 1000 / top) * 100).toFixed(1)}%`;
  const every = Math.max(1, Math.ceil(buckets.length / 16));
  const ticks = [0, top / 3, (top * 2) / 3, top];
  return (
    <>
      <div className="adm-legend">
        <span className="adm-legend__item">
          <span className="adm-legend__swatch adm-legend__swatch--buy" />
          <span>{t('admin.reports.customerBuy')}</span>
        </span>
        <span className="adm-legend__item">
          <span className="adm-legend__swatch adm-legend__swatch--sell" />
          <span>{t('admin.reports.customerSell')}</span>
        </span>
      </div>
      {maxMg === 0n ? <p className="adm-empty">{t('admin.reports.volumeEmpty')}</p> : null}
      <div className="adm-vol" dir="ltr">
        <div className="adm-vol__col">
          <div className="adm-vol__plot">
            {[0, 33.3, 66.7, 100].map((b) => (
              <span key={b} className={`adm-vol__grid${b === 0 ? ' adm-vol__grid--base' : ''}`} style={{ bottom: `${b}%` }} />
            ))}
            <div className="adm-vol__bars">
              {buckets.map((b) => {
                const label = `${b.label} · ${t('admin.reports.customerBuy')}: ${formatGramsFromMg(b.buyMg)} ${t('admin.reports.grams')} · ${t('admin.reports.customerSell')}: ${formatGramsFromMg(b.sellMg)} ${t('admin.reports.grams')}`;
                return (
                  <div key={b.start} className="adm-vol__bucket" role="img" tabIndex={0} aria-label={label}>
                    <span className="adm-vol__bar adm-vol__bar--buy" style={{ height: pct(b.buyMg) }} />
                    <span className="adm-vol__bar adm-vol__bar--sell" style={{ height: pct(b.sellMg) }} />
                    <span className="adm-chart__tip adm-vol__tip" dir="rtl" aria-hidden="true">
                      {label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="adm-vol__labels" aria-hidden="true">
            {buckets.map((b, k) => (
              <span key={b.start}>{k % every === 0 ? b.label : ''}</span>
            ))}
          </div>
        </div>
        <div className="adm-vol__axis" aria-hidden="true">
          {ticks.map((v, k) => (
            <span key={k} style={{ bottom: `calc(${[0, 33.3, 66.7, 100][k]}% - 9px)` }}>
              {formatToman(BigInt(Math.round(v)))}
            </span>
          ))}
        </div>
      </div>
      <p className="adm-caption">{caption}</p>
    </>
  );
}

function MidPriceCard({ d }: { d: StaffDashboard }) {
  const points = d.goldPrice.hourly;
  const latest = d.goldPrice.latest;
  return (
    <AdmCard
      titleId="px-t"
      title={t('admin.dashboardPage.mid')}
      caption={t('admin.dashboardPage.midHint')}
      actions={
        <Link to="/pricing" className="adm-btn adm-btn--ghost adm-btn--sm">
          <I.PricingIcon size={18} />
          <span>{t('admin.pricing')}</span>
        </Link>
      }
    >
      <div className="adm-card__body">
        {points.length === 0 ? <p className="adm-empty">{t('admin.dashboardPage.midEmpty')}</p> : <DayMidChart points={points} />}
        {latest ? (
          <dl className="adm-facts">
            <div>
              <dt className="adm-caption">{t('admin.dashboardPage.publishedBuy')}</dt>
              <dd className="adm-facts__value">{formatToman(BigInt(latest.customerBuyToman))}</dd>
            </div>
            <div>
              <dt className="adm-caption">{t('admin.dashboardPage.publishedSell')}</dt>
              <dd className="adm-facts__value">{formatToman(BigInt(latest.customerSellToman))}</dd>
            </div>
            <div>
              <dt className="adm-caption">{t('admin.dashboardPage.source')}</dt>
              <dd className="adm-facts__value">
                {tDynamic(`admin.pricing.source.${latest.source}`)} · {ago(latest.publishedAt, d.now)}
              </dd>
            </div>
          </dl>
        ) : null}
      </div>
    </AdmCard>
  );
}

/** Today's hourly mids: lowest at 88.5%, highest at 11.5%, as on the board. */
function DayMidChart({ points }: { points: StaffDashboard['goldPrice']['hourly'] }) {
  const mids = points.map((p) => BigInt(p.midToman));
  const lo = mids.reduce((a, b) => (b < a ? b : a));
  const hi = mids.reduce((a, b) => (b > a ? b : a));
  const middle = (lo + hi) / 2n;
  // presentation only: positions on the chart, never a price figure
  const span = Number(hi - lo);
  const y = (v: bigint): number => (span === 0 ? 50 : 88.46 - (Number(v - lo) / span) * 76.92);
  const x = (k: number): number => (points.length === 1 ? 500 : (k / (points.length - 1)) * 1000);
  const path = mids.map((v, k) => `${k === 0 ? 'M' : 'L'}${x(k).toFixed(1)} ${y(v).toFixed(2)}`).join(' ');
  const labels = points.filter((_, k) => k % 2 === 0 && (k < points.length - 1 || points.length === 1));
  return (
    <div dir="ltr" className="adm-chart">
      <div className="adm-chart__plot-col">
        <div className="adm-chart__plot adm-chart__plot--day">
          {[88.5, 50, 11.5].map((top) => (
            <span key={top} className="adm-chart__grid" style={{ top: `${top}%` }} />
          ))}
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true" className="adm-chart__svg">
            <path d={path} fill="none" stroke="var(--text-primary)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          </svg>
          <div className="adm-chart__hits">
            {points.map((p, k) => {
              const label = `${clock(p.at)} · ${formatToman(mids[k]!)}`;
              return (
                <div key={p.at} className="adm-chart__hit" tabIndex={0} aria-label={`${clock(p.at)} · ${t('admin.pricing.legendMid')}: ${formatToman(mids[k]!)}`}>
                  <span className="adm-chart__dot" style={{ top: `calc(${y(mids[k]!).toFixed(2)}% - 4px)` }} />
                  <span className="adm-chart__tip" dir="rtl" style={{ top: `calc(${y(mids[k]!).toFixed(2)}% - 40px)` }}>
                    {label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        <div className="adm-chart__hours">
          {labels.map((p) => (
            <span key={p.at} className="adm-caption">
              {toPersianDigits(formatTehranJalali(new Date(p.at), 'H:mm'))}
            </span>
          ))}
        </div>
      </div>
      <div className="adm-chart__axis adm-chart__axis--day">
        <span style={{ top: 'calc(88.5% - 9px)' }}>{formatToman(lo)}</span>
        <span style={{ top: 'calc(50% - 9px)' }}>{formatToman(middle)}</span>
        <span style={{ top: 'calc(11.5% - 9px)' }}>{formatToman(hi)}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Today, alerts, latest orders
// ---------------------------------------------------------------------------

function GlanceRow({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="adm-glance__row">
      <dt>{label}</dt>
      <dd>
        {value}
        {note ? <span className="adm-glance__note"> · {note}</span> : null}
      </dd>
    </div>
  );
}

function TodayCard({ d }: { d: StaffDashboard }) {
  const td = d.today;
  const auto = shareOf(td.autoApproved, td.orders);
  const notDone = shareOf(td.rejected + td.expired, td.orders);
  return (
    <AdmCard
      titleId="today-t"
      title={t('admin.dashboardPage.today')}
      actions={
        <Link to="/reports" className="adm-btn adm-btn--ghost adm-btn--sm">
          <span>{t('admin.dashboardPage.fullReport')}</span>
        </Link>
      }
    >
      <div className="adm-card__body">
        <dl className="adm-glance">
          <GlanceRow
            label={t('admin.dashboardPage.orders')}
            value={toPersianDigits(td.orders)}
            note={`${toPersianDigits(td.buys)} ${t('admin.dashboardPage.buyAnd')} ${toPersianDigits(td.sells)} ${t('trade.sell')}`}
          />
          <GlanceRow label={t('admin.reports.customerBuy')} value={grams(td.customerBuyMg)} />
          <GlanceRow label={t('admin.reports.customerSell')} value={grams(td.customerSellMg)} />
          <GlanceRow label={t('admin.dashboardPage.coinTrades')} value={`${toPersianDigits(td.coinBuys)} ${t('trade.buy')} · ${toPersianDigits(td.coinSells)} ${t('trade.sell')}`} />
          <GlanceRow label={t('admin.dashboardPage.value')} value={tomanText(td.completedValueIrr)} />
          <GlanceRow label={t('admin.dashboardPage.income')} value={tomanText((BigInt(td.spreadIrr) + BigInt(td.commissionIrr)).toString())} />
          <GlanceRow
            label={t('admin.dashboardPage.autoApproval')}
            value={auto === null ? '—' : formatPpmPercent(auto)}
            note={`${toPersianDigits(td.autoApproved)} ${t('admin.dashboardPage.of')} ${toPersianDigits(td.orders)}`}
          />
          <GlanceRow
            label={t('admin.dashboardPage.rejectedExpired')}
            value={`${toPersianDigits(td.rejected)} / ${toPersianDigits(td.expired)}`}
            {...(notDone === null ? {} : { note: formatPpmPercent(notDone) })}
          />
          <GlanceRow
            label={t('admin.dashboardPage.deskTime')}
            value={td.avgDeskDecisionSeconds === null ? '—' : `${toPersianDigits(td.avgDeskDecisionSeconds)} ${t('admin.dashboardPage.seconds')}`}
          />
        </dl>
      </div>
    </AdmCard>
  );
}

type AlertTone = 'danger' | 'warning' | 'info';

/** What an alert says, how serious it is and where it is handled. */
export function alertView(a: DashboardAlert, twoPerson = true): { tone: AlertTone; title: string; detail: string | null; to: string | null } {
  switch (a.code) {
    case 'SEGREGATION_SHORTFALL':
      return { tone: 'danger', title: t('admin.dashboardPage.alert.SEGREGATION_SHORTFALL'), detail: `${tomanText(a.shortfallIrr)} ${t('admin.dashboardPage.alert.SEGREGATION_SHORTFALL.detail')}`, to: '/finance' };
    case 'LEDGER_FINDINGS_OPEN':
      return { tone: 'danger', title: t('admin.dashboardPage.alert.LEDGER_FINDINGS_OPEN'), detail: `${toPersianDigits(a.count)} ${t('admin.dashboardPage.alert.openFindings')}`, to: '/reconciliation' };
    case 'COUNT_DIFF_OPEN':
      return { tone: 'danger', title: t('admin.dashboardPage.alert.COUNT_DIFF_OPEN'), detail: `${toPersianDigits(a.count)} ${t('admin.dashboardPage.alert.openItems')}`, to: '/treasury' };
    case 'EXPOSURE_BREACHED': {
      const goldOut = a.reasons.includes('GOLD_BAND') && a.goldOpenMg !== null && a.goldBandMg !== null;
      return {
        tone: 'warning',
        title: goldOut ? t('admin.dashboardPage.alert.EXPOSURE_BREACHED') : t('admin.hedge.breachedTitle'),
        detail: [
          goldOut ? `${signedGrams(a.goldOpenMg!)} ${t('admin.dashboardPage.alert.againstTarget')} ±${grams(a.goldBandMg!)}` : null,
          a.reasons.map((r) => tDynamic(`admin.hedge.breach.${r}`)).join(' · '),
        ]
          .filter(Boolean)
          .join(' · '),
        to: '/hedging',
      };
    }
    case 'DAY_NOT_CLOSED':
      return { tone: 'warning', title: t('admin.dashboardPage.alert.DAY_NOT_CLOSED'), detail: `${jalali(a.businessDate, 'd MMMM yyyy')} · ${toPersianDigits(a.days)} ${t('admin.dashboardPage.alert.daysOpen')}`, to: '/reconciliation' };
    case 'DEPOSIT_CARD_UNVERIFIED':
      return {
        tone: 'warning',
        title: t('admin.dashboardPage.alert.DEPOSIT_CARD_UNVERIFIED'),
        detail: [`${t('admin.dashboardPage.alert.receipt')} ${a.trackingNumber}`, a.customerName, tomanText(a.amountIrr)].filter(Boolean).join(' · '),
        to: '/deposits',
      };
    case 'PRICE_SOURCE_FALLBACK':
      return {
        tone: 'info',
        title: tDynamic(`admin.dashboardPage.alert.PRICE_SOURCE_FALLBACK.${a.source}`),
        detail: `${clock(a.from)} ${t('admin.dashboardPage.alert.until')} ${clock(a.to)} · ${toPersianDigits(a.count)} ${t('admin.dashboardPage.alert.times')}`,
        to: '/pricing',
      };
    case 'VAULT_COUNT_PENDING':
      return { tone: 'info', title: t('admin.dashboardPage.alert.VAULT_COUNT_PENDING'), detail: t(twoPerson ? 'admin.dashboardPage.alert.VAULT_COUNT_PENDING.detail' : 'admin.dashboardPage.alert.VAULT_COUNT_PENDING.detail.one'), to: '/treasury' };
  }
}

/** The board's icons: danger → circle, warning or a price-source note → triangle, a reminder → clock. */
function AlertIcon({ a, tone }: { a: DashboardAlert; tone: AlertTone }) {
  if (tone === 'danger') return <span className="adm-alert__icon adm-alert__icon--danger"><I.AlertCircleIcon size={20} /></span>;
  if (a.code === 'VAULT_COUNT_PENDING') return <span className="adm-alert__icon adm-alert__icon--muted"><I.MarketIcon size={20} /></span>;
  return <span className="adm-alert__icon adm-alert__icon--warning"><I.WarningIcon size={20} /></span>;
}

function AlertsCard({ alerts }: { alerts: DashboardAlert[] }) {
  const twoPerson = useTwoPersonRequired();
  return (
    <AdmCard titleId="al-t" title={t('admin.dashboardPage.alerts')}>
      <div className="adm-card__body adm-card__body--flush">
        {alerts.length === 0 ? (
          <p className="adm-empty">{t('admin.dashboardPage.noAlerts')}</p>
        ) : (
          alerts.map((a, i) => {
            const v = alertView(a, twoPerson);
            const body = (
              <>
                <AlertIcon a={a} tone={v.tone} />
                <span className="adm-alert__text">
                  <span className="adm-alert__title">{v.title}</span>
                  {v.detail ? <span className="adm-caption">{v.detail}</span> : null}
                </span>
              </>
            );
            return v.to ? (
              <Link key={`${a.code}-${i}`} to={v.to} className="adm-alert" aria-label={v.title}>
                {body}
                <span className="adm-alert__chev">
                  <I.ChevronIcon size={16} />
                </span>
              </Link>
            ) : (
              <div key={`${a.code}-${i}`} className="adm-alert">
                {body}
              </div>
            );
          })
        )}
      </div>
    </AdmCard>
  );
}

function LatestOrdersCard() {
  const q = useStaffQuery<StaffOrderList>(['staff-dashboard-orders'], `/v1/staff/orders?limit=${LATEST_ORDERS}`, { refetchIntervalMs: 15_000 });
  return (
    <AdmCard
      titleId="rec-t"
      title={t('admin.dashboardPage.latestOrders')}
      flushTable
      actions={
        <Link to="/orders" className="adm-btn adm-btn--ghost adm-btn--sm">
          <span>{t('admin.dashboardPage.allOrders')}</span>
        </Link>
      }
    >
      {q.isPending ? (
        <div className="adm-card__body">
          <TableSkeleton />
        </div>
      ) : q.isError ? (
        <div className="adm-card__body">
          <LoadError error={q.error} />
        </div>
      ) : q.data.orders.length === 0 ? (
        <p className="adm-empty adm-card__body">{t('common.empty')}</p>
      ) : (
        <div className="adm-hscroll">
          <table className="adm-tbl" aria-label={t('admin.dashboardPage.latestOrders')}>
            <thead>
              <tr>
                <th scope="col">{t('admin.desk.number')}</th>
                <th scope="col">{t('admin.customer')}</th>
                <th scope="col">{t('admin.desk.type')}</th>
                <th scope="col" className="adm-o2">{t('admin.desk.asset')}</th>
                <th scope="col" className="adm-tbl__end">{t('admin.desk.quantity')}</th>
                <th scope="col" className="adm-tbl__end adm-o1">{t('admin.orders.hour')}</th>
                <th scope="col">{t('admin.status')}</th>
              </tr>
            </thead>
            <tbody>
              {q.data.orders.map((o) => {
                const s = orderStatus(o);
                return (
                  <tr key={o.id}>
                    <td>
                      <Link to="/orders/$id" params={{ id: o.id }} className="adm-tbl__link">
                        {o.humanCode}
                      </Link>
                    </td>
                    <td>{o.customerName ?? o.customerId.slice(-8)}</td>
                    <td>
                      <SideChip side={o.side} />
                    </td>
                    <td className="adm-o2">{t(`instrument.short.${o.instrument}` as const)}</td>
                    <td className="adm-tbl__end">{orderQty(o)}</td>
                    <td className="adm-tbl__end adm-o1">{clock(o.createdAt)}</td>
                    <td>
                      <StatusDot tone={s.tone}>{s.label}</StatusDot>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </AdmCard>
  );
}

// ---------------------------------------------------------------------------
// Day report
// ---------------------------------------------------------------------------

/** "Export the day's report": a fresh daily-trades file for today (P5-32), then its download. */
function DayReportButton({ today, onFlash }: { today: string; onFlash: (m: string) => void }) {
  const action = useStaffAction(['staff-reports', 'ready']);
  const [failed, setFailed] = useState(false);
  async function exportDay(): Promise<void> {
    setFailed(false);
    const res = await action.run('/v1/staff/reports/DAILY_TRADES/export', { from: today, to: today });
    if (!res) {
      setFailed(true);
      return;
    }
    const run = res['run'] as ReportRunView;
    try {
      await saveCsv(`/v1/staff/reports/runs/${run.id}/download`, `daily_trades-${run.period.from}-${run.period.to}.csv`);
      onFlash(t('admin.dashboardPage.dayReportMade'));
    } catch {
      setFailed(true);
    }
  }
  return (
    <>
      {failed ? (
        <span role="alert" className="adm-error-text">
          {action.error ?? t('common.error')}
        </span>
      ) : null}
      <button type="button" className="adm-btn adm-btn--secondary" disabled={action.busy} onClick={() => void exportDay()}>
        <I.DownloadIcon />
        <span>{t('admin.dashboardPage.dayReport')}</span>
      </button>
    </>
  );
}
