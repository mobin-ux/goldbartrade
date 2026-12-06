import {
  bankInstrumentListResponseSchema,
  bankInstrumentViewSchema,
  newIdempotencyKey,
  notificationListResponseSchema,
  type BankInstrumentView,
} from '@sharghi/contracts';
import {
  bankNameFa,
  cardBankCode,
  fillMessage,
  formatMaskedAccount,
  formatTehranJalali,
  normaliseDigits,
  t,
  tDynamic,
  toPersianDigits,
} from '@sharghi/i18n';
import {
  BankCard,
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
  ListRow,
  PlusIcon,
  RowList,
  ScreenFooter,
  Skeleton,
  StatusBadge,
  StatusWord,
  TrashIcon,
} from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { api, ApiError, errorText, useApiQuery, useMoneyMutation, type Parser } from '../api.js';
import { BackHeader, Empty, ErrorState, Loading, Page, Screen, useFlash } from './common.js';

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
  const navigate = useNavigate();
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
    if ((card === '' && iban === '') || (card !== '' && !cardValid) || (iban !== '' && !ibanValid)) return;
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
    if (ok) void navigate({ to: '/bank-accounts' });
  }

  return (
    <Screen
      gap={20}
      header={<BackHeader title={t('bank.add')} backTo="/bank-accounts" />}
      footer={
        <ScreenFooter>
          <Button variant="primary" size="lg" fullWidth loading={busy} isDisabled={busy} onPress={() => void save()}>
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
