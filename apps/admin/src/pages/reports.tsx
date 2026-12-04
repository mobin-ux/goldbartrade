import type { ReportCustomerGrowthView, ReportRejectionsView, ReportTopCustomersView, ReportVolumeView } from '@sharghi/contracts';
import { formatGramsFromMg, formatPpmPercent, formatToman, formatTomanFromRial, t, tDynamic } from '@sharghi/i18n';
import { SegmentedControl } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useStaffQuery } from '../api.js';
import { AdminPage, LoadError, TableSkeleton } from './common.js';
import { addDays, jalali, jalaliMonthStart, jalaliYearStart, tehranToday, weekStart } from './jalali.js';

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
    const start = bucket === 'day' ? d.date : bucket === 'week' ? weekStart(d.date) : jalaliMonthStart(d.date);
    let b = out[out.length - 1];
    if (!b || b.start !== start) {
      const label = bucket === 'month' ? jalali(start, 'MMMM') : bucket === 'week' ? jalali(start < days[0]!.date ? days[0]!.date : start, 'd MMMM') : jalali(start, 'd');
      b = { start, label, buyMg: 0n, sellMg: 0n };
      out.push(b);
    }
    b.buyMg += BigInt(d.buyMg);
    b.sellMg += BigInt(d.sellMg);
  }
  return out;
}

/** A round axis top (1, 2 or 5 × 10ⁿ steps, three of them) at or above `max`. */
export function axisTop(max: number): number {
  if (max <= 0) return 3;
  const raw = max / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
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

  const actions = (
    <select className="admin__select reports__range" aria-label={t('admin.reports.range')} value={rangeId} onChange={(e) => setRangeId(e.target.value as RangeId)}>
      <option value="d14">{t('admin.reports.range.d14')}</option>
      <option value="d30">{t('admin.reports.range.d30')}</option>
      <option value="ytd">{t('admin.reports.range.ytd')}</option>
    </select>
  );

  return (
    <AdminPage title={t('admin.reports')} actions={actions}>
      <p className="sg-t-body admin__muted">{t('admin.reports.intro')}</p>
      <div className="reports__split">
        <div className="admin__stack reports__column">
          <VolumeCard qs={qs} range={range} />
          <RejectionsCard qs={qs} />
          <TopCustomersCard today={today} />
        </div>
        <div className="admin__stack reports__column">
          <GrowthCard qs={qs} />
        </div>
      </div>
    </AdminPage>
  );
}

