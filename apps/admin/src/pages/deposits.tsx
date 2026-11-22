import { DEPOSIT_REJECT_REASONS, type DepositView } from '@sharghi/contracts';
import { t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, Button, SegmentedControl, type StatusTone } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import { AdminPage, Badge, ConfirmAction, LoadError, TableSkeleton, toman, when } from './common.js';

type StaffDeposit = DepositView & { customerId: string; firstApprovedBy: string | null; approvedBy: string | null };

const GROUPS = {
  pending: ['SUBMITTED', 'UNDER_REVIEW', 'AWAITING_STATEMENT', 'FIRST_APPROVED'],
  approved: ['APPROVED'],
  rejected: ['REJECTED'],
} as const;

function depositBadge(d: StaffDeposit): { tone: StatusTone; label: string } {
  switch (d.state) {
    case 'APPROVED':
      return { tone: 'success', label: t('admin.deposit.approved') };
    case 'REJECTED':
      return { tone: 'danger', label: t('admin.deposit.rejectedOne') };
    case 'FIRST_APPROVED':
      return { tone: 'info', label: t('admin.deposit.secondPerson') };
    case 'AWAITING_STATEMENT':
      return d.statementCheck === 'MATCHED'
        ? { tone: 'gold', label: t('admin.state.pending') }
        : { tone: 'warning', label: t('admin.deposit.awaitingStatement') };
    default:
      return { tone: 'warning', label: t('admin.state.pending') };
  }
}

function checkTone(v: string): StatusTone {
  return v === 'PASS' || v === 'MATCHED' ? 'success' : v === 'FAIL' || v === 'AMOUNT_MISMATCH' ? 'danger' : 'neutral';
}

function StatementImport() {
  const [csv, setCsv] = useState('');
  const action = useStaffAction(['staff-deposits']);
  const [result, setResult] = useState<string | null>(null);
  return (
    <details className="admin__panel">
      <summary className="sg-t-body-strong">{t('admin.importStatement')}</summary>
      <textarea
        className="admin__textarea sg-ltr"
        rows={6}
        value={csv}
        onChange={(e) => setCsv(e.target.value)}
        placeholder="tracking_number,amount_irr,occurred_at,counterparty_ref,company_iban"
        aria-label={t('admin.importStatement')}
      />
      <input
        type="file"
        accept=".csv,text/csv"
        aria-label={t('admin.importStatement')}
        onChange={(e) => void e.target.files?.[0]?.text().then(setCsv)}
      />
      {action.error ? <Alert tone="danger" title={action.error} /> : null}
      {result ? <p className="sg-t-caption">{result}</p> : null}
      <Button
        size="sm"
        variant="primary"
        loading={action.busy}
        isDisabled={csv.trim() === '' || action.busy}
        onPress={() =>
          void action.run('/v1/staff/deposits/statements', { csv }).then((res) => {
            if (res) setResult(`+${toPersianDigits(String(res['inserted']))} / ${toPersianDigits(String(res['duplicates']))}`);
          })
        }
      >
        {t('admin.importStatement')}
      </Button>
    </details>
  );
}

