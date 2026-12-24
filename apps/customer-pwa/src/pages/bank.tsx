import {
  bankInstrumentListResponseSchema,
  bankInstrumentViewSchema,
  newIdempotencyKey,
  notificationListResponseSchema,
  type BankInstrumentView,
  type NotificationView,
} from '@sharghi/contracts';
import {
  bankNameFa,
  cardBankCode,
  fillMessage,
  formatDayLabel,
  formatMaskedAccount,
  formatTehranJalali,
  normaliseDigits,
  t,
  tDynamic,
  toPersianDigits,
} from '@sharghi/i18n';
import {
  AppBar,
  BankCard,
  AlarmIcon,
  BellIcon,
  CheckCircleIcon,
  ClockIcon,
  ChatIcon,
  LockIcon,
  CloseIcon,
  ShieldCheckIcon,
  BankChip,
  BankIcon,
  Button,
  ConfirmDialog,
  DetailRow,
  FieldBox,
  FieldError,
  FieldHead,
  FieldHint,
  FieldSuccess,
  FlashToast,
  FormField,
  PlusIcon,
  ScreenFooter,
  Skeleton,
  StatusWord,
  TrashIcon,
  TapButton,
} from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useRef, useState, type ReactNode } from 'react';
import { api, ApiError, errorText, useApiQuery, useMoneyMutation, type Parser } from '../api.js';
import { useOnline } from '../online.js';
import { useGoBack } from '../nav.js';
import { BackHeader, Empty, ErrorState, heldAmount, Loading, Screen, useFlash, showFirstProblem } from './common.js';

/* ───────── /bank-accounts (BankAccounts.dc.html, BankRemove.dc.html) ───────── */

export interface BankGroup {
  key: string;
  name: string;
  cards: BankInstrumentView[];
  ibans: BankInstrumentView[];
  status: 'VERIFIED' | 'PENDING' | 'REJECTED';
}

function instrumentBank(i: BankInstrumentView): string | null {
  return i.bankCode ?? (i.kind === 'CARD' ? cardBankCode(i.masked) : null);
}

/** One card per bank, as on the board: its cards and IBANs together; unknown banks stay apart. */
export function groupByBank(instruments: readonly BankInstrumentView[]): BankGroup[] {
  const groups = new Map<string, BankGroup>();
  for (const i of instruments) {
    if (i.status === 'DELETED') continue;
    const code = instrumentBank(i);
    const key = code ?? `id:${i.id}`;
    let g = groups.get(key);
    if (!g) {
      g = { key, name: bankNameFa(code) ?? t('bank.unknownBank'), cards: [], ibans: [], status: 'VERIFIED' };
      groups.set(key, g);
    }
    (i.kind === 'CARD' ? g.cards : g.ibans).push(i);
    if (i.status === 'REJECTED') g.status = 'REJECTED';
    else if (i.status !== 'VERIFIED' && g.status !== 'REJECTED') g.status = 'PENDING';
  }
  return [...groups.values()];
}

