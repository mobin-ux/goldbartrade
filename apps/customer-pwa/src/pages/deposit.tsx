import {
  bankInstrumentListResponseSchema,
  depositInfoSchema,
  depositResponseSchema,
  depositSubmitSchema,
  trackingNumberSchema,
  type DepositView,
} from '@sharghi/contracts';
import {
  bankNameFa,
  cardBankCode,
  fillMessage,
  formatDateTimeLine,
  formatDayLabel,
  formatMaskedAccount,
  formatTehranJalali,
  formatToman,
  formatTomanFromRial,
  normaliseDigits,
  parseTehranJalali,
  t,
  tDynamic,
  toPersianDigits,
} from '@sharghi/i18n';
import {
  ActionSheet,
  Button,
  CalendarIcon,
  CardIcon,
  ChoiceTiles,
  DetailCard,
  DetailRow,
  FieldAction,
  FieldBox,
  FieldError,
  FieldHead,
  FieldHint,
  FilterChips,
  FlashToast,
  FormCard,
  FormField,
  InfoIcon,
  InlineNotice,
  MoneyAmountBox,
  MoneyHero,
  NoteLine,
  PayeeCard,
  ProgressSteps,
  ReasonCard,
  ReceiptPicker,
  ScreenFooter,
  ShieldCheckIcon,
  Skeleton,
  StepHeading,
  TextLink,
  type ProgressStep,
} from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useState, useEffect } from 'react';
import { api, errorText, fileToBase64, useApiQuery, useMoneyMutation } from '../api.js';
import { useOnline } from '../online.js';
import { accountLine, DepositDetailView } from './activity.js';
import { depositDraft, type DepositReceipt } from '../drafts.js';
import { haptic } from '../haptics.js';
import { BackHeader, CloseHeader, ErrorState, Screen, showFirstProblem, useCopy, useFlash } from './common.js';

const TERMINAL = new Set<string>(['APPROVED', 'REJECTED']);
const RECEIPT_TYPES = ['image/jpeg', 'image/png'] as const;

/** "۱۴۰۵/۰۸/۲۴ ۱۹:۳۵" for a Tehran instant. */
function paidAtText(date: Date): string {
  return formatTehranJalali(date, 'yyyy/MM/dd HH:mm');
}

/** Card number in groups of four, Persian digits. */
function groupCard(card: string): string {
  return toPersianDigits(card.replace(/(\d{4})(?=\d)/g, '$1 '));
}

/** IBAN in groups of four, Persian digits ("IR۰۶ ۰۱۲۰ …"). */
function groupIban(iban: string): string {
  return toPersianDigits(iban.replace(/\s/g, '').replace(/(.{4})(?=.)/g, '$1 '));
}

/* ───────── /deposit (Deposit.dc.html) ───────── */

