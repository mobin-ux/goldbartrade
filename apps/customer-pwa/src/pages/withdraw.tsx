import {
  bankInstrumentListResponseSchema,
  walletResponseSchema,
  withdrawalResponseSchema,
  withdrawOtpResponseSchema,
} from '@sharghi/contracts';
import { formatTehranJalali, formatTomanFromRial, t, toPersianDigits } from '@sharghi/i18n';
import {
  Alert,
  AmountInput,
  BottomSheet,
  Button,
  ChoiceCard,
  ChoiceCardGroup,
  Dialog,
  OtpInput,
  StatusBadge,
  SummaryRow,
} from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { api, errorText, useApiQuery, useMoneyMutation } from '../api.js';
import { ReturnedWithdrawalView } from './activity.js';
import { ErrorState, Loading, Page, stateBadge } from './common.js';

export function WithdrawPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const wallet = useApiQuery(['wallet'], '/v1/wallet', walletResponseSchema);
  const banks = useApiQuery(['bank-accounts'], '/v1/bank-accounts', bankInstrumentListResponseSchema);
  const [amount, setAmount] = useState('');
  const [ibanId, setIbanId] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');

  const requestOtp = useMoneyMutation((vars: { amountToman: string; ibanId: string }, key) =>
    api('/v1/withdrawals/otp', { method: 'POST', body: vars, idempotencyKey: key }, withdrawOtpResponseSchema),
  );
  const confirm = useMoneyMutation((vars: { amountToman: string; ibanId: string; challengeId: string; code: string }, key) =>
    api('/v1/withdrawals', { method: 'POST', body: vars, idempotencyKey: key }, withdrawalResponseSchema),
  );

  if (wallet.isPending || banks.isPending) return <Page title={t('withdraw.title')}><Loading /></Page>;
  if (wallet.isError || banks.isError) return <Page title={t('withdraw.title')}><ErrorState /></Page>;
  const available = BigInt(wallet.data.wallet.irr.available);
  const ibans = banks.data.instruments.filter((i) => i.kind === 'IBAN' && i.status === 'VERIFIED');
  const selected = ibanId ?? ibans[0]?.id ?? null;
  const ready = selected !== null && amount !== '' && BigInt(amount) * 10n <= available;

  function confirmCode(value: string) {
    if (!selected || !challenge) return;
    confirm.mutate(
      { amountToman: amount, ibanId: selected, challengeId: challenge, code: value },
      {
        onSuccess: (res) => {
          void queryClient.invalidateQueries({ queryKey: ['wallet'] });
          void navigate({ to: '/withdrawals/$id', params: { id: res.withdrawal.id } });
        },
        onError: () => setCode(''),
      },
    );
  }

  return (
    <Page title={t('withdraw.title')}>
      <AmountInput
        label={t('withdraw.amount')}
        unit={t('common.toman')}
        value={amount}
        onChange={setAmount}
        hint={`${t('withdraw.availableLabel')} ${formatTomanFromRial(available)} ${t('common.toman')}`}
      />
      <Button variant="ghost" size="sm" onPress={() => setAmount((available / 10n).toString())}>{t('withdraw.all')}</Button>
      <h3 className="sg-t-title">{t('withdraw.toAccount')}</h3>
      <ChoiceCardGroup aria-label={t('withdraw.toAccount')} value={selected ?? ''} onChange={setIbanId}>
        {ibans.map((i) => (
          <ChoiceCard key={i.id} value={i.id} title={<span className="sg-ltr">{toPersianDigits(i.masked)}</span>} description={i.holderName ?? undefined} />
        ))}
      </ChoiceCardGroup>
      {ibans.length === 0 ? (
        <Button variant="tonal" onPress={() => void navigate({ to: '/bank-accounts/add' })}>{t('withdraw.addAccount')}</Button>
      ) : null}
      {requestOtp.isError ? <Alert tone="danger" title={errorText(requestOtp.error, t('common.error'))} /> : <p className="sg-t-caption app__muted">{t('withdraw.payaNote')}</p>}
      <Button
        variant="primary"
        fullWidth
        loading={requestOtp.isPending}
        isDisabled={!ready || requestOtp.isPending}
        onPress={() =>
          selected &&
          requestOtp.mutate({ amountToman: amount, ibanId: selected }, { onSuccess: (res) => setChallenge(res.challengeId) })
        }
      >
        {t('withdraw.submit')}
      </Button>

      <BottomSheet isOpen={challenge !== null} onOpenChange={(open) => !open && setChallenge(null)} title={t('withdraw.otpTitle')} closeLabel={t('common.cancel')}>
        <div className="app__stack">
          <p className="sg-t-body app__muted">{t('otp.subtitle')}</p>
          <OtpInput value={code} onChange={setCode} onComplete={confirmCode} isDisabled={confirm.isPending} isInvalid={confirm.isError} autoFocus />
          {confirm.isError ? <Alert tone="danger" title={errorText(confirm.error, t('common.error'))} /> : null}
          <Button variant="primary" fullWidth loading={confirm.isPending} isDisabled={code.length !== 6 || confirm.isPending} onPress={() => confirmCode(code)}>
            {t('otp.submit')}
          </Button>
        </div>
      </BottomSheet>
    </Page>
  );
}

