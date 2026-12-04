import type { DashboardAlert, ReportRunView, ReportVolumeView, StaffDashboard, StaffOrderList } from '@sharghi/contracts';
import { formatGramsFromMg, formatPpmPercent, formatTehranJalali, formatToman, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, Button, SegmentedControl, type AlertTone } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { useStaffAction, useStaffQuery, useStaffStream } from '../api.js';
import { AdminPage, Badge, LoadError, TableSkeleton, toman } from './common.js';
import { saveCsv } from './csv.js';
import { addDays, jalali } from './jalali.js';
import { orderQty, orderStateBadge } from './orders.js';
import { bucketVolume, VolumeChart } from './reports.js';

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

/** AdminDashboard (Phase 5 slice 7a, P5-33): the complete design. Every figure comes from `GET /v1/staff/dashboard`. */
export function DashboardPage() {
  const q = useStaffQuery<{ dashboard: StaffDashboard }>([...KEY], '/v1/staff/dashboard', { refetchIntervalMs: 15_000 });
  useStaffStream({ desk: [[...KEY], ['staff-dashboard-orders']], price: [[...KEY]] });
  if (q.isPending) return <AdminPage title={t('admin.dashboard')}><TableSkeleton /></AdminPage>;
  if (q.isError || !q.data?.dashboard) return <AdminPage title={t('admin.dashboard')}><LoadError /></AdminPage>;
  const d = q.data.dashboard;

  const actions = (
    <div className="admin__actions">
      <DayReportButton today={d.today.date} />
      <Link to="/market" className="sg-t-body-strong">{t('admin.dashboardPage.emergencyStop')}</Link>
    </div>
  );

  return (
    <AdminPage title={t('admin.dashboard')} actions={actions}>
      <p className="sg-t-caption admin__muted">
        {formatTehranJalali(new Date(d.now), 'EEEE d MMMM yyyy')} · {t('admin.dashboardPage.updated')} {clock(d.now)}
      </p>
      <p className="sg-t-body">
        {t('admin.market.status')}:{' '}
        {d.market.open ? <Badge tone="success">{t('admin.market.active')}</Badge> : <Badge tone="danger">{t('market.closedTitle')}</Badge>}
      </p>
      {d.kills.length > 0 ? (
        <Alert
          tone="warning"
          title={`${t('admin.dashboardPage.killsActive')}: ${d.kills
            .map((k) => (k.scope === 'GLOBAL' ? t('admin.market.globalKill') : `${t(`instrument.${k.instrument!}` as const)} · ${k.side === 'BUY' ? t('admin.market.customerBuy') : t('admin.market.customerSell')}`))
            .join('، ')}`}
        />
      ) : null}

      <Queues d={d} />
      <Positions d={d} />

      <div className="reports__split">
        <VolumeCard today={d.today.date} />
        <MidPriceCard d={d} />
      </div>
      <div className="reports__split">
        <TodayCard d={d} />
        <AlertsCard alerts={d.alerts} />
      </div>
      <LatestOrdersCard />
    </AdminPage>
  );
}

// ---------------------------------------------------------------------------
// Needs action
// ---------------------------------------------------------------------------

function QueueCard({ to, count, label, hint }: { to?: string; count: number; label: string; hint?: ReactNode | undefined }) {
  const body = (
    <>
      <span className="sg-t-title">{toPersianDigits(count)}</span>
      <span className="sg-t-body-strong">{label}</span>
      {hint ? <span className="sg-t-caption admin__muted">{hint}</span> : null}
    </>
  );
  return to ? (
    <Link to={to} className="admin__panel sg-focusable">
      {body}
    </Link>
  ) : (
    <div className="admin__panel">{body}</div>
  );
}