export function DepositPage() {
  const online = useOnline();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const flash = useFlash();
  const copy = useCopy(flash.show);
  const info = useApiQuery(['deposit-info'], '/v1/deposit/info', depositInfoSchema);
  const banks = useApiQuery(['bank-accounts'], '/v1/bank-accounts', bankInstrumentListResponseSchema);
  const [kept] = useState(depositDraft.peek);
  useEffect(() => depositDraft.clear(), []);
  const [typed, setAmount] = useState<string | null>(kept?.amount ?? null);
  const [cardId, setCardId] = useState<string | null>(null);
  const [tracking, setTracking] = useState(kept?.tracking ?? '');
  const [paidAt, setPaidAt] = useState(() => kept?.paidAt ?? paidAtText(new Date()));
  const [picking, setPicking] = useState(false);
  const [receipt, setReceipt] = useState<DepositReceipt | null>(kept?.receipt ?? null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  const submit = useMoneyMutation((body: unknown, key) =>
    api('/v1/deposits', { method: 'POST', idempotencyKey: key, body }, depositResponseSchema),
  );

  const header = <BackHeader title={t('deposit.title')} backTo="/wallet" />;
  if (info.isError || banks.isError) {
    return (
      <Screen header={header}>
        <ErrorState onRetry={() => void Promise.all([info.refetch(), banks.refetch()])} />
      </Screen>
    );
  }
  if (!info.data || !banks.data) {
    return (
      <Screen header={header}>
        <Skeleton height={206} />
        <Skeleton height={420} />
      </Screen>
    );
  }

  const account = info.data.accounts[0] ?? null;
  const minToman = BigInt(info.data.minToman);
  // Coming from a purchase that was short: start with what was missing, or the smallest deposit.
  const short = kept?.shortToman;
  const amount = typed ?? (short === undefined ? '' : (short > minToman ? short : minToman).toString());
  const cards = banks.data.instruments.filter((i) => i.kind === 'CARD' && i.status === 'VERIFIED');
  const selected = cards.some((c) => c.id === cardId) ? cardId : (cards[0]?.id ?? null);
  const trackingValue = normaliseDigits(tracking).trim();
  const paidAtDate = parseTehranJalali(paidAt);

  const amountError =
    amount === '' ? (tried ? fillMessage(t('deposit.minAmount'), { amount: formatToman(minToman) }) : null)
    : BigInt(amount) < minToman ? fillMessage(t('deposit.minAmount'), { amount: formatToman(minToman) })
    : null;
  const trackingError = tried && !trackingNumberSchema.safeParse(trackingValue).success ? t('deposit.trackingInvalid') : null;
  const paidAtError =
    paidAtDate === null ? (tried || paidAt.trim() !== '' ? t('deposit.paidAtInvalid') : null)
    : paidAtDate.getTime() > Date.now() + 60_000 ? t('deposit.paidAtFuture')
    : null;
  const cardError = tried && selected === null ? t('deposit.noCard') : null;

  async function pickReceipt(file: File | null) {
    if (!file) return;
    setReceiptError(null);
    const type = RECEIPT_TYPES.find((x) => x === file.type);
    if (!type) {
      setReceipt(null);
      setReceiptError(t('deposit.receiptType'));
      return;
    }
    const dataBase64 = await fileToBase64(file);
    const candidate = { contentType: type, dataBase64 };
    if (!depositSubmitSchema.shape.receipt.safeParse(candidate).success) {
      setReceipt(null);
      setReceiptError(t('deposit.receiptTooLarge'));
      return;
    }
    setReceipt({ name: file.name, sizeKb: Math.max(1, Math.ceil(file.size / 1024)), ...candidate });
  }

  function send() {
    setTried(true);
    if (!account || selected === null || paidAtDate === null || amount === '') return showFirstProblem();
    const body = {
      amountToman: amount,
      sourceCardId: selected,
      receivingAccountId: account.id,
      trackingNumber: trackingValue,
      paidAt: paidAtDate.toISOString(),
      ...(receipt ? { receipt: { contentType: receipt.contentType, dataBase64: receipt.dataBase64 } } : {}),
    };
    if (amountError || paidAtError || !depositSubmitSchema.safeParse(body).success) return showFirstProblem();
    submit.mutate(body, {
      onSuccess: (res) => {
        void queryClient.invalidateQueries({ queryKey: ['wallet'] });
        void queryClient.invalidateQueries({ queryKey: ['deposits'] });
        haptic('success');
        // In place of the form: "back" must not lead to an empty form that asks to be sent again.
        void navigate({ to: '/deposit/$id', params: { id: res.deposit.id }, replace: true });
      },
    });
  }

  const addCard = () => {
    depositDraft.keep({ amount, tracking, paidAt, receipt });
    void navigate({ to: '/bank-accounts/add' });
  };

  return (
    <Screen
      header={header}
      footer={
        <ScreenFooter>
          <Button variant="primary" size="lg" fullWidth loading={submit.isPending} isDisabled={submit.isPending || !online} onPress={send}>
            {t('deposit.submit')}
          </Button>
        </ScreenFooter>
      }
    >
      <StepHeading step={toPersianDigits(1)}>{t('deposit.step1')}</StepHeading>
      {account ? (
        <PayeeCard
          holderLabel={t('deposit.holder')}
          holder={account.holderName}
          rows={[
            {
              id: 'card',
              label: t('deposit.cardNumber'),
              value: groupCard(account.cardNumber),
              size: 'lg',
              copyLabel: t('deposit.copyCard'),
              onCopy: () => copy(account.cardNumber, t('deposit.cardCopied')),
            },
            {
              id: 'iban',
              label: t('deposit.iban'),
              value: groupIban(account.iban),
              size: 'md',
              copyLabel: t('deposit.copyIban'),
              onCopy: () => copy(account.iban, t('deposit.ibanCopied')),
            },
          ]}
        />
      ) : (
        <ErrorState onRetry={() => void info.refetch()} />
      )}
      <NoteLine icon={<InfoIcon size={18} />}>{t('deposit.ownCardNote')}</NoteLine>

      <StepHeading step={toPersianDigits(2)}>{t('deposit.step2')}</StepHeading>
      <FormCard gap={20}>
        <FormField>
          <FieldHead htmlFor="dep-amount" label={t('deposit.amount')} />
          <MoneyAmountBox
            id="dep-amount"
            value={amount}
            onChange={setAmount}
            unit={t('common.toman')}
            invalid={amountError !== null}
            describedBy={amountError ? 'dep-amount-hint dep-amount-error' : 'dep-amount-hint'}
          />
          <FieldHint id="dep-amount-hint">{t('deposit.amountHint')}</FieldHint>
          {amountError ? <FieldError id="dep-amount-error">{amountError}</FieldError> : null}
        </FormField>

        <FormField>
          <FieldHead
            id="dep-card-label"
            label={t('deposit.fromCard')}
            action={<TextLink onPress={addCard}>{t('deposit.addCard')}</TextLink>}
          />
          {cards.length > 0 ? (
            <ChoiceTiles
              name="dep-card"
              labelledBy="dep-card-label"
              value={selected}
              onChange={setCardId}
              items={cards.map((c) => ({
                id: c.id,
                icon: <CardIcon size={22} />,
                title: bankNameFa(c.bankCode ?? cardBankCode(c.masked)) ?? t('bank.unknownBank'),
                subtitle: formatMaskedAccount(c.masked),
              }))}
            />
          ) : (
            <FieldHint>{t('deposit.noCard')}</FieldHint>
          )}
          {cardError && cards.length > 0 ? <FieldError id="dep-card-error">{cardError}</FieldError> : null}
        </FormField>

        <FormField>
          <FieldHead htmlFor="dep-tracking" label={t('deposit.tracking')} />
          <FieldBox state={trackingError ? 'invalid' : 'default'}>
            <input
              id="dep-tracking"
              dir="ltr"
              autoComplete="off"
              value={tracking}
              onChange={(e) => setTracking(e.target.value)}
              aria-invalid={trackingError !== null}
              aria-describedby={trackingError ? 'dep-tracking-hint dep-tracking-error' : 'dep-tracking-hint'}
              className="sg-field-box__input"
            />
          </FieldBox>
          <FieldHint id="dep-tracking-hint">{t('deposit.trackingHint')}</FieldHint>
          {trackingError ? <FieldError id="dep-tracking-error">{trackingError}</FieldError> : null}
        </FormField>

        <FormField>
          <FieldHead htmlFor="dep-time" label={t('deposit.paidAt')} />
          <FieldBox state={paidAtError ? 'invalid' : 'default'}>
            <input
              id="dep-time"
              autoComplete="off"
              value={paidAt}
              onChange={(e) => setPaidAt(e.target.value)}
              aria-invalid={paidAtError !== null}
              {...(paidAtError ? { 'aria-describedby': 'dep-time-error' } : {})}
              className="sg-field-box__input"
            />
            <FieldAction label={t('deposit.pickDate')} icon={<CalendarIcon size={24} />} onPress={() => setPicking(true)} />
          </FieldBox>
          {paidAtError ? <FieldError id="dep-time-error">{paidAtError}</FieldError> : null}
        </FormField>

        <FormField>
          <FieldHead id="dep-receipt-label" label={t('deposit.receipt')} />
          <ReceiptPicker
            id="dep-receipt"
            labelledBy="dep-receipt-label"
            file={
              receipt
                ? { name: receipt.name, status: fillMessage(t('deposit.receiptReady'), { size: toPersianDigits(receipt.sizeKb) }) }
                : null
            }
            emptyTitle={t('deposit.receiptEmpty')}
            emptyHint={t('deposit.receiptTypes')}
            pickLabel={t('deposit.receiptPick')}
            replaceLabel={t('deposit.receiptReplace')}
            accept={RECEIPT_TYPES.join(',')}
            onPick={(file) => void pickReceipt(file)}
            invalid={receiptError !== null}
            {...(receiptError ? { describedBy: 'dep-receipt-error' } : {})}
          />
          {receiptError ? <FieldError id="dep-receipt-error">{receiptError}</FieldError> : null}
        </FormField>
      </FormCard>

      {submit.isError ? <InlineNotice tone="danger">{errorText(submit.error, t('common.error'))}</InlineNotice> : null}
      <NoteLine icon={<ShieldCheckIcon size={18} />}>{t('deposit.matchNote')}</NoteLine>
      {flash.message ? <FlashToast>{flash.message}</FlashToast> : null}

      <PaidAtSheet
        isOpen={picking}
        initial={paidAtDate ?? new Date()}
        onClose={() => setPicking(false)}
        onPick={(text) => {
          setPaidAt(text);
          setPicking(false);
        }}
      />
    </Screen>
  );
}

/** Day chips for the last week and a time box; writes back `yyyy/MM/dd HH:mm`. */
function PaidAtSheet({
  isOpen,
  initial,
  onClose,
  onPick,
}: {
  isOpen: boolean;
  initial: Date;
  onClose: () => void;
  onPick: (text: string) => void;
}) {
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, i) => new Date(now.getTime() - i * 86_400_000)).map((d) => ({
    id: formatTehranJalali(d, 'yyyy/MM/dd'),
    label: formatDayLabel(d, now),
  }));
  const initialDay = formatTehranJalali(initial, 'yyyy/MM/dd');
  const [day, setDay] = useState(days.some((d) => d.id === initialDay) ? initialDay : days[0]!.id);
  const [time, setTime] = useState(() => normaliseDigits(formatTehranJalali(initial, 'HH:mm')));
  const valid = /^\d{2}:\d{2}$/.test(time);
  return (
    <ActionSheet
      isOpen={isOpen}
      onClose={onClose}
      title={t('deposit.paidAt')}
      closeLabel={t('common.cancel')}
      footer={
        <Button variant="primary" size="lg" fullWidth isDisabled={!valid} onPress={() => onPick(`${day} ${toPersianDigits(time)}`)}>
          {t('deposit.pickApply')}
        </Button>
      }
    >
      <FormField>
        <FieldHead label={t('deposit.pickDay')} />
        <FilterChips label={t('deposit.pickDay')} options={days} value={day} onChange={setDay} />
      </FormField>
      <FormField>
        <FieldHead htmlFor="dep-pick-time" label={t('deposit.pickTime')} />
        <FieldBox>
          <input
            id="dep-pick-time"
            type="time"
            dir="ltr"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="sg-field-box__input"
          />
        </FieldBox>
      </FormField>
    </ActionSheet>
  );
}

