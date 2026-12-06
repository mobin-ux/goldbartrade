import type { BankInstrumentView, DepositView, Profile, Wallet, WithdrawalView } from '@sharghi/contracts';
import { formatGramsFromMg, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, SummaryRow, TextField } from '@sharghi/ui';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import { AdminPage, Badge, ConfirmAction, LoadError, TableSkeleton, toman, when } from './common.js';

interface CustomerRow {
  id: string;
  mobileMasked: string;
  status: 'ACTIVE' | 'RESTRICTED' | 'BLOCKED';
  level: string;
  name: string | null;
  createdAt: string;
}

const statusTone = (s: string) => (s === 'ACTIVE' ? 'success' : s === 'BLOCKED' ? 'danger' : 'warning') as 'success' | 'danger' | 'warning';
const statusLabel = (s: string) => (s === 'ACTIVE' ? t('admin.customers.active') : s === 'BLOCKED' ? t('admin.customers.blocked') : s);

export function CustomersPage() {
  // the top-bar search lands here as ?q= (a mobile number)
  const fromUrl = useSearch({ strict: false }).q ?? '';
  const [q, setQ] = useState(fromUrl);
  const [query, setQuery] = useState(fromUrl);
  const [seen, setSeen] = useState(fromUrl);
  if (fromUrl !== seen) {
    setSeen(fromUrl);
    setQ(fromUrl);
    setQuery(fromUrl);
  }
  const list = useStaffQuery<{ customers: CustomerRow[] }>(['staff-customers', query], `/v1/staff/customers?limit=100${query ? `&q=${encodeURIComponent(query)}` : ''}`);
  return (
    <AdminPage title={t('admin.customers')}>
      <form
        className="admin__search"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(q.trim());
        }}
      >
        <TextField aria-label={t('admin.customers')} value={q} onChange={setQ} placeholder={t('login.mobile')} />
      </form>
      {list.isPending ? <TableSkeleton /> : list.isError ? <LoadError /> : (
        <div className="admin__table-wrap">
          <table className="admin__table">
            <thead>
              <tr>
                <th>{t('admin.customer')}</th>
                <th>{t('admin.level')}</th>
                <th>{t('admin.status')}</th>
                <th>{t('deposit.paidAt')}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.customers.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link to="/customers/$id" params={{ id: c.id }}>{c.name ?? '—'}</Link>
                    <div className="sg-t-caption sg-ltr">{toPersianDigits(c.mobileMasked)}</div>
                  </td>
                  <td>{tDynamic(`level.${c.level}`)}</td>
                  <td><Badge tone={statusTone(c.status)}>{statusLabel(c.status)}</Badge></td>
                  <td>{when(c.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data.customers.length === 0 ? <p className="sg-t-body admin__muted">{t('common.empty')}</p> : null}
        </div>
      )}
    </AdminPage>
  );
}

interface CustomerDetail {
  profile: Profile;
  wallet: Wallet;
  deposits: DepositView[];
  withdrawals: WithdrawalView[];
  instruments: BankInstrumentView[];
}

export function CustomerDetailPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const detail = useStaffQuery<CustomerDetail>(['staff-customer', id], `/v1/staff/customers/${id}`);
  const action = useStaffAction(['staff-customer', id]);
  const [reason, setReason] = useState('');

  if (detail.isPending) return <AdminPage title={t('admin.customer')}><TableSkeleton /></AdminPage>;
  if (detail.isError) return <AdminPage title={t('admin.customer')}><LoadError /></AdminPage>;
  const { profile: p, wallet: w, deposits, withdrawals, instruments } = detail.data;
  const name = [p.firstName, p.lastName].filter(Boolean).join(' ') || '—';
  const nextStatus = p.status === 'BLOCKED' ? 'ACTIVE' : 'BLOCKED';

  return (
    <AdminPage
      title={name}
      actions={
        <ConfirmAction
          label={nextStatus === 'BLOCKED' ? t('admin.block') : t('admin.unblock')}
          title={nextStatus === 'BLOCKED' ? t('admin.block') : t('admin.unblock')}
          description={`${name} · ${toPersianDigits(p.mobileMasked)}`}
          variant={nextStatus === 'BLOCKED' ? 'danger-soft' : 'secondary'}
          busy={action.busy}
          extra={<>
            <TextField label={t('deposit.reason')} value={reason} onChange={setReason} />
            {action.error ? <Alert tone="danger" title={action.error} /> : null}
          </>}
          onConfirm={async () => reason.trim() !== '' && (await action.run(`/v1/staff/customers/${id}/status`, { status: nextStatus, reason: reason.trim() })) !== null}
        />
      }
    >
      <div className="admin__grid">
        <div className="admin__panel">
          <SummaryRow label={t('personal.mobile')} value={<span className="sg-ltr">{toPersianDigits(p.mobileMasked)}</span>} />
          <SummaryRow label={t('personal.nationalId')} value={<span className="sg-ltr">{p.nationalIdMasked ? toPersianDigits(p.nationalIdMasked) : '—'}</span>} />
          <SummaryRow label={t('admin.level')} value={tDynamic(`level.${p.level}`)} />
          <SummaryRow label={t('admin.status')} value={<Badge tone={statusTone(p.status)}>{statusLabel(p.status)}</Badge>} />
        </div>
        <div className="admin__panel">
          <SummaryRow label={t('wallet.available')} value={`${toman(w.irr.available)} ${t('common.toman')}`} strong />
          <SummaryRow label={t('wallet.pendingDeposit')} value={`${toman(w.irr.pendingDeposits)} ${t('common.toman')}`} />
          <SummaryRow label={t('wallet.reservedWithdrawal')} value={`${toman(w.irr.reservedWithdrawal)} ${t('common.toman')}`} />
          <SummaryRow label={t('wallet.gold')} value={`${formatGramsFromMg(BigInt(w.goldMg.available))} ${t('wallet.gram')}`} />
          <SummaryRow label={t('wallet.coin')} value={`${toPersianDigits(w.coins.available)} ${t('wallet.piece')}`} />
        </div>
      </div>
      <h2 className="sg-t-title">{t('bank.title')}</h2>
      <ul className="admin__list">
        {instruments.map((i) => (
          <li key={i.id}>
            <span className="sg-ltr">{toPersianDigits(i.masked)}</span> · {i.holderName ?? '—'} <Badge tone={i.status === 'VERIFIED' ? 'success' : 'warning'}>{i.status}</Badge>
          </li>
        ))}
      </ul>
      <h2 className="sg-t-title">{t('admin.deposits')}</h2>
      <ul className="admin__list">
        {deposits.map((d) => (
          <li key={d.id}>{when(d.createdAt)} · {toman(d.amountIrr)} {t('common.toman')} · <span className="sg-ltr">{d.trackingNumber}</span> · <Badge tone="neutral">{d.state}</Badge></li>
        ))}
      </ul>
      <h2 className="sg-t-title">{t('admin.withdrawals')}</h2>
      <ul className="admin__list">
        {withdrawals.map((x) => (
          <li key={x.id}>{when(x.createdAt)} · {toman(x.amountIrr)} {t('common.toman')} · <Badge tone="neutral">{x.state}</Badge></li>
        ))}
      </ul>
    </AdminPage>
  );
}
