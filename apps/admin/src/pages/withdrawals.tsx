import type { WithdrawalView } from '@sharghi/contracts';
import { t, toPersianDigits } from '@sharghi/i18n';
import { Alert, Button, Checkbox, SegmentedControl, TextField, type StatusTone } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { staffText, useStaffAction, useStaffQuery } from '../api.js';
import { AdminPage, Badge, ConfirmAction, LoadError, TableSkeleton, toman, when } from './common.js';

type StaffWithdrawal = WithdrawalView & {
  customerId: string;
  holderName: string | null;
  holdUntil: string | null;
  firstApprovedBy: string | null;
  returnReason: string | null;
};

const GROUPS = {
  pending: ['REQUESTED', 'ON_HOLD', 'READY', 'SECOND_APPROVAL'],
  paid: ['PAID'],
  returned: ['RETURNED', 'CANCELLED'],
} as const;

function badge(w: StaffWithdrawal): { tone: StatusTone; label: string } {
  switch (w.state) {
    case 'ON_HOLD':
      return { tone: 'warning', label: w.holdReason?.startsWith('NO_TRADE') ? t('admin.withdraw.untraded') : t('admin.withdraw.hold') };
    case 'READY':
      return { tone: 'gold', label: t('admin.withdraw.ready') };
    case 'SECOND_APPROVAL':
      return { tone: 'info', label: t('admin.deposit.secondPerson') };
    case 'PAID':
      return { tone: 'success', label: t('admin.withdraw.paid') };
    case 'RETURNED':
    case 'CANCELLED':
      return { tone: 'neutral', label: t('admin.withdraw.returned') };
    default:
      return { tone: 'warning', label: t('admin.state.pending') };
  }
}

function RowActions({ w }: { w: StaffWithdrawal }) {
  const action = useStaffAction(['staff-withdrawals']);
  const [tracking, setTracking] = useState('');
  const [reason, setReason] = useState('');
  const target = `${toman(w.amountIrr)} ${t('common.toman')} → ${w.ibanMasked ?? ''} (${w.holderName ?? ''})`;
  const error = action.error ? <Alert tone="danger" title={action.error} /> : null;
  return (
    <div className="admin__actions">
      {w.state === 'ON_HOLD' ? (
        <ConfirmAction label={t('admin.release')} title={t('admin.release')} description={target} busy={action.busy} extra={error}
          onConfirm={async () => (await action.run(`/v1/staff/withdrawals/${w.id}/release`)) !== null} />
      ) : null}
      {w.state === 'READY' ? (
        <ConfirmAction label={t('admin.approve')} title={t('admin.secondApproval')} description={target} variant="tonal" busy={action.busy} extra={error}
          onConfirm={async () => (await action.run(`/v1/staff/withdrawals/${w.id}/approve`)) !== null} />
      ) : null}
      {w.state === 'READY' || w.state === 'SECOND_APPROVAL' ? (
        <ConfirmAction
          label={t('admin.withdraw.payWithTracking')}
          title={t('admin.withdraw.payWithTracking')}
          description={target}
          busy={action.busy}
          extra={<>
            <TextField label={t('withdraw.trackingCode')} value={tracking} onChange={setTracking} inputDir="ltr" />
            {error}
          </>}
          onConfirm={async () => tracking.trim().length >= 4 && (await action.run(`/v1/staff/withdrawals/${w.id}/pay`, { trackingNumber: tracking.trim() })) !== null}
        />
      ) : null}
      {w.state === 'ON_HOLD' || w.state === 'READY' || w.state === 'SECOND_APPROVAL' ? (
        <ConfirmAction
          label={t('admin.return')}
          title={t('admin.return')}
          description={target}
          variant="danger-soft"
          busy={action.busy}
          extra={<>
            <TextField label={t('deposit.reason')} value={reason} onChange={setReason} />
            {error}
          </>}
          onConfirm={async () => reason.trim() !== '' && (await action.run(`/v1/staff/withdrawals/${w.id}/return`, { reason: reason.trim() })) !== null}
        />
      ) : null}
    </div>
  );
}

