import type { StaffDashboard } from '@sharghi/contracts';
import { formatGramsFromMg, formatPpmPercent, formatTehranJalali, t, toPersianDigits } from '@sharghi/i18n';
import { Alert } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useStaffQuery, useStaffStream } from '../api.js';
import { AdminPage, Badge, LoadError, TableSkeleton, toman } from './common.js';

function QueueCard({ to, count, label, hint }: { to: string; count: number; label: string; hint?: ReactNode }) {
  return (
    <Link to={to} className="admin__panel sg-focusable">
      <span className="sg-t-title">{toPersianDigits(count)}</span>
      <span className="sg-t-body-strong">{label}</span>
      {hint ? <span className="sg-t-caption admin__muted">{hint}</span> : null}
    </Link>
  );
}

/** AdminDashboard basics (Phase 3): queues needing action, market and kills, coverage / capacity / liquidity. */
export function DashboardPage() {
  const q = useStaffQuery<{ dashboard: StaffDashboard }>(['staff-dashboard'], '/v1/staff/dashboard', { refetchIntervalMs: 15_000 });
  useStaffStream({ desk: [['staff-dashboard']], price: [['staff-dashboard']] });
  if (q.isPending) return <AdminPage title={t('admin.dashboard')}><TableSkeleton /></AdminPage>;
  if (q.isError || !q.data?.dashboard) return <AdminPage title={t('admin.dashboard')}><LoadError /></AdminPage>;
  const d = q.data.dashboard;
  const gold = d.capacity?.find((c) => c.instrument === 'GOLD_750');
  const coin = d.capacity?.find((c) => c.instrument === 'EMAMI_COIN');
  const totalOpen = d.queues.deskOpen + d.queues.manualReview + d.queues.depositsPending + d.queues.withdrawalsPending + d.queues.kycPending + d.queues.approvalsPending;
  return (
    <AdminPage
      title={t('admin.dashboard')}
      actions={<Link to="/market" className="sg-t-body-strong">{t('admin.dashboardPage.emergencyStop')}</Link>}
    >
      <p className="sg-t-caption admin__muted">{formatTehranJalali(new Date(d.now))}</p>
      <p className="sg-t-body">
        {t('admin.market.status')}:{' '}
        {d.market.open ? <Badge tone="success">{t('admin.market.active')}</Badge> : <Badge tone="danger">{t('market.closedTitle')}</Badge>}
      </p>
      {d.exposureBreached ? <Alert tone="danger" title={t('admin.desk.exposureBreached')} /> : null}
      {d.kills.length > 0 ? (
        <Alert
          tone="warning"
          title={`${t('admin.dashboardPage.killsActive')}: ${d.kills
            .map((k) => (k.scope === 'GLOBAL' ? t('admin.market.globalKill') : `${t(`instrument.${k.instrument!}` as const)} · ${k.side === 'BUY' ? t('admin.market.customerBuy') : t('admin.market.customerSell')}`))
            .join('، ')}`}
        />
      ) : null}

      <h2 className="sg-t-title">
        {t('admin.dashboardPage.needsAction')} · {toPersianDigits(totalOpen)}
      </h2>
      <div className="admin__grid">
        <QueueCard
          to="/desk"
          count={d.queues.deskOpen + d.queues.manualReview}
          label={t('admin.dashboardPage.deskOrders')}
          hint={d.queues.nearestDeadline ? `${t('admin.dashboardPage.nearestDeadline')} ${formatTehranJalali(new Date(d.queues.nearestDeadline), 'HH:mm:ss')}` : undefined}
        />
        <QueueCard to="/deposits" count={d.queues.depositsPending} label={t('admin.dashboardPage.deposits')} />
        <QueueCard to="/withdrawals" count={d.queues.withdrawalsPending} label={t('admin.dashboardPage.withdrawals')} />
        <QueueCard to="/kyc" count={d.queues.kycPending} label={t('admin.dashboardPage.kyc')} />
        <QueueCard to="/settings" count={d.queues.approvalsPending} label={t('admin.dashboardPage.approvals')} />
      </div>

      <div className="admin__grid">
        <div className="admin__panel">
          <span className="sg-t-caption admin__muted">{t('admin.dashboardPage.coverage')}</span>
          <span className="sg-t-title">{gold?.coveragePpm ? formatPpmPercent(gold.coveragePpm) : '—'}</span>
          <span className="sg-t-caption">{t('admin.dashboardPage.coverageHint')}</span>
        </div>
        <div className="admin__panel">
          <span className="sg-t-caption admin__muted">{t('admin.dashboardPage.sellCapacity')}</span>
          <span className="sg-t-title">{gold ? `${formatGramsFromMg(BigInt(gold.capacity))} ${t('unit.grams')}` : '—'}</span>
          <span className="sg-t-caption">
            {t('admin.dashboardPage.sellCapacityHint')} · {t('instrument.EMAMI_COIN')}: {coin ? toPersianDigits(coin.capacity) : '—'}{' '}
            {coin?.coveragePpm ? `(${t('admin.dashboardPage.coinCoverage')} ${formatPpmPercent(coin.coveragePpm)})` : ''}
          </span>
        </div>
        <div className="admin__panel">
          <span className="sg-t-caption admin__muted">{t('admin.dashboardPage.liquidity')}</span>
          <span className="sg-t-title">{toman(d.freeLiquidityIrr)} {t('common.toman')}</span>
          <span className="sg-t-caption">{t('admin.dashboardPage.liquidityHint')}</span>
        </div>
        <div className="admin__panel">
          <span className="sg-t-caption admin__muted">{t('admin.orders.today')}</span>
          <span className="sg-t-title">{toPersianDigits(d.today.orders)}</span>
          <span className="sg-t-caption">
            {t('admin.orders.completed')} {toPersianDigits(d.today.completed)} · {toman(d.today.completedValueIrr)} {t('common.toman')}
          </span>
        </div>
      </div>
    </AdminPage>
  );
}
