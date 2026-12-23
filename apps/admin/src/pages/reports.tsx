import type {
  ReadyReportsView,
  ReportCustomerGrowthView,
  ReportKind,
  ReportRejectionsView,
  ReportRunView,
  ReportTopCustomersView,
  ReportVolumeView,
} from '@sharghi/contracts';
import {
  formatFeePercent,
  formatGramsFromMg,
  formatTehranJalali,
  formatToman,
  formatTomanFromRial,
  t,
  tDynamic,
} from '@sharghi/i18n';
import { Alert } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { AdmCard, AdmPageHead, LoadError, TableSkeleton } from './common.js';
import { saveCsv } from './csv.js';
import {
  addDays,
  jalali,
  jalaliMonthStart,
  jalaliYearStart,
  tehranToday,
  weekStart,
} from './jalali.js';

const KEY = ['staff-reports'] as const;

// ---------------------------------------------------------------------------
// Ranges and buckets
// ---------------------------------------------------------------------------

export type RangeId = 'd14' | 'd30' | 'ytd';
export type BucketId = 'day' | 'week' | 'month';

/** The design's ranges, as whole Tehran days ending today. */
export function reportRange(id: RangeId, today: string): { from: string; to: string } {
  if (id === 'd14') return { from: addDays(today, -13), to: today };
  if (id === 'd30') return { from: addDays(today, -29), to: today };
  return { from: jalaliYearStart(today), to: today };
}

export interface VolumeBucket {
  start: string;
  label: string;
  buyMg: bigint;
  sellMg: bigint;
}

/** Daily volume grouped by day, Iranian week (from Saturday) or Jalali month. */
export function bucketVolume(days: ReportVolumeView['days'], bucket: BucketId): VolumeBucket[] {
  const out: VolumeBucket[] = [];
  for (const d of days) {
    const start =
      bucket === 'day' ? d.date : bucket === 'week' ? weekStart(d.date) : jalaliMonthStart(d.date);
    let b = out[out.length - 1];
    if (!b || b.start !== start) {
      const label =
        bucket === 'month'
          ? jalali(start, 'MMMM')
          : bucket === 'week'
            ? jalali(start < days[0]!.date ? days[0]!.date : start, 'd MMMM')
            : jalali(start, 'd');
      b = { start, label, buyMg: 0n, sellMg: 0n };
      out.push(b);
    }
    b.buyMg += BigInt(d.buyMg);
    b.sellMg += BigInt(d.sellMg);
  }
  return out;
}

/** A round axis top (1, 1.5, 2 or 5 × 10ⁿ steps, three of them) at or above `max`. */
export function axisTop(max: number): number {
  if (max <= 0) return 3;
  const raw = max / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 1.5, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  return step * 3;
}

