import { t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, TextField } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import { AdminPage, Badge, ConfirmAction, LoadError, TableSkeleton, when } from './common.js';

interface StaffKycRequest {
  id: string;
  customerId: string;
  level: 'L1' | 'L2' | 'L3';
  state: string;
  checkResult: string | null;
  customerLevel: string;
  name: string | null;
  nationalIdMasked: string | null;
  createdAt: string;
  documents: Array<{ kind: string; contentType: string; sizeBytes: number }>;
}

function Decide({ r }: { r: StaffKycRequest }) {
  const action = useStaffAction(['staff-kyc']);
  const [reason, setReason] = useState('');
  const description = `${r.name ?? r.customerId.slice(-8)} · ${tDynamic(`level.${r.customerLevel}`)} → ${tDynamic(`level.${r.level}`)}`;
  const error = action.error ? <Alert tone="danger" title={action.error} /> : null;
  const reasonField = (
    <>
      <TextField label={t('deposit.reason')} value={reason} onChange={setReason} />
      {error}
    </>
  );
  return (
    <div className="admin__actions">
      <ConfirmAction label={t('admin.approve')} title={t('admin.approve')} description={description} busy={action.busy} extra={error}
        onConfirm={async () => (await action.run(`/v1/staff/kyc/${r.id}/approve`)) !== null} />
      <ConfirmAction label={t('admin.requestCorrection')} title={t('admin.requestCorrection')} description={description} variant="tonal" busy={action.busy} extra={reasonField}
        onConfirm={async () => reason.trim() !== '' && (await action.run(`/v1/staff/kyc/${r.id}/request-correction`, { reason: reason.trim() })) !== null} />
      <ConfirmAction label={t('admin.reject')} title={t('admin.reject')} description={description} variant="danger-soft" busy={action.busy} extra={reasonField}
        onConfirm={async () => reason.trim() !== '' && (await action.run(`/v1/staff/kyc/${r.id}/reject`, { reason: reason.trim() })) !== null} />
    </div>
  );
}

export function KycReviewPage() {
  const list = useStaffQuery<{ requests: StaffKycRequest[] }>(['staff-kyc'], '/v1/staff/kyc?state=UNDER_REVIEW');
  return (
    <AdminPage title={t('admin.kyc')}>
      <h2 className="sg-t-title">{t('admin.kyc.pending')}</h2>
      {list.isPending ? <TableSkeleton /> : list.isError ? <LoadError /> : (
        <div className="admin__table-wrap">
          <table className="admin__table">
            <thead>
              <tr>
                <th>{t('admin.customer')}</th>
                <th>{t('admin.level')}</th>
                <th>{t('kyc.nationalId')}</th>
                <th>✓</th>
                <th>{t('deposit.paidAt')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.data.requests.map((r) => (
                <tr key={r.id}>
                  <td><Link to="/customers/$id" params={{ id: r.customerId }}>{r.name ?? r.customerId.slice(-8)}</Link></td>
                  <td>{tDynamic(`level.${r.customerLevel}`)} ← {tDynamic(`level.${r.level}`)}</td>
                  <td className="sg-ltr">{r.nationalIdMasked ? toPersianDigits(r.nationalIdMasked) : '—'}</td>
                  <td>
                    {r.checkResult ? <Badge tone={r.checkResult === 'match' ? 'success' : r.checkResult === 'mismatch' ? 'danger' : 'warning'}>{r.checkResult}</Badge> : null}
                    {r.documents.map((d) => <Badge key={d.kind} tone="neutral">{d.kind}</Badge>)}
                  </td>
                  <td>{when(r.createdAt)}</td>
                  <td><Decide r={r} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data.requests.length === 0 ? <p className="sg-t-body admin__muted">{t('common.empty')}</p> : null}
        </div>
      )}
    </AdminPage>
  );
}