/* ───────── /deposit/$id (DepositResult.dc.html, DepositRejected.dc.html) ───────── */

function depositSteps(d: DepositView): ProgressStep[] {
  return [
    {
      id: 'submitted',
      title: t('deposit.stepSubmitted'),
      note: formatTehranJalali(new Date(d.createdAt), 'd MMMM، HH:mm'),
      state: 'done',
      stateText: t('progress.done'),
    },
    {
      id: 'review',
      title: t('deposit.stepReview'),
      note: d.state === 'AWAITING_STATEMENT' ? t('deposit.awaitingStatement') : t('deposit.stepReviewNote'),
      state: 'current',
      stateText: t('progress.current'),
    },
    {
      id: 'credit',
      title: t('deposit.stepCredit'),
      note: t('deposit.stepCreditNote'),
      state: 'todo',
      stateText: t('progress.todo'),
    },
  ];
}

function sourceCardLine(d: DepositView) {
  return accountLine(d.sourceCardMasked ? bankNameFa(cardBankCode(d.sourceCardMasked)) : null, d.sourceCardMasked);
}

export function DepositResultPage() {
  const navigate = useNavigate();
  const { id } = useParams({ strict: false }) as { id: string };
  const deposit = useApiQuery(['deposit', id], `/v1/deposits/${id}`, depositResponseSchema, {
    refetchInterval: (q) => (q.state.data && TERMINAL.has(q.state.data.deposit.state) ? false : 5_000),
  });
  const header = <CloseHeader title={t('deposit.status')} to="/wallet" />;
  if (deposit.isError) {
    return (
      <Screen header={header}>
        <ErrorState onRetry={() => void deposit.refetch()} />
      </Screen>
    );
  }
  if (!deposit.data) {
    return (
      <Screen header={header}>
        <Skeleton height={120} />
        <Skeleton height={204} />
      </Screen>
    );
  }
  const d = deposit.data.deposit;
  if (d.state === 'APPROVED') return <DepositDetailView deposit={d} />;

  if (d.state === 'REJECTED') {
    return (
      <Screen
        gap={20}
        header={<BackHeader title={t('deposit.status')} backTo="/transactions" />}
        footer={
          <ScreenFooter>
            <Button variant="primary" size="lg" fullWidth onPress={() => void navigate({ to: '/deposit', replace: true })}>
              {t('deposit.retryOwnCard')}
            </Button>
          </ScreenFooter>
        }
      >
        <MoneyHero
          tone="failed"
          status={t('deposit.rejected')}
          value={formatTomanFromRial(d.amountIrr)}
          unit={t('common.toman')}
          message={t('deposit.notCredited')}
        />
        {d.rejectReason ? (
          <ReasonCard variant="money" label={t('deposit.reason')}>
            {tDynamic(`depositReject.${d.rejectReason}`)}
          </ReasonCard>
        ) : null}
        <DetailCard>
          <DetailRow label={t('deposit.fromCard')}>{sourceCardLine(d)}</DetailRow>
          <DetailRow label={t('deposit.tracking')} ltr>
            {toPersianDigits(d.trackingNumber)}
          </DetailRow>
          <DetailRow label={t('deposit.reviewedAt')}>{formatDateTimeLine(new Date(d.decidedAt ?? d.createdAt))}</DetailRow>
        </DetailCard>
        {d.rejectReason === 'CARD_OWNER_MISMATCH' ? <NoteLine icon={<InfoIcon size={18} />}>{t('deposit.refundNote')}</NoteLine> : null}
      </Screen>
    );
  }

  return (
    <Screen
      gap={20}
      header={header}
      footer={
        <ScreenFooter>
          <Button variant="primary" size="lg" fullWidth onPress={() => void navigate({ to: '/wallet', replace: true })}>
            {t('deposit.backToWallet')}
          </Button>
          <Button variant="ghost" fullWidth onPress={() => void navigate({ to: '/transactions', replace: true })}>
            {t('deposit.viewTransactions')}
          </Button>
        </ScreenFooter>
      }
    >
      <MoneyHero
        tone="pending"
        status={t('deposit.submitted')}
        value={formatTomanFromRial(d.amountIrr)}
        unit={t('common.toman')}
        message={t('deposit.afterApproval')}
      />
      <ProgressSteps label={t('deposit.status')} steps={depositSteps(d)} />
      <DetailCard>
        <DetailRow label={t('deposit.fromCard')}>{sourceCardLine(d)}</DetailRow>
        <DetailRow label={t('deposit.tracking')} ltr>
          {toPersianDigits(d.trackingNumber)}
        </DetailRow>
        <DetailRow label={t('deposit.paidAtRow')}>{formatDateTimeLine(new Date(d.paidAt))}</DetailRow>
      </DetailCard>
      <NoteLine icon={<InfoIcon size={18} />}>{t('deposit.notAvailableYet')}</NoteLine>
    </Screen>
  );
}

