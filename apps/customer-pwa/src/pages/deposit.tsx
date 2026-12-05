import {
  bankInstrumentListResponseSchema,
  depositInfoSchema,
  depositResponseSchema,
  DEPOSIT_STATES,
} from '@sharghi/contracts';
import { formatTehranJalali, formatTomanFromRial, normaliseDigits, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, AmountInput, Button, ChoiceCard, ChoiceCardGroup, StatusBadge, SummaryRow, TextField } from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { api, errorText, fileToBase64, useApiQuery, useMoneyMutation } from '../api.js';
import { DepositDetailView } from './activity.js';
import { ErrorState, Loading, Page, stateBadge } from './common.js';

const TERMINAL = new Set<string>(['APPROVED', 'REJECTED']);

export function DepositPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const info = useApiQuery(['deposit-info'], '/v1/deposit/info', depositInfoSchema);
  const banks = useApiQuery(['bank-accounts'], '/v1/bank-accounts', bankInstrumentListResponseSchema);
  const [amount, setAmount] = useState('');
  const [cardId, setCardId] = useState<string | null>(null);
  const [tracking, setTracking] = useState('');
  const [paidAt, setPaidAt] = useState('');
  const [receipt, setReceipt] = useState<File | null>(null);

  const submit = useMoneyMutation(async (vars: { accountId: string; sourceCardId: string }, key) => {
    const receiptBody = receipt
      ? { receipt: { contentType: receipt.type as 'image/jpeg' | 'image/png', dataBase64: await fileToBase64(receipt) } }
      : {};
    return api('/v1/deposits', {
      method: 'POST',
      idempotencyKey: key,
      body: {
        amountToman: amount,
        sourceCardId: vars.sourceCardId,
        receivingAccountId: vars.accountId,
        trackingNumber: normaliseDigits(tracking).trim(),
        paidAt: new Date(paidAt).toISOString(),
        ...receiptBody,
      },
    }, depositResponseSchema);
  });

  if (info.isPending || banks.isPending) return <Page title={t('deposit.title')}><Loading /></Page>;
  if (info.isError || banks.isError) return <Page title={t('deposit.title')}><ErrorState /></Page>;
  const account = info.data.accounts[0];
  const cards = banks.data.instruments.filter((i) => i.kind === 'CARD' && i.status === 'VERIFIED');
  const selected = cardId ?? cards[0]?.id ?? null;
  const ready = account && selected && amount !== '' && BigInt(amount) >= BigInt(info.data.minToman) && tracking.trim().length >= 4 && paidAt !== '';

  return (
    <Page title={t('deposit.title')}>
      {account ? (
        <div className="app__card app__stack">
          <h3 className="sg-t-title">{t('deposit.step1')}</h3>
          <SummaryRow label={t('deposit.holder')} value={account.holderName} />
          <SummaryRow label={t('deposit.cardNumber')} value={<span className="sg-ltr">{toPersianDigits(account.cardNumber.replace(/(\d{4})(?=\d)/g, '$1 '))}</span>} />
          <SummaryRow label={t('deposit.iban')} value={<span className="sg-ltr">{account.iban}</span>} />
        </div>
      ) : null}
      <h3 className="sg-t-title">{t('deposit.step2')}</h3>
      <AmountInput label={t('deposit.amount')} unit={t('common.toman')} value={amount} onChange={setAmount} hint={t('deposit.amountHint')} />
      <ChoiceCardGroup aria-label={t('deposit.fromCard')} value={selected ?? ''} onChange={setCardId}>
        {cards.map((c) => (
          <ChoiceCard key={c.id} value={c.id} title={<span className="sg-ltr">{toPersianDigits(c.masked)}</span>} description={c.holderName ?? undefined} />
        ))}
      </ChoiceCardGroup>
      {cards.length === 0 ? (
        <Button variant="tonal" onPress={() => void navigate({ to: '/bank-accounts/add' })}>{t('deposit.addCard')}</Button>
      ) : null}
      <TextField label={t('deposit.tracking')} description={t('deposit.trackingHint')} value={tracking} onChange={setTracking} inputDir="ltr" />
      <label className="app__select">
        <span className="sg-t-caption">{t('deposit.paidAt')}</span>
        <input type="datetime-local" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
      </label>
      <label className="app__select">
        <span className="sg-t-caption">{t('deposit.receipt')}</span>
        <input type="file" accept="image/jpeg,image/png" onChange={(e) => setReceipt(e.target.files?.[0] ?? null)} />
      </label>
      {submit.isError ? <Alert tone="danger" title={errorText(submit.error, t('common.error'))} /> : <p className="sg-t-caption app__muted">{t('deposit.matchNote')}</p>}
      <Button
        variant="primary"
        fullWidth
        loading={submit.isPending}
        isDisabled={!ready || submit.isPending}
        onPress={() =>
          account && selected &&
          submit.mutate(
            { accountId: account.id, sourceCardId: selected },
            {
              onSuccess: (res) => {
                void queryClient.invalidateQueries({ queryKey: ['wallet'] });
                void navigate({ to: '/deposit/$id', params: { id: res.deposit.id } });
              },
            },
          )
        }
      >
        {t('deposit.submit')}
      </Button>
    </Page>
  );
}