const grams = (mg: bigint): string => formatGramsFromMg(mg);
/** A whole number with Persian digits and thousands separators. */
const count = (n: number): string => formatToman(BigInt(Math.round(n)));

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function ReportsPage() {
  const today = tehranToday();
  const [rangeId, setRangeId] = useState<RangeId>('d14');
  const range = reportRange(rangeId, today);
  const qs = `from=${range.from}&to=${range.to}`;
  return (
    <>
      <AdmPageHead title={t('admin.reports')} subtitle={t('admin.reports.intro')}>
        <div className="adm-inp adm-rep__range">
          <select
            aria-label={t('admin.reports.range')}
            value={rangeId}
            onChange={(e) => setRangeId(e.target.value as RangeId)}
          >
            <option value="d14">{t('admin.reports.range.d14')}</option>
            <option value="d30">{t('admin.reports.range.d30')}</option>
            <option value="ytd">{t('admin.reports.range.ytd')}</option>
          </select>
        </div>
      </AdmPageHead>
      <div className="adm-rep__grid">
        <div className="adm-rep__stack">
          <VolumeCard qs={qs} range={range} />
          <RejectionsCard qs={qs} />
          <TopCustomersCard today={today} />
        </div>
        <div className="adm-rep__stack">
          <GrowthCard qs={qs} />
          <ReadyReportsCard today={today} />
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Gold volume
// ---------------------------------------------------------------------------

const BUCKETS: BucketId[] = ['day', 'week', 'month'];

function VolumeCard({ qs, range }: { qs: string; range: { from: string; to: string } }) {
  const [bucket, setBucket] = useState<BucketId>('day');
  const q = useStaffQuery<{ volume: ReportVolumeView }>(
    [...KEY, 'volume', qs],
    `/v1/staff/reports/volume?${qs}`,
  );
  return (
    <AdmCard
      titleId="reports-volume"
      title={t('admin.reports.volume')}
      actions={
        <div className="adm-rep__pills" role="group" aria-label={t('admin.reports.bucket')}>
          {BUCKETS.map((b) => (
            <button
              key={b}
              type="button"
              className={`adm-rep__pill${b === bucket ? ' adm-rep__pill--on' : ''}`}
              aria-pressed={b === bucket}
              onClick={() => setBucket(b)}
            >
              {t(`admin.reports.bucket.${b}`)}
            </button>
          ))}
        </div>
      }
    >
      <div className="adm-card__body">
        {q.isPending ? (
          <TableSkeleton />
        ) : q.isError ? (
          <LoadError error={q.error} />
        ) : (
          <VolumeChart buckets={bucketVolume(q.data.volume.days, bucket)} range={range} />
        )}
      </div>
    </AdmCard>
  );
}

export function VolumeChart({
  buckets,
  range,
}: {
  buckets: VolumeBucket[];
  range: { from: string; to: string };
}) {
  const maxMg = buckets.reduce((m, b) => (b.buyMg > m ? b.buyMg : b.sellMg > m ? b.sellMg : m), 0n);
  // the axis is in whole grams; heights are presentation only
  const top = axisTop(Math.ceil(Number(maxMg) / 1000));
  const pct = (mg: bigint): string => `${Math.min(100, (Number(mg) / 1000 / top) * 100)}%`;
  const caption = `${t('admin.reports.grams')} · ${jalali(range.from, 'd')} ${t('admin.reports.until')} ${jalali(range.to, 'd MMMM yyyy')}`;
  return (
    <div className="adm-rep__chart">
      <div className="adm-rep__legend">
        <span className="adm-rep__key adm-rep__key--buy">{t('admin.reports.customerBuy')}</span>
        <span className="adm-rep__key adm-rep__key--sell">{t('admin.reports.customerSell')}</span>
      </div>
      {maxMg === 0n ? <p className="adm-caption">{t('admin.reports.volumeEmpty')}</p> : null}
      <div className="adm-rep__plot" dir="ltr">
        <div className="adm-rep__area">
          <span
            className="adm-rep__gridline"
            style={{ insetBlockStart: '0%' }}
            aria-hidden="true"
          />
          <span
            className="adm-rep__gridline"
            style={{ insetBlockStart: '33.333%' }}
            aria-hidden="true"
          />
          <span
            className="adm-rep__gridline"
            style={{ insetBlockStart: '66.667%' }}
            aria-hidden="true"
          />
          <span className="adm-rep__base" aria-hidden="true" />
          <div className="adm-rep__bars">
            {buckets.map((b) => {
              const label = `${b.label} · ${t('admin.reports.customerBuy')}: ${grams(b.buyMg)} ${t('admin.reports.grams')} · ${t('admin.reports.customerSell')}: ${grams(b.sellMg)} ${t('admin.reports.grams')}`;
              return (
                <div
                  key={b.start}
                  className="adm-rep__bucket"
                  role="img"
                  tabIndex={0}
                  aria-label={label}
                  title={label}
                >
                  <span
                    className="adm-rep__bar adm-rep__bar--buy"
                    style={{ blockSize: pct(b.buyMg) }}
                  />
                  <span
                    className="adm-rep__bar adm-rep__bar--sell"
                    style={{ blockSize: pct(b.sellMg) }}
                  />
                </div>
              );
            })}
          </div>
        </div>
        <div className="adm-rep__yaxis" aria-hidden="true">
          {[top, (top * 2) / 3, top / 3, 0].map((v) => (
            <span key={v}>{count(v)}</span>
          ))}
        </div>
        <div className="adm-rep__xaxis" aria-hidden="true">
          {buckets.map((b) => (
            <span key={b.start}>{buckets.length > 16 ? '' : b.label}</span>
          ))}
        </div>
      </div>
      <p className="adm-caption">{caption}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Rejections
// ---------------------------------------------------------------------------

function RejectionsCard({ qs }: { qs: string }) {
  const q = useStaffQuery<{ rejections: ReportRejectionsView }>(
    [...KEY, 'rejections', qs],
    `/v1/staff/reports/rejections?${qs}`,
  );
  return (
    <AdmCard
      titleId="reports-rej"
      title={t('admin.reports.rejections')}
      caption={t('admin.reports.rejectionsHint')}
      flushTable
    >
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError ? (
        <LoadError error={q.error} />
      ) : (
        <RejectionsTable r={q.data.rejections} />
      )}
    </AdmCard>
  );
}

/** n / of as a percent with `decimals` places, half up (counts, not money). */
export function countShare(n: number, of: number, decimals: 0 | 1): string {
  if (of <= 0) return '—';
  const scale = decimals === 0 ? 100n : 1_000n;
  const units = (BigInt(n) * scale * 2n + BigInt(of)) / (2n * BigInt(of));
  return formatFeePercent(units * (1_000_000n / scale));
}
const sharePct = (n: number, of: number): string => countShare(n, of, 0);

function RejectionsTable({ r }: { r: ReportRejectionsView }) {
  const total = r.rows.reduce((s, row) => s + row.buy + row.sell, 0);
  // "other" is not in the design: shown only when it happened
  const rows = r.rows.filter((row) => row.reason !== 'OTHER' || row.buy + row.sell > 0);
  const ofOrders = countShare(total, r.ordersPlaced, 1);
  return (
    <div className="adm-hscroll">
      <table className="adm-tbl adm-rep__rej" aria-label={t('admin.reports.rejections')}>
        <thead>
          <tr>
            <th scope="col">{t('admin.reports.col.reason')}</th>
            <th scope="col">{t('admin.reports.col.buy')}</th>
            <th scope="col">{t('admin.reports.col.sell')}</th>
            <th scope="col">{t('admin.reports.col.share')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.reason}>
              <td>{tDynamic(`admin.reports.reason.${row.reason}`)}</td>
              <td>{count(row.buy)}</td>
              <td>{count(row.sell)}</td>
              <td>{sharePct(row.buy + row.sell, total)}</td>
            </tr>
          ))}
          <tr className="adm-rep__total">
            <td>{`${t('admin.reports.total')} · ${ofOrders} ${t('admin.reports.ofOrders')}`}</td>
            <td>{count(rows.reduce((s, row) => s + row.buy, 0))}</td>
            <td>{count(rows.reduce((s, row) => s + row.sell, 0))}</td>
            <td>{total > 0 ? sharePct(total, total) : '—'}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Top customers (this Jalali month, as designed)
// ---------------------------------------------------------------------------

function TopCustomersCard({ today }: { today: string }) {
  const from = jalaliMonthStart(today);
  const q = useStaffQuery<{ topCustomers: ReportTopCustomersView }>(
    [...KEY, 'top', from, today],
    `/v1/staff/reports/top-customers?from=${from}&to=${today}`,
  );
  return (
    <AdmCard
      titleId="reports-top"
      title={t('admin.reports.topCustomers')}
      caption={t('admin.reports.topCustomersHint')}
      flushTable
    >
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError ? (
        <LoadError error={q.error} />
      ) : q.data.topCustomers.customers.length === 0 ? (
        <p className="adm-empty adm-card__body">{t('admin.reports.topEmpty')}</p>
      ) : (
        <div className="adm-hscroll">
          <table className="adm-tbl adm-rep__top" aria-label={t('admin.reports.topCustomersShort')}>
            <thead>
              <tr>
                <th scope="col">{t('admin.reports.col.customer')}</th>
                <th scope="col">{t('admin.reports.col.volume')}</th>
                <th scope="col">{t('admin.reports.col.trades')}</th>
              </tr>
            </thead>
            <tbody>
              {q.data.topCustomers.customers.map((c) => (
                <tr key={c.customerId}>
                  <td>
                    <span className="adm-who">
                      <Link
                        to="/customers/$id"
                        params={{ id: c.customerId }}
                        className="adm-who__name adm-rep__link"
                      >
                        {c.name ?? t('admin.reports.unnamed')}
                      </Link>
                      <span className="adm-who__sub">{tDynamic(`level.${c.level}`)}</span>
                    </span>
                  </td>
                  <td>{formatTomanFromRial(c.volumeIrr)}</td>
                  <td>{count(c.trades)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdmCard>
  );
}

// ---------------------------------------------------------------------------
// Customer growth
// ---------------------------------------------------------------------------

function GrowthCard({ qs }: { qs: string }) {
  const q = useStaffQuery<{ customerGrowth: ReportCustomerGrowthView }>(
    [...KEY, 'growth', qs],
    `/v1/staff/reports/customer-growth?${qs}`,
  );
  return (
    <AdmCard
      titleId="reports-growth"
      title={t('admin.reports.growth')}
      caption={t('admin.reports.growthHint')}
    >
      <div className="adm-card__body">
        {q.isPending ? (
          <TableSkeleton />
        ) : q.isError ? (
          <LoadError error={q.error} />
        ) : (
          <GrowthChart days={q.data.customerGrowth.days} />
        )}
      </div>
    </AdmCard>
  );
}

function GrowthChart({ days }: { days: ReportCustomerGrowthView['days'] }) {
  const totals = days.map((d) => d.total);
  const lo = Math.min(...totals);
  const hi = Math.max(...totals);
  const span = hi - lo || 1;
  const x = (i: number): number => (days.length === 1 ? 50 : (i / (days.length - 1)) * 100);
  const y = (v: number): number => 88.5 - ((v - lo) / span) * 77;
  const points = days.map((d, i) => `${x(i)},${y(d.total)}`).join(' ');
  const every = Math.max(1, Math.ceil(days.length / 7));
  return (
    <div className="adm-rep__gplot" dir="ltr">
      <div className="adm-rep__line">
        {[11.5, 50, 88.5].map((p) => (
          <span
            key={p}
            className="adm-rep__gridline"
            style={{ insetBlockStart: `${p}%` }}
            aria-hidden="true"
          />
        ))}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="adm-rep__svg"
        >
          <polyline
            points={points}
            fill="none"
            vectorEffect="non-scaling-stroke"
            className="adm-rep__polyline"
          />
        </svg>
        {days.map((d, i) => {
          const label = `${jalali(d.date, 'd MMMM')} · ${t('admin.reports.customers')}: ${count(d.total)}`;
          return (
            <span
              key={d.date}
              className="adm-rep__point"
              role="img"
              tabIndex={0}
              aria-label={label}
              title={label}
              style={{ insetInlineStart: `${x(i)}%`, insetBlockStart: `${y(d.total)}%` }}
            />
          );
        })}
      </div>
      <div className="adm-rep__gy" aria-hidden="true">
        {[hi, Math.round((hi + lo) / 2), lo].map((v, i) => (
          <span key={i} style={{ insetBlockStart: `${[11.5, 50, 88.5][i]}%` }}>
            {count(v)}
          </span>
        ))}
      </div>
      <div className="adm-rep__gx" aria-hidden="true">
        {days.map((d, i) =>
          i % every === 0 ? (
            <span key={d.date} style={{ insetInlineStart: `${x(i)}%` }}>
              {jalali(d.date, 'd')}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ready reports (slice 6b, P5-32)
// ---------------------------------------------------------------------------

/** The period a download covers now: today, this Iranian week or this Jalali month so far. */
export function currentReportPeriod(kind: ReportKind, today: string): { from: string; to: string } {
  if (kind === 'STAFF_ACTIVITY') return { from: weekStart(today), to: today };
  if (kind === 'FEES') return { from: jalaliMonthStart(today), to: today };
  return { from: today, to: today };
}

const READY_ORDER: ReadonlyArray<ReportKind | 'PHYSICAL_DELIVERY'> = [
  'DAILY_TRADES',
  'FEES',
  'INVENTORY_COVERAGE',
  'DEPOSITS_WITHDRAWALS',
  'PHYSICAL_DELIVERY',
  'STAFF_ACTIVITY',
];

function ReadyReportsCard({ today }: { today: string }) {
  const q = useStaffQuery<{ ready: ReadyReportsView }>(
    [...KEY, 'ready'],
    '/v1/staff/reports/ready',
  );
  const action = useStaffAction([...KEY, 'ready']);
  const [busyKind, setBusyKind] = useState<ReportKind | null>(null);
  const [status, setStatus] = useState<'made' | 'failed' | null>(null);

  /** The current period's file if one exists; otherwise one is made now (as in the design: "report made"). */
  async function download(kind: ReportKind): Promise<void> {
    setBusyKind(kind);
    setStatus(null);
    try {
      const period = currentReportPeriod(kind, today);
      const latest = q.data?.ready.find((r) => r.kind === kind)?.latest ?? null;
      let run: ReportRunView | null =
        latest && latest.period.from === period.from && latest.period.to === period.to
          ? latest
          : null;
      let made = false;
      if (!run) {
        const res = await action.run(`/v1/staff/reports/${kind}/export`, period);
        if (!res) {
          setStatus('failed');
          return;
        }
        run = res['run'] as ReportRunView;
        made = true;
      }
      await saveCsv(
        `/v1/staff/reports/runs/${run.id}/download`,
        `${kind.toLowerCase()}-${run.period.from}-${run.period.to}.csv`,
      );
      setStatus(made ? 'made' : null);
    } catch {
      setStatus('failed');
    } finally {
      setBusyKind(null);
    }
  }

  return (
    <AdmCard titleId="reports-ready" title={t('admin.reports.ready')}>
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError ? (
        <LoadError error={q.error} />
      ) : (
        <ul className="adm-rep__files">
          {READY_ORDER.map((kind) => {
            const name = tDynamic(`admin.reports.file.${kind}`);
            const latest =
              kind === 'PHYSICAL_DELIVERY'
                ? null
                : (q.data.ready.find((r) => r.kind === kind)?.latest ?? null);
            return (
              <li
                key={kind}
                className="adm-rep__file"
                title={
                  latest
                    ? `${t('admin.reports.lastMade')} ${formatTehranJalali(new Date(latest.createdAt), 'd MMMM HH:mm')}`
                    : undefined
                }
              >
                <span className="adm-rep__file-icon" aria-hidden="true">
                  <I.FileIcon size={20} />
                </span>
                <span className="adm-who adm-rep__file-text">
                  <span className="adm-who__name">{name}</span>
                  <span className="adm-who__sub">{tDynamic(`admin.reports.schedule.${kind}`)}</span>
                </span>
                {kind === 'PHYSICAL_DELIVERY' ? (
                  <span className="adm-caption">{t('admin.reports.phase6')}</span>
                ) : (
                  <button
                    type="button"
                    className="adm-rep__dl"
                    aria-label={`${t('admin.reports.download')} ${name}`}
                    disabled={busyKind !== null}
                    aria-busy={busyKind === kind}
                    onClick={() => void download(kind)}
                  >
                    <I.DownloadIcon size={18} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {status === 'made' ? (
        <p role="status" className="adm-caption adm-rep__status">
          {t('admin.reports.made')}
        </p>
      ) : status === 'failed' ? (
        <div className="adm-card__body">
          <Alert tone="danger" title={action.error ?? t('common.error')} />
        </div>
      ) : null}
    </AdmCard>
  );
}