function Queues({ d }: { d: StaffDashboard }) {
  const qs = d.queues;
  const desk = qs.deskOpen + qs.manualReview;
  const total = desk + qs.depositsPending + qs.withdrawalsPending + qs.kycPending + qs.approvalsPending;
  const oldest = (at: string | null) => (at ? `${t('admin.dashboardPage.oldest')} ${ago(at, d.now)}` : undefined);
  const waiting = (n: number, irr: string) => (n > 0 ? `${tomanText(irr)} ${t('admin.dashboardPage.waiting')}` : undefined);
  return (
    <section aria-labelledby="dashboard-queues" className="admin__stack">
      <div>
        <h2 id="dashboard-queues" className="sg-t-title">{t('admin.dashboardPage.needsAction')}</h2>
        <p className="sg-t-caption admin__muted">
          {toPersianDigits(total)} {t('admin.dashboardPage.openTotal')}
        </p>
      </div>
      <div className="dashboard__queues">
        <QueueCard
          to="/desk"
          count={desk}
          label={t('admin.dashboardPage.deskOrders')}
          hint={qs.nearestDeadline ? `${t('admin.dashboardPage.nearestDeadline')} ${formatTehranJalali(new Date(qs.nearestDeadline), 'HH:mm:ss')}` : undefined}
        />
        <QueueCard to="/deposits" count={qs.depositsPending} label={t('admin.dashboardPage.deposits')} hint={waiting(qs.depositsPending, qs.depositsPendingIrr)} />
        <QueueCard to="/withdrawals" count={qs.withdrawalsPending} label={t('admin.dashboardPage.withdrawals')} hint={waiting(qs.withdrawalsPending, qs.withdrawalsPendingIrr)} />
        <QueueCard to="/kyc" count={qs.kycPending} label={t('admin.dashboardPage.kyc')} hint={oldest(qs.kycOldestAt)} />
        <QueueCard to="/settings" count={qs.approvalsPending} label={t('admin.dashboardPage.approvals')} hint={oldest(qs.approvalsOldestAt)} />
        {/* Phase 6 owns physical delivery and support; until then they stay at zero */}
        <QueueCard count={0} label={t('admin.dashboardPage.delivery')} hint={t('admin.reports.phase6')} />
        <QueueCard count={0} label={t('admin.dashboardPage.support')} hint={t('admin.reports.phase6')} />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------

function Kpi({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode | undefined; tone?: 'ok' | 'bad' | undefined }) {
  return (
    <div className="admin__panel finance__kpi">
      <span className="sg-t-caption admin__muted">{label}</span>
      <span className="sg-t-title finance__num">{value}</span>
      {hint ? <span className={`sg-t-caption${tone === 'bad' ? ' reconcile__bad' : tone === 'ok' ? ' reconcile__ok' : ''}`}>{hint}</span> : null}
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
    <div className="finance__kpis">
      <Kpi
        label={t('admin.dashboardPage.coverage')}
        value={gold?.coveragePpm ? formatPpmPercent(gold.coveragePpm) : '—'}
        hint={covered === null ? undefined : covered ? t('admin.dashboardPage.coverageHint') : t('admin.dashboardPage.coverageLow')}
        tone={covered === false ? 'bad' : undefined}
      />
      <Kpi label={t('admin.dashboardPage.companyGold')} value={grams(d.positions.gold.companyOwned)} hint={t('admin.dashboardPage.companyGoldHint')} />
      <Kpi label={t('admin.dashboardPage.sellCapacity')} value={gold ? grams(gold.capacity) : '—'} hint={t('admin.dashboardPage.sellCapacityHint')} />
      <Kpi
        label={t('admin.dashboardPage.goldOpen')}
        value={open.open === null ? '—' : signedGrams(open.open)}
        hint={band(open.inBand, open.band, grams)}
        tone={open.inBand === false ? 'bad' : undefined}
      />
      <Kpi
        label={t('admin.dashboardPage.companyCoins')}
        value={`${toPersianDigits(d.positions.coins.companyOwned)} ${t('unit.coins')}`}
        hint={coinHint || undefined}
        tone={d.positions.coins.inBand === false ? 'bad' : undefined}
      />
      <Kpi label={t('admin.dashboardPage.liquidity')} value={tomanText(d.freeLiquidityIrr)} hint={t('admin.dashboardPage.liquidityHint')} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Charts
// ---------------------------------------------------------------------------

type VolumeDays = '14' | '30' | '90';

function VolumeCard({ today }: { today: string }) {
  const [days, setDays] = useState<VolumeDays>('14');
  const range = { from: addDays(today, 1 - Number(days)), to: today };
  const qs = `from=${range.from}&to=${range.to}`;
  // the same query as AdminReports, so the two screens share one cache entry
  const q = useStaffQuery<{ volume: ReportVolumeView }>(['staff-reports', 'volume', qs], `/v1/staff/reports/volume?${qs}`);
  return (
    <section className="admin__panel" aria-labelledby="dashboard-volume">
      <div className="reconcile__card-head">
        <h2 id="dashboard-volume" className="sg-t-body-strong">{t('admin.dashboardPage.volume')}</h2>
        <SegmentedControl
          aria-label={t('admin.reports.range')}
          value={days}
          onChange={(id) => setDays(id as VolumeDays)}
          options={[
            { id: '14', label: t('admin.dashboardPage.days14') },
            { id: '30', label: t('admin.dashboardPage.days30') },
            { id: '90', label: t('admin.dashboardPage.days90') },
          ]}
        />
      </div>
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError ? (
        <LoadError />
      ) : (
        <VolumeChart buckets={bucketVolume(q.data.volume.days, days === '90' ? 'week' : 'day')} range={range} />
      )}
    </section>
  );
}

function MidPriceCard({ d }: { d: StaffDashboard }) {
  const points = d.goldPrice.hourly;
  const latest = d.goldPrice.latest;
  return (
    <section className="admin__panel" aria-labelledby="dashboard-mid">
      <div className="reconcile__card-head">
        <div>
          <h2 id="dashboard-mid" className="sg-t-body-strong">{t('admin.dashboardPage.mid')}</h2>
          <p className="sg-t-caption admin__muted">{t('admin.dashboardPage.midHint')}</p>
        </div>
        <Link to="/pricing" className="sg-t-caption">{t('admin.pricing')}</Link>
      </div>
      {points.length === 0 ? <p className="sg-t-body admin__muted">{t('admin.dashboardPage.midEmpty')}</p> : <MidChart points={points} />}
      {latest ? (
        <dl className="dashboard__facts">
          <div>
            <dt className="sg-t-caption admin__muted">{t('admin.dashboardPage.publishedBuy')}</dt>
            <dd className="sg-t-body-strong finance__num">{formatToman(BigInt(latest.customerBuyToman))}</dd>
          </div>
          <div>
            <dt className="sg-t-caption admin__muted">{t('admin.dashboardPage.publishedSell')}</dt>
            <dd className="sg-t-body-strong finance__num">{formatToman(BigInt(latest.customerSellToman))}</dd>
          </div>
          <div>
            <dt className="sg-t-caption admin__muted">{t('admin.dashboardPage.source')}</dt>
            <dd className="sg-t-body">
              {tDynamic(`admin.pricing.source.${latest.source}`)} · {ago(latest.publishedAt, d.now)}
            </dd>
          </div>
        </dl>
      ) : null}
    </section>
  );
}

function MidChart({ points }: { points: StaffDashboard['goldPrice']['hourly'] }) {
  // presentation only: positions on the chart, never a price figure
  const mids = points.map((p) => Number(p.midToman));
  const lo = Math.min(...mids);
  const hi = Math.max(...mids);
  const span = hi - lo || 1;
  const x = (i: number): number => (points.length === 1 ? 50 : (i / (points.length - 1)) * 100);
  const y = (v: number): number => 90 - ((v - lo) / span) * 80;
  const line = points.map((p, i) => `${x(i)},${y(Number(p.midToman))}`).join(' ');
  const every = Math.max(1, Math.ceil(points.length / 6));
  return (
    <div className="reports__chart">
      <div className="reports__plot" dir="ltr">
        <div className="reports__yaxis" aria-hidden="true">
          {[hi, lo].map((v, i) => (
            <span key={i}>{formatToman(BigInt(v))}</span>
          ))}
        </div>
        <div className="reports__line">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="reports__svg">
            <polyline points={line} fill="none" vectorEffect="non-scaling-stroke" className="reports__polyline" />
          </svg>
          <div className="reports__points">
            {points.map((p, i) => {
              const label = `${clock(p.at)} · ${formatToman(BigInt(p.midToman))}`;
              return (
                <span
                  key={p.at}
                  className="reports__point"
                  role="img"
                  tabIndex={0}
                  aria-label={label}
                  title={label}
                  style={{ insetInlineStart: `${x(i)}%`, insetBlockStart: `${y(Number(p.midToman))}%` }}
                />
              );
            })}
          </div>
          <div className="reports__xaxis" aria-hidden="true">
            {points.map((p, i) => (i % every === 0 ? <span key={p.at} style={{ insetInlineStart: `${x(i)}%` }}>{clock(p.at)}</span> : null))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Today, alerts, latest orders
// ---------------------------------------------------------------------------

function GlanceRow({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="dashboard__glance-row">
      <dt className="sg-t-body admin__muted">{label}</dt>
      <dd className="sg-t-body-strong finance__num">
        {value}
        {note ? <span className="sg-t-caption admin__muted"> · {note}</span> : null}
      </dd>
    </div>
  );
}

function TodayCard({ d }: { d: StaffDashboard }) {
  const td = d.today;
  const auto = shareOf(td.autoApproved, td.orders);
  const notDone = shareOf(td.rejected + td.expired, td.orders);
  return (
    <section className="admin__panel" aria-labelledby="dashboard-today">
      <div className="reconcile__card-head">
        <h2 id="dashboard-today" className="sg-t-body-strong">{t('admin.dashboardPage.today')}</h2>
        <Link to="/reports" className="sg-t-caption">{t('admin.dashboardPage.fullReport')}</Link>
      </div>
      <dl className="dashboard__glance">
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
    </section>
  );
}

/** What an alert says, how serious it is and where it is handled. */
export function alertView(a: DashboardAlert): { tone: AlertTone; title: string; detail: string | null; to: string | null } {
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
      return { tone: 'info', title: t('admin.dashboardPage.alert.VAULT_COUNT_PENDING'), detail: t('admin.dashboardPage.alert.VAULT_COUNT_PENDING.detail'), to: '/treasury' };
  }
}

function AlertsCard({ alerts }: { alerts: DashboardAlert[] }) {
  return (
    <section className="admin__panel" aria-labelledby="dashboard-alerts">
      <h2 id="dashboard-alerts" className="sg-t-body-strong">{t('admin.dashboardPage.alerts')}</h2>
      {alerts.length === 0 ? (
        <p className="sg-t-body admin__muted">{t('admin.dashboardPage.noAlerts')}</p>
      ) : (
        <ul className="dashboard__alerts">
          {alerts.map((a, i) => {
            const v = alertView(a);
            return (
              <li key={`${a.code}-${i}`}>
                <Alert tone={v.tone} title={v.to ? <Link to={v.to}>{v.title}</Link> : v.title}>
                  {v.detail}
                </Alert>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function LatestOrdersCard() {
  const q = useStaffQuery<StaffOrderList>(['staff-dashboard-orders'], `/v1/staff/orders?limit=${LATEST_ORDERS}`, { refetchIntervalMs: 15_000 });
  return (
    <section className="admin__panel" aria-labelledby="dashboard-orders">
      <div className="reconcile__card-head">
        <h2 id="dashboard-orders" className="sg-t-body-strong">{t('admin.dashboardPage.latestOrders')}</h2>
        <Link to="/orders" className="sg-t-caption">{t('admin.dashboardPage.allOrders')}</Link>
      </div>
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError ? (
        <LoadError />
      ) : q.data.orders.length === 0 ? (
        <p className="sg-t-body admin__muted">{t('common.empty')}</p>
      ) : (
        <div className="admin__table-wrap">
          <table className="admin__table">
            <thead>
              <tr>
                <th>{t('admin.desk.number')}</th>
                <th>{t('admin.customer')}</th>
                <th>{t('admin.desk.type')}</th>
                <th>{t('admin.desk.asset')}</th>
                <th>{t('admin.desk.quantity')}</th>
                <th>{t('admin.orders.hour')}</th>
                <th>{t('admin.status')}</th>
              </tr>
            </thead>
            <tbody>
              {q.data.orders.map((o) => {
                const b = orderStateBadge(o);
                return (
                  <tr key={o.id}>
                    <td className="sg-ltr"><Link to="/orders/$id" params={{ id: o.id }}>{o.humanCode}</Link></td>
                    <td>{o.customerName ?? o.customerId.slice(-8)}</td>
                    <td>{o.side === 'BUY' ? t('trade.buy') : t('trade.sell')}</td>
                    <td>{t(`instrument.${o.instrument}` as const)}</td>
                    <td>{orderQty(o)}</td>
                    <td>{clock(o.createdAt)}</td>
                    <td><Badge tone={b.tone}>{b.label}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Day report
// ---------------------------------------------------------------------------

/** "Export the day's report": a fresh daily-trades file for today (P5-32), then its download. */
function DayReportButton({ today }: { today: string }) {
  const action = useStaffAction(['staff-reports', 'ready']);
  const [status, setStatus] = useState<'made' | 'failed' | null>(null);
  async function exportDay(): Promise<void> {
    setStatus(null);
    const res = await action.run('/v1/staff/reports/DAILY_TRADES/export', { from: today, to: today });
    if (!res) {
      setStatus('failed');
      return;
    }
    const run = res['run'] as ReportRunView;
    try {
      await saveCsv(`/v1/staff/reports/runs/${run.id}/download`, `daily_trades-${run.period.from}-${run.period.to}.csv`);
      setStatus('made');
    } catch {
      setStatus('failed');
    }
  }
  return (
    <>
      <Button size="sm" variant="ghost" loading={action.busy} onPress={() => void exportDay()}>
        {t('admin.dashboardPage.dayReport')}
      </Button>
      {status === 'made' ? (
        <span role="status" className="sg-t-caption">{t('admin.dashboardPage.dayReportMade')}</span>
      ) : status === 'failed' ? (
        <span role="alert" className="sg-t-caption reconcile__bad">{action.error ?? t('common.error')}</span>
      ) : null}
    </>
  );
}