export function WithdrawalsPage() {
  const [group, setGroup] = useState<keyof typeof GROUPS>('pending');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const list = useStaffQuery<{ withdrawals: StaffWithdrawal[] }>(['staff-withdrawals'], '/v1/staff/withdrawals');
  const batch = useStaffAction(['staff-withdrawals']);
  const rows = (list.data?.withdrawals ?? []).filter((w) => (GROUPS[group] as readonly string[]).includes(w.state));
  const batchable = rows.filter((w) => (w.state === 'READY' || w.state === 'SECOND_APPROVAL') && w.payoutBatchId === null);
  const chosen = batchable.filter((w) => selected.has(w.id));
  const chosenTotal = chosen.reduce((s, w) => s + BigInt(w.amountIrr), 0n);

  async function createBatch(): Promise<boolean> {
    const res = await batch.run('/v1/staff/withdrawals/payout-batches', { withdrawalIds: chosen.map((w) => w.id) });
    const id = (res?.['batch'] as { id?: string } | undefined)?.id;
    if (!id) return false;
    const csv = await staffText(`/v1/staff/withdrawals/payout-batches/${id}/file`);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `payout-${id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setSelected(new Set());
    return true;
  }

  return (
    <AdminPage
      title={t('admin.withdrawals')}
      actions={
        <ConfirmAction
          label={t('admin.withdraw.batch')}
          title={t('admin.withdraw.batch')}
          description={`${toPersianDigits(chosen.length)} · ${toman(chosenTotal.toString())} ${t('common.toman')}`}
          isDisabled={chosen.length === 0}
          busy={batch.busy}
          extra={batch.error ? <Alert tone="danger" title={batch.error} /> : undefined}
          onConfirm={createBatch}
        />
      }
    >
      <SegmentedControl
        aria-label={t('admin.withdrawals')}
        options={[
          { id: 'pending', label: t('admin.withdraw.pendingPay') },
          { id: 'paid', label: t('admin.withdraw.paid') },
          { id: 'returned', label: t('admin.withdraw.returned') },
        ]}
        value={group}
        onChange={(id) => setGroup(id as keyof typeof GROUPS)}
      />
      {list.isPending ? <TableSkeleton /> : list.isError ? <LoadError /> : (
        <div className="admin__table-wrap">
          <table className="admin__table">
            <thead>
              <tr>
                <th />
                <th>{t('admin.customer')}</th>
                <th>{t('admin.amountToman')}</th>
                <th>{t('admin.withdraw.destIban')}</th>
                <th>{t('deposit.paidAt')}</th>
                <th>{t('admin.status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((w) => {
                const b = badge(w);
                const canBatch = batchable.includes(w);
                return (
                  <tr key={w.id}>
                    <td>
                      {canBatch ? (
                        <Checkbox
                          aria-label={w.id}
                          isSelected={selected.has(w.id)}
                          onChange={(on) => setSelected((s) => {
                            const next = new Set(s);
                            if (on) next.add(w.id); else next.delete(w.id);
                            return next;
                          })}
                        />
                      ) : null}
                    </td>
                    <td><Link to="/customers/$id" params={{ id: w.customerId }}>{w.holderName ?? w.customerId.slice(-8)}</Link></td>
                    <td>{toman(w.amountIrr)}</td>
                    <td className="sg-ltr">{w.ibanMasked ? toPersianDigits(w.ibanMasked) : '—'}</td>
                    <td>{when(w.createdAt)}</td>
                    <td>
                      <Badge tone={b.tone}>{b.label}</Badge>
                      {w.paidTrackingNumber ? <div className="sg-t-caption sg-ltr">{w.paidTrackingNumber}</div> : null}
                    </td>
                    <td><RowActions w={w} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 ? <p className="sg-t-body admin__muted">{t('common.empty')}</p> : null}
        </div>
      )}
      {group === 'pending' && batchable.length > 0 ? (
        <Button size="sm" variant="ghost" onPress={() => setSelected(new Set(batchable.map((w) => w.id)))}>✓ {toPersianDigits(batchable.length)}</Button>
      ) : null}
    </AdminPage>
  );
}
