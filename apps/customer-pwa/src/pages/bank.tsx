import { bankInstrumentListResponseSchema, newIdempotencyKey, notificationListResponseSchema } from '@sharghi/contracts';
import { formatTehranJalali, normaliseDigits, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, Button, Dialog, ListRow, RowList, SegmentedControl, StatusBadge, TextField } from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { api, errorText, useApiQuery } from '../api.js';
import { Empty, ErrorState, Loading, Page } from './common.js';

export function BankAccountsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const banks = useApiQuery(['bank-accounts'], '/v1/bank-accounts', bankInstrumentListResponseSchema);
  const [removing, setRemoving] = useState<{ id: string; masked: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (!removing) return;
    try {
      await api(`/v1/bank-accounts/${removing.id}`, { method: 'DELETE', idempotencyKey: newIdempotencyKey() });
      await queryClient.invalidateQueries({ queryKey: ['bank-accounts'] });
    } catch (err) {
      setError(errorText(err, t('common.error')));
    } finally {
      setRemoving(null);
    }
  }

  if (banks.isPending) return <Page title={t('bank.title')}><Loading /></Page>;
  if (banks.isError) return <Page title={t('bank.title')}><ErrorState onRetry={() => void banks.refetch()} /></Page>;
  const rows = banks.data.instruments;

  return (
    <Page title={t('bank.title')}>
      <p className="sg-t-body app__muted">{t('bank.ownOnly')}</p>
      {error ? <Alert tone="danger" title={error} /> : null}
      {rows.length === 0 ? <Empty /> : (
        <RowList>
          {rows.map((r) => (
            <ListRow
              key={r.id}
              title={r.kind === 'CARD' ? t('bank.card') : t('bank.iban')}
              subtitle={<span className="sg-ltr">{toPersianDigits(r.masked)}</span>}
              trailing={
                r.status === 'VERIFIED' ? (
                  <Button variant="ghost" size="sm" onPress={() => setRemoving({ id: r.id, masked: r.masked })}>{t('bank.remove')}</Button>
                ) : (
                  <StatusBadge tone={r.status === 'REJECTED' ? 'danger' : 'warning'}>
                    {r.status === 'REJECTED' ? t('bank.rejected') : t('bank.pending')}
                  </StatusBadge>
                )
              }
            />
          ))}
        </RowList>
      )}
      <p className="sg-t-caption app__muted">{t('bank.pendingNote')}</p>
      <Button variant="primary" fullWidth onPress={() => void navigate({ to: '/bank-accounts/add' })}>{t('bank.add')}</Button>
      <Dialog
        isOpen={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={t('bank.remove')}
        description={removing ? toPersianDigits(removing.masked) : ''}
        role="alertdialog"
        footer={
          <>
            <Button variant="secondary" onPress={() => setRemoving(null)}>{t('common.cancel')}</Button>
            <Button variant="danger" onPress={() => void remove()}>{t('bank.remove')}</Button>
          </>
        }
      />
    </Page>
  );
}

export function BankAddPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<'CARD' | 'IBAN'>('CARD');
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'danger' | 'success' | 'warning'; text: string } | null>(null);
  const normalised = normaliseDigits(number).replace(/[\s-]/g, '').toUpperCase();
  const valid = kind === 'CARD' ? /^\d{16}$/.test(normalised) : /^IR\d{24}$/.test(normalised);

  async function submit() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{ instrument: { status: string; holderName: string | null } }>('/v1/bank-accounts', {
        method: 'POST',
        body: { kind, number: normalised },
        idempotencyKey: newIdempotencyKey(),
      });
      await queryClient.invalidateQueries({ queryKey: ['bank-accounts'] });
      await queryClient.invalidateQueries({ queryKey: ['kyc'] });
      if (res.instrument.status === 'VERIFIED') {
        void navigate({ to: '/bank-accounts' });
      } else {
        setMessage({ tone: res.instrument.status === 'REJECTED' ? 'danger' : 'warning', text: res.instrument.status === 'REJECTED' ? t('bank.rejected') : t('bank.pendingNote') });
      }
    } catch (err) {
      setMessage({ tone: 'danger', text: errorText(err, t('common.error')) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title={t('bank.add')}>
      <SegmentedControl
        aria-label={t('bank.add')}
        options={[
          { id: 'CARD', label: t('bank.card') },
          { id: 'IBAN', label: t('bank.ibanNumber') },
        ]}
        value={kind}
        onChange={(id) => setKind(id === 'IBAN' ? 'IBAN' : 'CARD')}
      />
      <TextField
        label={kind === 'CARD' ? t('bank.card') : t('bank.ibanNumber')}
        value={number}
        onChange={setNumber}
        inputDir="ltr"
        inputMode={kind === 'CARD' ? 'numeric' : 'text'}
        {...(kind === 'IBAN' ? { placeholder: 'IR' } : {})}
      />
      {message ? <Alert tone={message.tone} title={message.text} /> : <p className="sg-t-caption app__muted">{t('bank.ownOnly')}</p>}
      <Button variant="primary" fullWidth loading={busy} isDisabled={!valid || busy} onPress={() => void submit()}>
        {t('bank.save')}
      </Button>
    </Page>
  );
}

export function NotificationsPage() {
  const queryClient = useQueryClient();
  const list = useApiQuery(['notifications'], '/v1/notifications', notificationListResponseSchema);

  async function readAll() {
    await api('/v1/notifications/read-all', { method: 'POST', body: {}, idempotencyKey: newIdempotencyKey() });
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
  }

  if (list.isPending) return <Page title={t('notifications.title')}><Loading /></Page>;
  if (list.isError) return <Page title={t('notifications.title')}><ErrorState onRetry={() => void list.refetch()} /></Page>;
  const rows = list.data.notifications;
  return (
    <Page title={t('notifications.title')}>
      {list.data.unread > 0 ? (
        <Button variant="ghost" size="sm" onPress={() => void readAll()}>{t('notifications.readAll')}</Button>
      ) : null}
      {rows.length === 0 ? <Empty /> : (
        <RowList>
          {rows.map((n) => (
            <ListRow
              key={n.id}
              title={tDynamic(`notification.${n.kind}`)}
              subtitle={formatTehranJalali(new Date(n.createdAt))}
              {...(n.readAt === null ? { trailing: <StatusBadge tone="info">•</StatusBadge> } : {})}
            />
          ))}
        </RowList>
      )}
    </Page>
  );
}
