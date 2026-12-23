import {
  bankInstrumentListResponseSchema,
  walletResponseSchema,
  withdrawalResponseSchema,
  withdrawOtpResponseSchema,
  type WithdrawalView,
} from '@sharghi/contracts';
import {
  bankNameFa,
  fillMessage,
  formatDateTimeLine,
  formatMaskedAccount,
  formatTehranJalali,
  formatTomanFromRial,
  t,
  toPersianDigits,
} from '@sharghi/i18n';
import { asRial, rialToTomanFloor, tomanToRial } from '@sharghi/money';
import {
  Alert,
  BankIcon,
  BottomSheet,
  Button,
  ChoiceTiles,
  ClockIcon,
  ConfirmDialog,
  DetailCard,
  DetailRow,
  FieldError,
  FieldHead,
  FieldHint,
  FormCard,
  HintLine,
  InfoIcon,
  InlineNotice,
  MoneyAmountBox,
  MoneyHero,
  NoteLine,
  OtpInput,
  PillButton,
  ProgressSteps,
  ScreenFooter,
  SectionHeader,
  Skeleton,
  TextLink,
  WithdrawIcon,
  type ProgressStep,
} from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useState, useEffect } from 'react';
import { api, errorText, useApiQuery, useMoneyMutation } from '../api.js';
import { useOnline } from '../online.js';
import { ReturnedWithdrawalView } from './activity.js';
import { withdrawDraft } from '../drafts.js';
import { haptic } from '../haptics.js';
import { BackHeader, ErrorState, Screen, showFirstProblem } from './common.js';

/* ───────── /withdraw (Withdraw.dc.html) ───────── */