function CardHead({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="reconcile__card-head">
      <div>
        <h2 className="sg-t-body-strong">{title}</h2>
        {hint ? <p className="sg-t-caption admin__muted">{hint}</p> : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Gold volume
// ---------------------------------------------------------------------------

function VolumeCard({ qs, range }: { qs: string; range: { from: string; to: string } }) {
  const [bucket, setBucket] = useState<BucketId>('day');
  const q = useStaffQuery<{ volume: ReportVolumeView }>([...KEY, 'volume', qs], `/v1/staff/reports/volume?${qs}`);
  return (
    <section className="admin__panel" aria-labelledby="reports-volume">
      <div className="reconcile__card-head">
        <h2 id="reports-volume" className="sg-t-body-strong">{t('admin.reports.volume')}</h2>
        <SegmentedControl
          aria-label={t('admin.reports.bucket')}
          value={bucket}
          onChange={(id) => setBucket(id as BucketId)}
          options={[
            { id: 'day', label: t('admin.reports.bucket.day') },
            { id: 'week', label: t('admin.reports.bucket.week') },
            { id: 'month', label: t('admin.reports.bucket.month') },
          ]}
        />
      </div>
      {q.isPending ? <TableSkeleton /> : q.isError ? <LoadError /> : <VolumeChart buckets={bucketVolume(q.data.volume.days, bucket)} range={range} />}
    </section>
  );
}

function VolumeChart({ buckets, range }: { buckets: VolumeBucket[]; range: { from: string; to: string } }) {
  const maxMg = buckets.reduce((m, b) => (b.buyMg > m ? b.buyMg : b.sellMg > m ? b.sellMg : m), 0n);
  // the axis is in whole grams; heights are presentation only
  const top = axisTop(Math.ceil(Number(maxMg) / 1000));
  const pct = (mg: bigint): string => `${Math.min(100, (Number(mg) / 1000 / top) * 100)}%`;
  const caption = `${t('admin.reports.grams')} · ${jalali(range.from, 'd MMMM')} ${t('admin.reports.until')} ${jalali(range.to, 'd MMMM yyyy')}`;
  return (
    <div className="reports__chart">
      <div className="reports__legend">
        <span className="reports__key reports__key--buy">{t('admin.reports.customerBuy')}</span>
        <span className="reports__key reports__key--sell">{t('admin.reports.customerSell')}</span>
      </div>
      {maxMg === 0n ? <p className="sg-t-body admin__muted">{t('admin.reports.volumeEmpty')}</p> : null}
      <div className="reports__plot" dir="ltr">
        <div className="reports__yaxis" aria-hidden="true">
          {[top, (top * 2) / 3, top / 3, 0].map((v) => (
            <span key={v}>{count(v)}</span>
          ))}
        </div>
        <div className="reports__bars">
          {buckets.map((b) => {
            const label = `${b.label} · ${t('admin.reports.customerBuy')}: ${grams(b.buyMg)} ${t('admin.reports.grams')} · ${t('admin.reports.customerSell')}: ${grams(b.sellMg)} ${t('admin.reports.grams')}`;
            return (
              <div key={b.start} className="reports__bucket" role="img" tabIndex={0} aria-label={label} title={label}>
                <div className="reports__pair">
                  <span className="reports__bar reports__bar--buy" style={{ blockSize: pct(b.buyMg) }} />
                  <span className="reports__bar reports__bar--sell" style={{ blockSize: pct(b.sellMg) }} />
                </div>
                <span className="reports__xlabel" aria-hidden="true">{buckets.length > 16 ? '' : b.label}</span>
              </div>
            );
          })}
        </div>
      </div>
      <p className="sg-t-caption admin__muted">{caption}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Rejections
// ---------------------------------------------------------------------------

function RejectionsCard({ qs }: { qs: string }) {
  const q = useStaffQuery<{ rejections: ReportRejectionsView }>([...KEY, 'rejections', qs], `/v1/staff/reports/rejections?${qs}`);
  return (
    <section className="admin__panel">
      <CardHead title={t('admin.reports.rejections')} hint={t('admin.reports.rejectionsHint')} />
      {q.isPending ? <TableSkeleton /> : q.isError ? <LoadError /> : <RejectionsTable r={q.data.rejections} />}
    </section>
  );
}

function RejectionsTable({ r }: { r: ReportRejectionsView }) {
  const total = r.rows.reduce((s, row) => s + row.buy + row.sell, 0);
  const share = (n: number, of: number): string => (of > 0 ? formatPpmPercent((BigInt(n) * 1_000_000n) / BigInt(of)) : '—');
  // "other" is not in the design: shown only when it happened
  const rows = r.rows.filter((row) => row.reason !== 'OTHER' || row.buy + row.sell > 0);
  return (
    <div className="admin__table-wrap">
      <table className="admin__table">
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
              <td className="finance__num">{count(row.buy)}</td>
              <td className="finance__num">{count(row.sell)}</td>
              <td className="finance__num">{share(row.buy + row.sell, total)}</td>
            </tr>
          ))}
          <tr className="reports__total">
            <td>{`${t('admin.reports.total')} · ${share(total, r.ordersPlaced)} ${t('admin.reports.ofOrders')}`}</td>
            <td className="finance__num">{count(rows.reduce((s, row) => s + row.buy, 0))}</td>
            <td className="finance__num">{count(rows.reduce((s, row) => s + row.sell, 0))}</td>
            <td className="finance__num">{total > 0 ? share(total, total) : '—'}</td>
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
  const q = useStaffQuery<{ topCustomers: ReportTopCustomersView }>([...KEY, 'top', from, today], `/v1/staff/reports/top-customers?from=${from}&to=${today}`);
  return (
    <section className="admin__panel">
      <CardHead title={t('admin.reports.topCustomers')} hint={t('admin.reports.topCustomersHint')} />
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError ? (
        <LoadError />
      ) : q.data.topCustomers.customers.length === 0 ? (
        <p className="sg-t-body admin__muted">{t('admin.reports.topEmpty')}</p>
      ) : (
        <div className="admin__table-wrap">
          <table className="admin__table" aria-label={t('admin.reports.topCustomersShort')}>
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
                    <span className="reports__customer">
                      <Link to="/customers/$id" params={{ id: c.customerId }}>{c.name ?? t('admin.reports.unnamed')}</Link>
                      <span className="sg-t-caption admin__muted">{tDynamic(`level.${c.level}`)}</span>
                    </span>
                  </td>
                  <td className="finance__num">{formatTomanFromRial(c.volumeIrr)}</td>
                  <td className="finance__num">{count(c.trades)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Customer growth
// ---------------------------------------------------------------------------

function GrowthCard({ qs }: { qs: string }) {
  const q = useStaffQuery<{ customerGrowth: ReportCustomerGrowthView }>([...KEY, 'growth', qs], `/v1/staff/reports/customer-growth?${qs}`);
  return (
    <section className="admin__panel">
      <CardHead title={t('admin.reports.growth')} hint={t('admin.reports.growthHint')} />
      {q.isPending ? <TableSkeleton /> : q.isError ? <LoadError /> : <GrowthChart days={q.data.customerGrowth.days} />}
    </section>
  );
}

function GrowthChart({ days }: { days: ReportCustomerGrowthView['days'] }) {
  const totals = days.map((d) => d.total);
  const lo = Math.min(...totals);
  const hi = Math.max(...totals);
  const span = hi - lo || 1;
  const x = (i: number): number => (days.length === 1 ? 50 : (i / (days.length - 1)) * 100);
  const y = (v: number): number => 90 - ((v - lo) / span) * 80;
  const points = days.map((d, i) => `${x(i)},${y(d.total)}`).join(' ');
  const every = Math.max(1, Math.ceil(days.length / 7));
  return (
    <div className="reports__chart">
      <div className="reports__plot" dir="ltr">
        <div className="reports__yaxis" aria-hidden="true">
          {[hi, Math.round((hi + lo) / 2), lo].map((v, i) => (
            <span key={i}>{count(v)}</span>
          ))}
        </div>
        <div className="reports__line">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="reports__svg">
            <polyline points={points} fill="none" vectorEffect="non-scaling-stroke" className="reports__polyline" />
          </svg>
          <div className="reports__points">
            {days.map((d, i) => {
              const label = `${jalali(d.date, 'd MMMM')} · ${t('admin.reports.customers')}: ${count(d.total)}`;
              return (
                <span
                  key={d.date}
                  className="reports__point"
                  role="img"
                  tabIndex={0}
                  aria-label={label}
                  title={label}
                  style={{ insetInlineStart: `${x(i)}%`, insetBlockStart: `${y(d.total)}%` }}
                />
              );
            })}
          </div>
          <div className="reports__xaxis" aria-hidden="true">
            {days.map((d, i) => (i % every === 0 ? <span key={d.date} style={{ insetInlineStart: `${x(i)}%` }}>{jalali(d.date, 'd')}</span> : null))}
          </div>
        </div>
      </div>
    </div>
  );
}