export function DepositResultPage() {
  const navigate = useNavigate();
  const { id } = useParams({ strict: false }) as { id: string };
  const deposit = useApiQuery(['deposit', id], `/v1/deposits/${id}`, depositResponseSchema, {
    refetchInterval: (q) => (q.state.data && TERMINAL.has(q.state.data.deposit.state) ? false : 5_000),
  });
  if (deposit.isPending) return <Page title={t('deposit.status')}><Loading /></Page>;
  if (deposit.isError) return <Page title={t('deposit.status')}><ErrorState onRetry={() => void deposit.refetch()} /></Page>;
  const d = deposit.data.deposit;
  if (d.state === 'APPROVED') return <DepositDetailView deposit={d} />;
  const rejected = d.state === 'REJECTED';
  const badge = stateBadge('deposit', d.state);
  const step = DEPOSIT_STATES.indexOf(d.state);

  return (
    <Page title={rejected ? t('deposit.rejected') : t('deposit.submitted')}>
      <p className="sg-t-display">
        {formatTomanFromRial(d.amountIrr)} <span className="sg-t-body">{t('common.toman')}</span>
      </p>
      <StatusBadge tone={badge.tone}>{d.state === 'AWAITING_STATEMENT' ? t('deposit.awaitingStatement') : badge.label}</StatusBadge>
      {rejected ? (
        <Alert tone="danger" title={t('deposit.notCredited')}>
          {t('deposit.reason')}: {d.rejectReason ? tDynamic(`depositReject.${d.rejectReason}`) : '—'}
        </Alert>
      ) : (
        <Alert tone="info" title={t('deposit.afterApproval')}>{t('deposit.notAvailableYet')}</Alert>
      )}
      <SummaryRow label={t('deposit.fromCard')} value={<span className="sg-ltr">{d.sourceCardMasked ? toPersianDigits(d.sourceCardMasked) : '—'}</span>} />
      <SummaryRow label={t('deposit.tracking')} value={<span className="sg-ltr">{d.trackingNumber}</span>} />
      <SummaryRow label={t('deposit.paidAt')} value={formatTehranJalali(new Date(d.paidAt))} />
      <SummaryRow label={t('deposit.requestCode')} value={<span className="sg-ltr">{d.id.slice(-8)}</span>} />
      <progress className="app__progress" max={4} value={rejected ? 4 : Math.min(step, 4)} aria-label={t('deposit.status')} />
      {rejected ? (
        <Button variant="primary" fullWidth onPress={() => void navigate({ to: '/deposit' })}>{t('deposit.retryOwnCard')}</Button>
      ) : null}
      <Button variant="secondary" fullWidth onPress={() => void navigate({ to: '/wallet' })}>{t('deposit.backToWallet')}</Button>
      <Button variant="ghost" fullWidth onPress={() => void navigate({ to: '/transactions' })}>{t('deposit.viewTransactions')}</Button>
    </Page>
  );
}