const CANCELLABLE = new Set(['REQUESTED', 'ON_HOLD', 'READY']);
const TERMINAL = new Set(['PAID', 'RETURNED', 'CANCELLED']);

export function WithdrawStatusPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { id } = useParams({ strict: false }) as { id: string };
  const [confirming, setConfirming] = useState(false);
  const w = useApiQuery(['withdrawal', id], `/v1/withdrawals/${id}`, withdrawalResponseSchema, {
    refetchInterval: (q) => (q.state.data && TERMINAL.has(q.state.data.withdrawal.state) ? false : 10_000),
  });
  const cancel = useMoneyMutation((_vars: undefined, key) =>
    api(`/v1/withdrawals/${id}/cancel`, { method: 'POST', body: {}, idempotencyKey: key }, withdrawalResponseSchema),
  );

  if (w.isPending) return <Page title={t('withdraw.status')}><Loading /></Page>;
  if (w.isError) return <Page title={t('withdraw.status')}><ErrorState onRetry={() => void w.refetch()} /></Page>;
  const d = w.data.withdrawal;
  if (d.state === 'RETURNED') return <ReturnedWithdrawalView withdrawal={d} />;
  const cancelled = d.state === 'CANCELLED';
  const badge = stateBadge('withdraw', d.state);

  return (
    <Page title={cancelled ? t('withdraw.cancelled') : t('withdraw.submitted')}>
      <p className="sg-t-display">
        {formatTomanFromRial(d.amountIrr)} <span className="sg-t-body">{t('common.toman')}</span>
      </p>
      <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
      <Alert tone={cancelled ? 'success' : 'info'} title={cancelled ? t('withdraw.cancelledNote') : t('withdraw.reservedNote')} />
      <SummaryRow label={t('withdraw.toAccount')} value={<span className="sg-ltr">{d.ibanMasked ? toPersianDigits(d.ibanMasked) : '—'}</span>} />
      {d.paidTrackingNumber ? <SummaryRow label={t('withdraw.trackingCode')} value={<span className="sg-ltr">{d.paidTrackingNumber}</span>} /> : null}
      <SummaryRow label={t('deposit.requestCode')} value={formatTehranJalali(new Date(d.createdAt))} />
      {CANCELLABLE.has(d.state) && d.payoutBatchId === null ? (
        <Button variant="danger-soft" fullWidth onPress={() => setConfirming(true)}>{t('withdraw.cancel')}</Button>
      ) : null}
      <Button variant="secondary" fullWidth onPress={() => void navigate({ to: '/' })}>{t('withdraw.backHome')}</Button>
      <Dialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title={t('withdraw.cancelConfirm')}
        description={`${formatTomanFromRial(d.amountIrr)} ${t('common.toman')}`}
        role="alertdialog"
        footer={
          <>
            <Button variant="secondary" onPress={() => setConfirming(false)}>{t('common.cancel')}</Button>
            <Button
              variant="danger"
              loading={cancel.isPending}
              isDisabled={cancel.isPending}
              onPress={() =>
                cancel.mutate(undefined, {
                  onSettled: () => {
                    setConfirming(false);
                    void queryClient.invalidateQueries({ queryKey: ['withdrawal', id] });
                    void queryClient.invalidateQueries({ queryKey: ['wallet'] });
                  },
                })
              }
            >
              {t('withdraw.cancelAction')}
            </Button>
          </>
        }
      />
    </Page>
  );
}