export function BankAccountsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const flash = useFlash();
  const banks = useApiQuery(['bank-accounts'], '/v1/bank-accounts', bankInstrumentListResponseSchema);
  const [removing, setRemoving] = useState<BankGroup | null>(null);
  const [busy, setBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  /** One key per instrument, kept across retries until the server answers (brief §15.4). */
  const keys = useRef(new Map<string, string>());

  async function remove(group: BankGroup) {
    setBusy(true);
    setRemoveError(null);
    try {
      for (const inst of [...group.cards, ...group.ibans]) {
        const key = keys.current.get(inst.id) ?? newIdempotencyKey();
        keys.current.set(inst.id, key);
        try {
          await api(`/v1/bank-accounts/${inst.id}`, { method: 'DELETE', idempotencyKey: key });
          keys.current.delete(inst.id);
        } catch (err) {
          if (!(err instanceof ApiError)) throw err;
          keys.current.delete(inst.id);
          if (err.status !== 404) throw err;
        }
      }
      setRemoving(null);
      flash.show(t('bank.removed'));
    } catch (err) {
      setRemoveError(errorText(err, t('common.error')));
    } finally {
      setBusy(false);
      void queryClient.invalidateQueries({ queryKey: ['bank-accounts'] });
    }
  }

  const header = <BackHeader title={t('bank.title')} backTo="/profile" />;
  const footer = (
    <ScreenFooter>
      <Button variant="primary" size="lg" fullWidth iconStart={<PlusIcon size={18} />} onPress={() => void navigate({ to: '/bank-accounts/add' })}>
        {t('bank.add')}
      </Button>
    </ScreenFooter>
  );
  if (banks.isError) {
    return (
      <Screen header={header} footer={footer}>
        <ErrorState onRetry={() => void banks.refetch()} />
      </Screen>
    );
  }
  const groups = banks.data ? groupByBank(banks.data.instruments) : null;

  return (
    <Screen header={header} footer={footer}>
      <p className="money__intro">{t('bank.ownOnly')}</p>
      {groups === null ? (
        <Skeleton height={159} />
      ) : groups.length === 0 ? (
        <Empty />
      ) : (
        <div className="sg-bank-list">
          {groups.map((g) => (
            <BankCard
              key={g.key}
              icon={<BankIcon size={22} />}
              name={g.name}
              status={
                g.status === 'VERIFIED' ? null : (
                  <StatusWord tone={g.status === 'REJECTED' ? 'danger' : 'warning'}>
                    {g.status === 'REJECTED' ? t('bank.rejected') : t('bank.pending')}
                  </StatusWord>
                )
              }
              removeLabel={fillMessage(t('bank.removeLabel'), { bank: g.name })}
              onRemove={() => {
                setRemoveError(null);
                setRemoving(g);
              }}
            >
              {g.cards.map((c) => (
                <DetailRow key={c.id} label={t('bank.card')}>
                  <span dir="ltr">{formatMaskedAccount(c.masked)}</span>
                </DetailRow>
              ))}
              {g.ibans.map((i) => (
                <DetailRow key={i.id} label={t('bank.iban')}>
                  <span dir="ltr">{formatMaskedAccount(i.masked)}</span>
                </DetailRow>
              ))}
            </BankCard>
          ))}
        </div>
      )}
      <FieldHint>{t('bank.pendingNote')}</FieldHint>
      {flash.message ? <FlashToast>{flash.message}</FlashToast> : null}
      <ConfirmDialog
        isOpen={removing !== null}
        onCancel={() => setRemoving(null)}
        icon={<TrashIcon size={28} />}
        title={fillMessage(t('bank.removeTitle'), { bank: removing?.name ?? '' })}
        description={t('bank.removeText')}
        cancelLabel={t('common.cancel')}
        confirmLabel={t('bank.remove')}
        busy={busy}
        error={removeError ? <FieldError id="bank-remove-error">{removeError}</FieldError> : null}
        onConfirm={() => removing && void remove(removing)}
      />
    </Screen>
  );
}

/* ───────── /bank-accounts/add (BankAdd.dc.html) ───────── */

const instrumentResponse: Parser<{ instrument: BankInstrumentView }> = {
  parse: (value) => ({ instrument: bankInstrumentViewSchema.parse((value as { instrument?: unknown } | null)?.instrument) }),
};

/** Card digits only, at most 16. */
export function cleanCard(input: string): string {
  return normaliseDigits(input).replace(/\D/g, '').slice(0, 16);
}

/** "IR" and up to 24 digits; digits typed without the prefix get it. */
export function cleanIban(input: string): string {
  const s = normaliseDigits(input).toUpperCase().replace(/[^0-9A-Z]/g, '');
  const digits = (s.startsWith('IR') ? s.slice(2) : s).replace(/\D/g, '').slice(0, 24);
  return s === '' ? '' : `IR${digits}`;
}

function groupFours(raw: string): string {
  return toPersianDigits(raw.replace(/(.{4})(?=.)/g, '$1 '));
}

type Saved = { status: BankInstrumentView['status']; holderName: string | null } | null;