export function WithdrawPage() {
  const online = useOnline();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const wallet = useApiQuery(['wallet'], '/v1/wallet', walletResponseSchema);
  const banks = useApiQuery(['bank-accounts'], '/v1/bank-accounts', bankInstrumentListResponseSchema);
  const [amount, setAmount] = useState(() => withdrawDraft.peek() ?? '');
  useEffect(() => withdrawDraft.clear(), []);
  const [ibanId, setIbanId] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [tried, setTried] = useState(false);

  const requestOtp = useMoneyMutation((vars: { amountToman: string; ibanId: string }, key) =>
    api('/v1/withdrawals/otp', { method: 'POST', body: vars, idempotencyKey: key }, withdrawOtpResponseSchema),
  );
  const confirm = useMoneyMutation((vars: { amountToman: string; ibanId: string; challengeId: string; code: string }, key) =>
    api('/v1/withdrawals', { method: 'POST', body: vars, idempotencyKey: key }, withdrawalResponseSchema),
  );

  const header = <BackHeader title={t('withdraw.title')} backTo="/wallet" />;
  if (wallet.isError || banks.isError) {
    return (
      <Screen header={header}>
        <ErrorState onRetry={() => void Promise.all([wallet.refetch(), banks.refetch()])} />
      </Screen>
    );
  }
  if (!wallet.data || !banks.data) {
    return (
      <Screen header={header} gap={20}>
        <Skeleton height={182} />
        <Skeleton height={148} />
      </Screen>
    );
  }

  const available = asRial(BigInt(wallet.data.wallet.irr.available));
  const ibans = banks.data.instruments.filter((i) => i.kind === 'IBAN' && i.status === 'VERIFIED');
  const selected = ibans.some((i) => i.id === ibanId) ? ibanId : (ibans[0]?.id ?? null);
  const over = amount !== '' && tomanToRial(BigInt(amount)) > available;
  const empty = amount === '' || BigInt(amount) === 0n;
  const amountError = over ? t('withdraw.overAvailable') : null;

  function send() {
    setTried(true);
    if (selected === null || empty || over) return showFirstProblem();
    requestOtp.mutate({ amountToman: amount, ibanId: selected }, { onSuccess: (res) => setChallenge(res.challengeId) });
  }

  function confirmCode(value: string) {
    if (selected === null || challenge === null) return;
    confirm.mutate(
      { amountToman: amount, ibanId: selected, challengeId: challenge, code: value },
      {
        onSuccess: (res) => {
          void queryClient.invalidateQueries({ queryKey: ['wallet'] });
          haptic('success');
          void navigate({ to: '/withdrawals/$id', params: { id: res.withdrawal.id }, replace: true });
        },
        onError: () => {
          haptic('error');
          setCode('');
        },
      },
    );
  }

  return (
    <Screen
      gap={20}
      header={header}
      footer={
        <ScreenFooter>
          <Button variant="primary" size="lg" fullWidth loading={requestOtp.isPending} isDisabled={requestOtp.isPending || !online} onPress={send}>
            {t('withdraw.submit')}
          </Button>
        </ScreenFooter>
      }
    >
      <FormCard gap={12} label={t('withdraw.amount')}>
        <FieldHead
          htmlFor="wd-amount"
          label={t('withdraw.amount')}
          action={<PillButton onPress={() => setAmount(rialToTomanFloor(available).toString())}>{t('withdraw.all')}</PillButton>}
        />
        <MoneyAmountBox
          id="wd-amount"
          size="lg"
          value={amount}
          onChange={setAmount}
          unit={t('common.toman')}
          invalid={amountError !== null || (tried && empty)}
          describedBy={amountError ? 'wd-available wd-amount-error' : 'wd-available'}
        />
        <FieldHint id="wd-available">{`${t('withdraw.availableLabel')} ${formatTomanFromRial(available)} ${t('common.toman')}`}</FieldHint>
        {amountError ? <FieldError id="wd-amount-error">{amountError}</FieldError> : null}
      </FormCard>

      <section aria-labelledby="wd-accounts" className="money__group">
        <SectionHeader
          titleId="wd-accounts"
          title={t('withdraw.toAccount')}
          action={
            <TextLink
              chevron
              onPress={() => {
                withdrawDraft.keep(amount);
                void navigate({ to: '/bank-accounts/add' });
              }}
            >
              {t('withdraw.addAccount')}
            </TextLink>
          }
        />
        <div className="money__tiles">
          {ibans.length > 0 ? (
            <ChoiceTiles
              name="wd-account"
              labelledBy="wd-accounts"
              value={selected}
              onChange={setIbanId}
              items={ibans.map((i) => ({
                id: i.id,
                icon: <BankIcon size={22} />,
                title: bankNameFa(i.bankCode) ?? t('bank.unknownBank'),
                subtitle: formatMaskedAccount(i.masked),
              }))}
            />
          ) : (
            <FieldHint>{t('withdraw.noAccount')}</FieldHint>
          )}
          <HintLine icon={<ClockIcon size={18} />}>{t('withdraw.payaNote')}</HintLine>
        </div>
      </section>

      {requestOtp.isError ? <InlineNotice tone="danger">{errorText(requestOtp.error, t('common.error'))}</InlineNotice> : null}
      <NoteLine icon={<InfoIcon size={18} />}>{t('withdraw.ownOnlyNote')}</NoteLine>

      <BottomSheet isOpen={challenge !== null} onOpenChange={(open) => !open && setChallenge(null)} title={t('withdraw.otpTitle')} closeLabel={t('common.cancel')} isDismissable={!confirm.isPending}>
        <div className="app__stack">
          <p className="sg-t-body app__muted">{t('otp.subtitle')}</p>
          <OtpInput value={code} onChange={setCode} onComplete={confirmCode} isDisabled={confirm.isPending} isInvalid={confirm.isError} autoFocus />
          {confirm.isError ? <Alert tone="danger" title={errorText(confirm.error, t('common.error'))} /> : null}
          <Button variant="primary" fullWidth loading={confirm.isPending} isDisabled={code.length !== 6 || confirm.isPending || !online} onPress={() => confirmCode(code)}>
            {t('otp.submit')}
          </Button>
        </div>
      </BottomSheet>
    </Screen>
  );
}

/* ───────── /withdrawals/$id (WithdrawStatus.dc.html) ───────── */

const CANCELLABLE = new Set(['REQUESTED', 'ON_HOLD', 'READY']);
const TERMINAL = new Set(['PAID', 'RETURNED', 'CANCELLED']);

/** "به بانک ملت، IR۰۶ ۰۱۲۰ •••• ۴۲۱۸". */
function destination(w: WithdrawalView) {
  const bank = fillMessage(t('withdraw.to'), { bank: bankNameFa(w.ibanBankCode) ?? t('bank.unknownBank') });
  return w.ibanMasked ? (
    <>
      {`${bank} `}
      <span dir="ltr">{formatMaskedAccount(w.ibanMasked)}</span>
    </>
  ) : (
    bank
  );
}