function DepositActions({ d }: { d: StaffDeposit }) {
  const action = useStaffAction(['staff-deposits']);
  const [reason, setReason] = useState<(typeof DEPOSIT_REJECT_REASONS)[number]>('NOT_IN_STATEMENT');
  const open = d.state !== 'APPROVED' && d.state !== 'REJECTED';
  if (!open) return null;
  const target = `${toman(d.amountIrr)} ${t('common.toman')} · ${d.trackingNumber}`;
  return (
    <div className="admin__actions">
      {(d.state === 'AWAITING_STATEMENT' || d.state === 'FIRST_APPROVED') ? (
        <ConfirmAction
          label={d.state === 'FIRST_APPROVED' ? t('admin.secondApproval') : t('admin.approve')}
          title={t('admin.approve')}
          description={target}
          busy={action.busy}
          isDisabled={d.statementCheck !== 'MATCHED' || d.cardCheck !== 'PASS'}
          extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
          onConfirm={async () => (await action.run(`/v1/staff/deposits/${d.id}/approve`)) !== null}
        />
      ) : null}
      <Button size="sm" variant="ghost" onPress={() => void action.run(`/v1/staff/deposits/${d.id}/recheck`)}>↻</Button>
      <ConfirmAction
        label={t('admin.reject')}
        title={t('admin.reject')}
        description={target}
        variant="danger-soft"
        busy={action.busy}
        extra={
          <select className="admin__select" value={reason} onChange={(e) => setReason(e.target.value as typeof reason)} aria-label={t('deposit.reason')}>
            {DEPOSIT_REJECT_REASONS.map((r) => (
              <option key={r} value={r}>{tDynamic(`depositReject.${r}`)}</option>
            ))}
          </select>
        }
        onConfirm={async () => (await action.run(`/v1/staff/deposits/${d.id}/reject`, { reason })) !== null}
      />
    </div>
  );
}

export function DepositsPage() {
  const [group, setGroup] = useState<keyof typeof GROUPS>('pending');
  const list = useStaffQuery<{ deposits: StaffDeposit[] }>(['staff-deposits'], '/v1/staff/deposits');
  const rec = useStaffQuery<{ balanced: boolean; differenceIrr: string }>(['staff-deposits', 'rec'], '/v1/staff/deposits/reconciliation');
  const rows = (list.data?.deposits ?? []).filter((d) => (GROUPS[group] as readonly string[]).includes(d.state));

  return (
    <AdminPage
      title={t('admin.deposits')}
      actions={rec.data ? <Badge tone={rec.data.balanced ? 'success' : 'danger'}>{rec.data.balanced ? '✓' : toman(rec.data.differenceIrr)}</Badge> : null}
    >
      <SegmentedControl
        aria-label={t('admin.deposits')}
        options={[
          { id: 'pending', label: t('admin.state.pending') },
          { id: 'approved', label: t('admin.state.approved') },
          { id: 'rejected', label: t('admin.state.rejected') },
        ]}
        value={group}
        onChange={(id) => setGroup(id as keyof typeof GROUPS)}
      />
      <StatementImport />
      {list.isPending ? <TableSkeleton /> : list.isError ? <LoadError /> : (
        <div className="admin__table-wrap">
          <table className="admin__table">
            <thead>
              <tr>
                <th>{t('admin.customer')}</th>
                <th>{t('admin.amountToman')}</th>
                <th>{t('deposit.fromCard')}</th>
                <th>{t('deposit.tracking')}</th>
                <th>{t('deposit.paidAt')}</th>
                <th>✓</th>
                <th>{t('admin.status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => {
                const badge = depositBadge(d);
                return (
                  <tr key={d.id}>
                    <td><Link to="/customers/$id" params={{ id: d.customerId }} className="sg-ltr">{d.customerId.slice(-8)}</Link></td>
                    <td>{toman(d.amountIrr)}</td>
                    <td className="sg-ltr">{d.sourceCardMasked ? toPersianDigits(d.sourceCardMasked) : '—'}</td>
                    <td className="sg-ltr">{d.trackingNumber}</td>
                    <td>{when(d.paidAt)}</td>
                    <td>
                      <Badge tone={checkTone(d.cardCheck)}>{d.cardCheck}</Badge> <Badge tone={checkTone(d.statementCheck)}>{d.statementCheck}</Badge>
                    </td>
                    <td>
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                      {d.rejectReason ? <div className="sg-t-caption">{tDynamic(`depositReject.${d.rejectReason}`)}</div> : null}
                    </td>
                    <td><DepositActions d={d} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 ? <p className="sg-t-body admin__muted">{t('common.empty')}</p> : null}
        </div>
      )}
    </AdminPage>
  );
}