export function BankAddPage() {
  const online = useOnline();
  const back = useGoBack('/bank-accounts');
  const queryClient = useQueryClient();
  const [card, setCard] = useState('');
  const [iban, setIban] = useState('');
  const [tried, setTried] = useState(false);
  const [cardSaved, setCardSaved] = useState<Saved>(null);
  const [ibanSaved, setIbanSaved] = useState<Saved>(null);
  const addCard = useMoneyMutation((number: string, key) =>
    api('/v1/bank-accounts', { method: 'POST', body: { kind: 'CARD', number }, idempotencyKey: key }, instrumentResponse),
  );
  const addIban = useMoneyMutation((number: string, key) =>
    api('/v1/bank-accounts', { method: 'POST', body: { kind: 'IBAN', number }, idempotencyKey: key }, instrumentResponse),
  );

  const cardValid = /^\d{16}$/.test(card);
  const ibanValid = /^IR\d{24}$/.test(iban);
  const bankCode = card.length >= 6 ? cardBankCode(card) : null;
  const busy = addCard.isPending || addIban.isPending;

  const cardError =
    cardSaved?.status === 'REJECTED' ? t('bank.cardRejected')
    : addCard.isError ? errorText(addCard.error, t('common.error'))
    : tried && card !== '' && !cardValid ? t('bank.cardInvalid')
    : tried && card === '' && iban === '' ? t('bank.cardInvalid')
    : null;
  const ibanError =
    ibanSaved?.status === 'REJECTED' ? t('bank.ibanRejected')
    : addIban.isError ? errorText(addIban.error, t('common.error'))
    : tried && iban !== '' && !ibanValid ? t('bank.ibanInvalid')
    : null;

  async function save() {
    setTried(true);
    const wantCard = card !== '' && cardSaved === null;
    const wantIban = iban !== '' && ibanSaved === null;
    if ((card === '' && iban === '') || (card !== '' && !cardValid) || (iban !== '' && !ibanValid)) return showFirstProblem();
    let ok = true;
    if (wantCard) {
      try {
        const res = await addCard.mutateAsync(card);
        setCardSaved({ status: res.instrument.status, holderName: res.instrument.holderName });
        if (res.instrument.status === 'REJECTED') ok = false;
      } catch {
        ok = false;
      }
    }
    if (ok && wantIban) {
      try {
        const res = await addIban.mutateAsync(iban);
        setIbanSaved({ status: res.instrument.status, holderName: res.instrument.holderName });
        if (res.instrument.status === 'REJECTED') ok = false;
      } catch {
        ok = false;
      }
    }
    void queryClient.invalidateQueries({ queryKey: ['bank-accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['kyc'] });
    // Back to whatever needed the account: the deposit, the withdrawal, home or the list.
    if (ok) back();
    else showFirstProblem();
  }

  return (
    <Screen
      gap={20}
      header={<BackHeader title={t('bank.add')} backTo="/bank-accounts" />}
      footer={
        <ScreenFooter>
          <Button variant="primary" size="lg" fullWidth loading={busy} isDisabled={busy || !online} onPress={() => void save()}>
            {t('bank.save')}
          </Button>
        </ScreenFooter>
      }
    >
      <p className="money__intro">{t('bank.addIntro')}</p>
      <FormField>
        <FieldHead htmlFor="bank-card" label={t('bank.card')} />
        <FieldBox state={cardError ? 'invalid' : cardSaved?.status === 'VERIFIED' ? 'success' : 'default'}>
          <input
            id="bank-card"
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            value={groupFours(card)}
            onChange={(e) => {
              setCard(cleanCard(e.target.value));
              setCardSaved(null);
              addCard.reset();
            }}
            readOnly={cardSaved !== null && cardSaved.status !== 'REJECTED'}
            aria-invalid={cardError !== null}
            {...(cardError ? { 'aria-describedby': 'bank-card-error' } : {})}
            className="sg-field-box__input"
          />
          {bankCode && bankNameFa(bankCode) ? <BankChip icon={<BankIcon size={16} />} name={bankNameFa(bankCode)} /> : null}
        </FieldBox>
        {cardError ? <FieldError id="bank-card-error">{cardError}</FieldError> : null}
        {!cardError && cardSaved?.status === 'VERIFIED' && cardSaved.holderName ? (
          <FieldSuccess>{fillMessage(t('bank.holderIs'), { name: cardSaved.holderName })}</FieldSuccess>
        ) : null}
      </FormField>
      <FormField>
        <FieldHead htmlFor="bank-iban" label={t('bank.ibanNumber')} />
        <FieldBox state={ibanError ? 'invalid' : 'default'}>
          <input
            id="bank-iban"
            dir="ltr"
            autoComplete="off"
            autoCapitalize="characters"
            placeholder="IR"
            value={groupFours(iban)}
            onChange={(e) => {
              setIban(cleanIban(e.target.value));
              setIbanSaved(null);
              addIban.reset();
            }}
            readOnly={ibanSaved !== null && ibanSaved.status !== 'REJECTED'}
            aria-invalid={ibanError !== null}
            aria-describedby={ibanError ? 'bank-iban-hint bank-iban-error' : 'bank-iban-hint'}
            className="sg-field-box__input"
          />
        </FieldBox>
        <FieldHint id="bank-iban-hint">{t('bank.ibanHint')}</FieldHint>
        {ibanError ? <FieldError id="bank-iban-error">{ibanError}</FieldError> : null}
      </FormField>
    </Screen>
  );
}

/* ───────── /notifications ───────── */

type NoticeTone = 'success' | 'warning' | 'neutral' | 'danger';

/** Tile colour and glyph per notification kind (Notifications.dc.html). */
function noticeLook(kind: string): { tone: NoticeTone; icon: ReactNode } {
  if (kind === 'ORDER_COMPLETED' || kind === 'DEPOSIT_APPROVED' || kind === 'WITHDRAWAL_PAID') return { tone: 'success', icon: <CheckCircleIcon size={22} /> };
  if (kind === 'DEPOSIT_SUBMITTED') return { tone: 'warning', icon: <ClockIcon size={22} /> };
  if (kind === 'WITHDRAWAL_REQUESTED') return { tone: 'neutral', icon: <ClockIcon size={22} /> };
  if (kind === 'KYC_DECIDED') return { tone: 'neutral', icon: <ShieldCheckIcon size={22} /> };
  if (kind === 'PRICE_ALERT') return { tone: 'warning', icon: <AlarmIcon size={22} /> };
  if (kind === 'DELIVERY_READY' || kind === 'DELIVERY_DONE') return { tone: 'success', icon: <CheckCircleIcon size={22} /> };
  if (kind === 'DELIVERY_RESCHEDULED') return { tone: 'neutral', icon: <ClockIcon size={22} /> };
  if (kind === 'NEW_DEVICE_LOGIN') return { tone: 'warning', icon: <LockIcon size={22} /> };
  if (kind === 'SUPPORT_REPLY') return { tone: 'success', icon: <ChatIcon size={22} /> };
  if (kind === 'BROADCAST') return { tone: 'neutral', icon: <BellIcon size={22} /> };
  if (kind.endsWith('_REJECTED') || kind.endsWith('_EXPIRED') || kind.endsWith('_RETURNED') || kind.endsWith('_CANCELLED')) {
    return { tone: 'neutral', icon: <CloseIcon size={22} /> };
  }
  return { tone: 'neutral', icon: <BellIcon size={22} /> };
}

type NoticeTarget =
  | { kind: 'order' | 'deposit' | 'withdrawal' | 'delivery'; id: string }
  | { kind: 'verification' }
  | { kind: 'activity' }
  | { kind: 'security' }
  | { kind: 'ticket' | 'news'; id: string }
  | { kind: 'price'; instrument: 'gold' | 'coin' };

/** Where a notification leads: its order, deposit or withdrawal, or the verification levels. */
function noticeTarget(n: NotificationView): NoticeTarget | null {
  const id = (key: string) => (typeof n.data[key] === 'string' ? (n.data[key] as string) : null);
  const order = id('orderId');
  if (order) return { kind: 'order', id: order };
  const deposit = id('depositId');
  if (deposit) return { kind: 'deposit', id: deposit };
  const withdrawal = id('withdrawalId');
  if (withdrawal) return { kind: 'withdrawal', id: withdrawal };
  const delivery = id('deliveryId');
  if (delivery) return { kind: 'delivery', id: delivery };
  if (n.kind === 'KYC_DECIDED') return { kind: 'verification' };
  if (n.kind === 'WALLET_ADJUSTED') return { kind: 'activity' };
  if (n.kind === 'NEW_DEVICE_LOGIN') return { kind: 'security' };
  const ticket = id('ticketId');
  if (n.kind === 'SUPPORT_REPLY' && ticket) return { kind: 'ticket', id: ticket };
  const news = id('broadcastId');
  if (n.kind === 'BROADCAST' && news) return { kind: 'news', id: news };
  if (n.kind === 'PRICE_ALERT') return { kind: 'price', instrument: n.data.instrument === 'EMAMI_COIN' ? 'coin' : 'gold' };
  return null;
}

/** The notification's line; a new sign-in names the device ("Safari روی iPhone"). */
function noticeTitle(n: NotificationView): string {
  if (n.kind === 'NEW_DEVICE_LOGIN') {
    const browser = typeof n.data.browser === 'string' ? n.data.browser : 'OTHER';
    const system = typeof n.data.system === 'string' ? n.data.system : 'OTHER';
    return fillMessage(t('notification.NEW_DEVICE_LOGIN'), {
      device: fillMessage(t('security.deviceName'), { browser: tDynamic(`security.browser.${browser}`), system: tDynamic(`security.system.${system}`) }),
    });
  }
  if (n.kind === 'SUPPORT_REPLY') {
    const number = typeof n.data.number === 'number' || typeof n.data.number === 'string' ? String(n.data.number) : '';
    return fillMessage(t('notification.SUPPORT_REPLY'), { number: toPersianDigits(number) });
  }
  if (n.kind === 'BROADCAST' && typeof n.data.title === 'string') return n.data.title;
  if (n.kind === 'WALLET_ADJUSTED') {
    const { unit, amount, direction } = n.data;
    if ((unit === 'IRR' || unit === 'XAU750_MG' || unit === 'EMAMI_PC') && typeof amount === 'string' && /^\d+$/.test(amount) && (direction === 'CREDIT' || direction === 'DEBIT')) {
      const held = heldAmount(unit, amount);
      return fillMessage(t(`notification.WALLET_ADJUSTED.${direction}`), { amount: `${held.text} ${held.unit}` });
    }
  }
  return tDynamic(`notification.${n.kind}`);
}

/** A staff message also shows its text, as the AdminBroadcast preview does; the page has all of it. */
const noticeBody = (n: NotificationView): string | null => (n.kind === 'BROADCAST' && typeof n.data.body === 'string' ? n.data.body : null);

function NoticeItem({ n, onOpen }: { n: NotificationView; onOpen: (() => void) | null }) {
  const look = noticeLook(n.kind);
  const unread = n.readAt === null;
  const text = noticeBody(n);
  const body = (
    <>
      <span className={`notice-item__tile notice-item__tile--${look.tone}`}>{look.icon}</span>
      <span className="notice-item__text">
        <span className="notice-item__title" {...(unread ? { 'data-unread': '' } : {})}>
          {noticeTitle(n)}
        </span>
        {text ? <span className="notice-item__body">{text}</span> : null}
        <span className="notice-item__time">{formatTehranJalali(new Date(n.createdAt), 'HH:mm')}</span>
      </span>
      {unread ? <span role="img" aria-label={t('notifications.unread')} className="notice-item__dot" /> : null}
    </>
  );
  if (!onOpen) return <div className="notice-item">{body}</div>;
  return (
    <TapButton onPress={onOpen} className="notice-item notice-item--pressable sg-focusable">
      {body}
    </TapButton>
  );
}

/* ───────── /notifications (Notifications.dc.html) ───────── */

export function NotificationsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const list = useApiQuery(['notifications'], '/v1/notifications', notificationListResponseSchema);
  const [marking, setMarking] = useState(false);
  const open = (to: NoticeTarget) => {
    if (to.kind === 'order') void navigate({ to: '/orders/$id', params: { id: to.id } });
    else if (to.kind === 'deposit') void navigate({ to: '/deposit/$id', params: { id: to.id } });
    else if (to.kind === 'withdrawal') void navigate({ to: '/withdrawals/$id', params: { id: to.id } });
    else if (to.kind === 'delivery') void navigate({ to: '/delivery/$id', params: { id: to.id } });
    else if (to.kind === 'price') void navigate({ to: '/prices/$instrument', params: { instrument: to.instrument } });
    else if (to.kind === 'activity') void navigate({ to: '/transactions' });
    else if (to.kind === 'security') void navigate({ to: '/security' });
    else if (to.kind === 'news') void navigate({ to: '/news/$id', params: { id: to.id } });
    else if (to.kind === 'ticket') void navigate({ to: '/support/tickets/$id', params: { id: to.id } });
    else void navigate({ to: '/verification' });
  };

  async function readAll() {
    setMarking(true);
    try {
      await api('/v1/notifications/read-all', { method: 'POST', body: {}, idempotencyKey: newIdempotencyKey() });
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    } finally {
      setMarking(false);
    }
  }

  const header = (
    <AppBar
      title={t('notifications.title')}
      backLabel={t('common.back')}
      onBack={() => void navigate({ to: '/' })}
      end={
        list.data && list.data.unread > 0 ? (
          <TapButton isDisabled={marking} onPress={() => void readAll()} className="app__bar-link sg-focusable">
            {t('notifications.readAll')}
          </TapButton>
        ) : null
      }
    />
  );

  if (list.isPending) return <Screen header={header}><Loading /></Screen>;
  if (list.isError) return <Screen header={header}><ErrorState onRetry={() => void list.refetch()} /></Screen>;
  const rows = list.data.notifications;
  const days: Array<{ label: string; items: NotificationView[] }> = [];
  for (const n of rows) {
    const label = formatDayLabel(new Date(n.createdAt));
    const last = days[days.length - 1];
    if (last?.label === label) last.items.push(n);
    else days.push({ label, items: [n] });
  }
  return (
    <Screen header={header} gap={24}>
      {rows.length === 0 ? <Empty /> : null}
      {days.map((d) => (
        <section key={d.label} aria-label={d.label} className="notice-day">
          <h2 className="notice-day__title">{d.label}</h2>
          <div className="notice-list">
            {d.items.map((n) => {
              const target = noticeTarget(n);
              return (
                <NoticeItem
                  key={n.id}
                  n={n}
                  onOpen={target ? () => open(target) : null}
                />
              );
            })}
          </div>
        </section>
      ))}
    </Screen>
  );
}