function withdrawalSteps(w: WithdrawalView): ProgressStep[] {
  const paid = w.state === 'PAID';
  return [
    {
      id: 'submitted',
      title: t('withdraw.stepSubmitted'),
      note: formatTehranJalali(new Date(w.createdAt), 'd MMMM، HH:mm'),
      state: 'done',
      stateText: t('progress.done'),
    },
    {
      id: 'send',
      title: t('withdraw.stepSend'),
      ...(paid ? {} : { note: t('withdraw.stepSendNote') }),
      state: paid ? 'done' : 'current',
      stateText: paid ? t('progress.done') : t('progress.current'),
    },
    {
      id: 'paid',
      title: t('withdraw.stepPaid'),
      note: paid && w.decidedAt ? formatTehranJalali(new Date(w.decidedAt), 'd MMMM، HH:mm') : t('withdraw.stepPaidNote'),
      state: paid ? 'done' : 'todo',
      stateText: paid ? t('progress.done') : t('progress.todo'),
    },
  ];
}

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

  const header = <BackHeader title={t('withdraw.status')} backTo="/" />;
  if (w.isError) {
    return (
      <Screen header={header}>
        <ErrorState onRetry={() => void w.refetch()} />
      </Screen>
    );
  }
  if (!w.data) {
    return (
      <Screen header={header} gap={20}>
        <Skeleton height={120} />
        <Skeleton height={204} />
      </Screen>
    );
  }
  const d = w.data.withdrawal;
  if (d.state === 'RETURNED') return <ReturnedWithdrawalView withdrawal={d} />;
  const home = () => void navigate({ to: '/', replace: true });
  const amount = formatTomanFromRial(d.amountIrr);
  const facts = (
    <DetailCard>
      {d.paidTrackingNumber ? (
        <DetailRow label={t('deposit.tracking')} ltr>
          {toPersianDigits(d.paidTrackingNumber)}
        </DetailRow>
      ) : null}
      <DetailRow label={t('withdraw.createdAt')}>{formatDateTimeLine(new Date(d.createdAt))}</DetailRow>
    </DetailCard>
  );

  if (d.state === 'CANCELLED') {
    return (
      <Screen
        gap={20}
        header={header}
        footer={
          <ScreenFooter gap={8}>
            <Button variant="primary" size="lg" fullWidth onPress={home}>
              {t('withdraw.backHome')}
            </Button>
          </ScreenFooter>
        }
      >
        <MoneyHero tone="cancelled" status={t('withdraw.cancelled')} value={amount} unit={t('common.toman')} message={t('withdraw.cancelledNote')} />
        {facts}
      </Screen>
    );
  }

  const paid = d.state === 'PAID';
  const cancellable = CANCELLABLE.has(d.state) && d.payoutBatchId === null;
  return (
    <Screen
      gap={20}
      header={header}
      footer={
        <ScreenFooter gap={8}>
          <Button variant="primary" size="lg" fullWidth onPress={home}>
            {t('withdraw.backHome')}
          </Button>
          {cancellable ? (
            <Button variant="danger-soft" fullWidth onPress={() => setConfirming(true)}>
              {t('withdraw.cancel')}
            </Button>
          ) : null}
        </ScreenFooter>
      }
    >
      <MoneyHero
        tone={paid ? 'done' : 'pending'}
        status={paid ? t('withdraw.paid') : t('withdraw.submitted')}
        value={amount}
        unit={t('common.toman')}
        message={destination(d)}
      />
      <ProgressSteps label={t('withdraw.status')} steps={withdrawalSteps(d)} />
      {facts}
      {paid ? null : <NoteLine icon={<InfoIcon size={18} />}>{t('withdraw.reservedNote')}</NoteLine>}
      <ConfirmDialog
        isOpen={confirming}
        onCancel={() => setConfirming(false)}
        icon={<WithdrawIcon size={28} />}
        title={t('withdraw.cancelConfirm')}
        description={fillMessage(t('withdraw.cancelText'), { amount })}
        cancelLabel={t('common.cancel')}
        confirmLabel={t('withdraw.cancelAction')}
        busy={cancel.isPending}
        error={cancel.isError ? <FieldError id="wd-cancel-error">{errorText(cancel.error, t('common.error'))}</FieldError> : null}
        onConfirm={() =>
          cancel.mutate(undefined, {
            onSuccess: () => {
              setConfirming(false);
              void queryClient.invalidateQueries({ queryKey: ['withdrawal', id] });
              void queryClient.invalidateQueries({ queryKey: ['wallet'] });
            },
          })
        }
      />
    </Screen>
  );
}
