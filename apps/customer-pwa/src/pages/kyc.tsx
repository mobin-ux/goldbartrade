import {
  bankInstrumentListResponseSchema,
  kycStatusSchema,
  newIdempotencyKey,
  profileResponseSchema,
  type KycStatus,
} from '@sharghi/contracts';
import { fillMessage, formatToman, normaliseDigits, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import {
  Button,
  CameraIcon,
  CheckCircleIcon,
  ChevronIcon,
  ConfirmDialog,
  FieldBox,
  FieldError,
  FieldHead,
  FieldHint,
  FieldSuccess,
  FormCard,
  FormField,
  InfoIcon,
  InlineNotice,
  LockIcon,
  LogoutIcon,
  NoteLine,
  ReceiptPicker,
  ScreenFooter,
  ShieldCheckIcon,
  UserIcon,
  TapButton,
} from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { api, errorText, fileToBase64, useApiQuery, session } from '../api.js';
import { clearDrafts } from '../drafts.js';
import { BackHeader, ErrorState, Loading, Page, Screen } from './common.js';

const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'] as const;
const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const YEARS = Array.from({ length: 88 }, (_, i) => 1387 - i);
const pad = (n: number) => String(n).padStart(2, '0');

/** The national-code check digit (a property of every Iranian national code); only drives the "valid" hint. */
export function nationalIdChecks(id: string): boolean {
  if (!/^\d{10}$/.test(id) || /^(\d)\1{9}$/.test(id)) return false;
  const sum = [...id.slice(0, 9)].reduce((s, d, i) => s + Number(d) * (10 - i), 0) % 11;
  const check = Number(id[9]);
  return sum < 2 ? check === sum : check === 11 - sum;
}

/** A labelled native select in the 56px field frame, with the board's chevron (Kyc.dc.html). */
function BirthSelect({
  id,
  label,
  grow,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  grow: 'day' | 'month' | 'year';
  value: number;
  onChange: (v: number) => void;
  options: ReadonlyArray<{ value: number; label: string }>;
}) {
  return (
    <div className={`kyc__select kyc__select--${grow}`}>
      <label htmlFor={id} className="kyc__select-label">
        {label}
      </label>
      <div className="kyc__select-box">
        <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronIcon direction="down" size={18} className="kyc__select-chevron" />
      </div>
    </div>
  );
}

/* ───────── /kyc (Kyc.dc.html) ───────── */

export function KycPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [nationalId, setNationalId] = useState('');
  const [day, setDay] = useState(1);
  const [month, setMonth] = useState(1);
  const [year, setYear] = useState(1370);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'danger' | 'info'; text: string } | null>(null);
  const id = normaliseDigits(nationalId).replace(/\D/g, '');
  const idChecks = nationalIdChecks(id);

  async function submit() {
    if (busy || id.length !== 10) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{ level: string }>('/v1/kyc/l1', {
        method: 'POST',
        body: { nationalId: id, birthDate: `${year}/${pad(month)}/${pad(day)}` },
        idempotencyKey: newIdempotencyKey(),
      });
      await queryClient.invalidateQueries({ queryKey: ['kyc'] });
      if (res.level === 'L0') {
        setMessage({ tone: 'info', text: t('kyc.underReview') });
      } else {
        void navigate({ to: '/bank-accounts/add', replace: true });
      }
    } catch (err) {
      setMessage({ tone: 'danger', text: errorText(err, t('common.error')) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      gap={20}
      header={<BackHeader title={t('kyc.title')} backTo="/" />}
      footer={
        <ScreenFooter>
          <Button variant="primary" size="lg" fullWidth loading={busy} isDisabled={busy || id.length !== 10} onPress={() => void submit()}>
            {t('kyc.submit')}
          </Button>
        </ScreenFooter>
      }
    >
      <div className="auth__heading">
        <h1 className="auth__title">{t('kyc.heading')}</h1>
        <p className="auth__text">{t('kyc.subtitle')}</p>
      </div>
      <FormCard gap={20}>
        <FormField>
          <FieldHead htmlFor="kyc-nid" label={t('kyc.nationalId')} />
          <FieldBox state={idChecks ? 'success' : 'default'}>
            <input
              id="kyc-nid"
              dir="ltr"
              inputMode="numeric"
              autoComplete="off"
              enterKeyHint="done"
              maxLength={10}
              value={nationalId}
              onChange={(e) => setNationalId(e.target.value)}
              {...(idChecks ? { 'aria-describedby': 'kyc-nid-ok' } : {})}
              className="sg-field-box__input"
            />
          </FieldBox>
          {idChecks ? <FieldSuccess id="kyc-nid-ok">{t('kyc.idValid')}</FieldSuccess> : null}
        </FormField>
        <fieldset className="kyc__birth">
          <legend className="kyc__legend">{t('kyc.birthDate')}</legend>
          <div className="kyc__selects">
            <BirthSelect id="kyc-day" grow="day" label={t('kyc.day')} value={day} onChange={setDay} options={DAYS.map((d) => ({ value: d, label: toPersianDigits(d) }))} />
            <BirthSelect id="kyc-month" grow="month" label={t('kyc.month')} value={month} onChange={setMonth} options={MONTHS.map((m, i) => ({ value: i + 1, label: m }))} />
            <BirthSelect id="kyc-year" grow="year" label={t('kyc.year')} value={year} onChange={setYear} options={YEARS.map((y) => ({ value: y, label: toPersianDigits(y) }))} />
          </div>
          <FieldHint>{t('kyc.birthHint')}</FieldHint>
        </fieldset>
      </FormCard>
      {message?.tone === 'danger' ? <InlineNotice tone="danger">{message.text}</InlineNotice> : null}
      {message?.tone === 'info' ? (
        <NoteLine icon={<CheckCircleIcon size={18} />}>{message.text}</NoteLine>
      ) : (
        <NoteLine icon={<InfoIcon size={18} />}>{t('kyc.matchHint')}</NoteLine>
      )}
    </Screen>
  );
}

/* ───────── /verification (Verification.dc.html) ───────── */

const LEVELS = ['L1', 'L2', 'L3'] as const;
const RANK: Record<string, number> = { L0: 0, L1: 1, L2: 2, L3: 3 };

/** 500000000 → «۵۰۰ میلیون تومان», 5000000000 → «۵ میلیارد تومان» (Verification.dc.html). */
export function limitText(v: string | null): string {
  if (v === null) return t('verification.disabled');
  const toman = BigInt(v);
  const unit = t('common.toman');
  if (toman >= 1_000_000_000n && toman % 1_000_000_000n === 0n) return `${toPersianDigits(toman / 1_000_000_000n)} میلیارد ${unit}`;
  if (toman >= 1_000_000n && toman % 1_000_000n === 0n) return `${toPersianDigits(toman / 1_000_000n)} میلیون ${unit}`;
  return `${formatToman(toman)} ${unit}`;
}

function LevelCard({ lv, kyc }: { lv: (typeof LEVELS)[number]; kyc: KycStatus }) {
  const rank = RANK[lv] ?? 0;
  const current = RANK[kyc.level] ?? 0;
  const state = rank < current ? 'done' : rank === current ? 'current' : 'todo';
  const tier = kyc.tiers[lv];
  return (
    <section className="level-card" data-state={state} aria-label={tDynamic(`verification.name.${lv}`)}>
      <div className="level-card__head">
        <span className={`level-card__tile level-card__tile--${state}`}>
          {state === 'done' ? <CheckCircleIcon size={22} /> : state === 'current' ? <ShieldCheckIcon size={22} /> : <LockIcon size={22} />}
        </span>
        <span className="level-card__text">
          <span className="level-card__title-row">
            <span className="level-card__title">{tDynamic(`verification.name.${lv}`)}</span>
            {state === 'current' ? (
              <span className="level-card__current">
                <span className="level-card__dot" aria-hidden="true" />
                {t('verification.current')}
              </span>
            ) : null}
          </span>
          <span className="level-card__desc">{tDynamic(`verification.desc.${lv}`)}</span>
        </span>
      </div>
      <div className="level-card__limits">
        <div className="sg-detail-row">
          <span className="sg-detail-row__label">{t('verification.dailyBuy')}</span>
          <span className="sg-detail-row__value">{limitText(tier?.dailyBuyToman ?? null)}</span>
        </div>
        <div className="sg-detail-row">
          <span className="sg-detail-row__label">{t('verification.dailyWithdraw')}</span>
          <span className="sg-detail-row__value">{limitText(tier?.dailyWithdrawalToman ?? null)}</span>
        </div>
      </div>
    </section>
  );
}

const kb = (f: File) => toPersianDigits(Math.max(1, Math.round(f.size / 1024)));

export function VerificationPage() {
  const queryClient = useQueryClient();
  const kyc = useApiQuery(['kyc'], '/v1/kyc', kycStatusSchema);
  const [files, setFiles] = useState<{ id?: File; selfie?: File }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (kyc.isPending) return <Page title={t('verification.title')} backTo="/account"><Loading /></Page>;
  if (kyc.isError) return <Page title={t('verification.title')} backTo="/account"><ErrorState onRetry={() => void kyc.refetch()} /></Page>;
  const { level, requests } = kyc.data;
  const l3Open = requests.some((r) => r.level === 'L3' && (r.state === 'SUBMITTED' || r.state === 'UNDER_REVIEW'));
  const canUpgrade = level === 'L2' && !l3Open;

  async function upload() {
    setBusy(true);
    setError(null);
    try {
      for (const [kind, file] of [['NATIONAL_ID_CARD', files.id], ['SELFIE_VIDEO', files.selfie]] as const) {
        if (!file) continue;
        await api('/v1/kyc/l3/documents', {
          method: 'POST',
          body: { kind, contentType: file.type, dataBase64: await fileToBase64(file) },
          idempotencyKey: newIdempotencyKey(),
        });
      }
      await queryClient.invalidateQueries({ queryKey: ['kyc'] });
    } catch (err) {
      setError(errorText(err, t('common.error')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      header={<BackHeader title={t('verification.title')} backTo="/account" />}
      footer={
        canUpgrade ? (
          <ScreenFooter>
            <Button
              variant="primary"
              size="lg"
              fullWidth
              iconStart={<CameraIcon size={20} />}
              loading={busy}
              isDisabled={busy || !files.id || !files.selfie}
              onPress={() => void upload()}
            >
              {t('verification.upgradeL3')}
            </Button>
          </ScreenFooter>
        ) : undefined
      }
    >
      <p className="money__intro">{t('verification.subtitle')}</p>
      {LEVELS.map((lv) => (
        <LevelCard key={lv} lv={lv} kyc={kyc.data} />
      ))}
      {canUpgrade ? (
        <FormCard gap={20} label={t('verification.l3Docs')}>
          <FormField>
            <FieldHead id="l3-id-label" label={t('verification.idCard')} />
            <ReceiptPicker
              id="l3-id"
              labelledBy="l3-id-label"
              file={files.id ? { name: files.id.name, status: fillMessage(t('verification.fileReady'), { size: kb(files.id) }) } : null}
              emptyTitle={t('verification.idCard')}
              emptyHint={t('verification.idCardHint')}
              pickLabel={t('deposit.receiptPick')}
              replaceLabel={t('deposit.receiptReplace')}
              accept="image/jpeg,image/png"
              onPick={(f) => setFiles((x) => ({ ...x, ...(f ? { id: f } : {}) }))}
            />
          </FormField>
          <FormField>
            <FieldHead id="l3-selfie-label" label={t('verification.selfie')} />
            <ReceiptPicker
              id="l3-selfie"
              labelledBy="l3-selfie-label"
              file={files.selfie ? { name: files.selfie.name, status: fillMessage(t('verification.fileReady'), { size: kb(files.selfie) }) } : null}
              emptyTitle={t('verification.selfie')}
              emptyHint={t('verification.videoTypes')}
              pickLabel={t('deposit.receiptPick')}
              replaceLabel={t('deposit.receiptReplace')}
              accept="video/mp4,video/webm"
              onPick={(f) => setFiles((x) => ({ ...x, ...(f ? { selfie: f } : {}) }))}
            />
          </FormField>
          {error ? <FieldError id="l3-error">{error}</FieldError> : null}
        </FormCard>
      ) : null}
      {l3Open ? <NoteLine icon={<InfoIcon size={18} />}>{t('kyc.underReview')}</NoteLine> : null}
    </Screen>
  );
}

/* ───────── /account (Profile.dc.html) ───────── */

function MenuRow({ title, value, onPress }: { title: ReactNode; value?: ReactNode; onPress: () => void }) {
  return (
    <TapButton onPress={onPress} className="menu-row sg-focusable">
      <span className="menu-row__body">
        <span className="menu-row__title">{title}</span>
        <span className="menu-row__end">
          {value !== undefined ? <span className="menu-row__value">{value}</span> : null}
          <ChevronIcon direction="end" size={18} className="menu-row__chevron" />
        </span>
      </span>
    </TapButton>
  );
}

/** «علی محمدی» → «ع‌م» (the 56px avatar on Profile.dc.html). */
function initials(first: string | null, last: string | null): string {
  return [first, last]
    .map((s) => s?.trim().charAt(0) ?? '')
    .filter(Boolean)
    .join('‌');
}

export function ProfilePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useApiQuery(['profile'], '/v1/profile', profileResponseSchema);
  const banks = useApiQuery(['bank-accounts'], '/v1/bank-accounts', bankInstrumentListResponseSchema);
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);

  async function logout() {
    setLeaving(true);
    try {
      await api('/v1/auth/logout', { method: 'POST', body: {}, idempotencyKey: newIdempotencyKey() });
    } catch {
      // The session cookie is cleared server-side when reachable; the app forgets it either way.
    } finally {
      queryClient.clear();
      clearDrafts();
      session.end();
      setLeaving(false);
      setConfirming(false);
      void navigate({ to: '/login', replace: true });
    }
  }

  if (me.isPending) return <Page header="large" title={t('nav.account')}><Loading /></Page>;
  if (me.isError) return <Page header="large" title={t('nav.account')}><ErrorState onRetry={() => void me.refetch()} /></Page>;
  const p = me.data.profile;
  const name = [p.firstName, p.lastName].filter(Boolean).join(' ');
  const letters = initials(p.firstName, p.lastName);
  const bankCount = banks.data?.instruments.filter((i) => i.status !== 'DELETED').length;

  return (
    <Page header="large" title={t('nav.account')}>
      <div className="account__head">
        <span className="account__avatar" aria-hidden="true">
          {letters || <UserIcon size={26} />}
        </span>
        <span className="account__who">
          <span className="account__name">{name || <span dir="ltr">{toPersianDigits(p.mobileMasked)}</span>}</span>
          <span className="account__meta">
            <span dir="ltr" className="account__mobile">{toPersianDigits(p.mobileMasked)}</span>
            {p.level === 'L0' ? (
              <span className="sg-status-word sg-status-word--warning">
                <span className="sg-status-word__dot" aria-hidden="true" />
                {t('profile.unverified')}
              </span>
            ) : (
              <span className="sg-status-word sg-status-word--success">
                <span className="sg-status-word__dot" aria-hidden="true" />
                {t('profile.verified')}
              </span>
            )}
          </span>
        </span>
      </div>
      <div className="menu-list">
        <MenuRow title={t('profile.personal')} onPress={() => void navigate({ to: '/profile/personal' })} />
        <MenuRow
          title={t('profile.banks')}
          {...(bankCount ? { value: fillMessage(t('profile.bankCount'), { count: toPersianDigits(bankCount) }) } : {})}
          onPress={() => void navigate({ to: '/bank-accounts' })}
        />
        <MenuRow
          title={t('profile.level')}
          value={tDynamic(`level.${p.level}`)}
          onPress={() => void navigate({ to: p.level === 'L0' ? '/kyc' : '/verification' })}
        />
      </div>
      <div className="menu-list">
        <MenuRow title={t('profile.security')} onPress={() => void navigate({ to: '/security' })} />
        <MenuRow title={t('notifications.title')} onPress={() => void navigate({ to: '/notifications' })} />
        <MenuRow title={t('profile.priceAlerts')} onPress={() => void navigate({ to: '/price-alerts' })} />
        <MenuRow title={t('profile.settings')} onPress={() => void navigate({ to: '/settings' })} />
        <MenuRow title={t('profile.support')} onPress={() => void navigate({ to: '/support' })} />
      </div>
      <Button variant="ghost" fullWidth className="account__logout" iconStart={<LogoutIcon size={20} />} onPress={() => setConfirming(true)}>
        {t('profile.logout')}
      </Button>
      <ConfirmDialog
        isOpen={confirming}
        tone="neutral"
        onCancel={() => setConfirming(false)}
        icon={<LogoutIcon size={26} />}
        title={t('profile.logoutTitle')}
        description={t('profile.logoutText')}
        cancelLabel={t('profile.cancel')}
        confirmLabel={t('profile.logoutConfirm')}
        busy={leaving}
        onConfirm={() => void logout()}
      />
    </Page>
  );
}

/* ───────── /profile/personal (PersonalInfo.dc.html) ───────── */

function ReadOnlyField({ id, label, value, ltr = false }: { id: string; label: string; value: string; ltr?: boolean }) {
  return (
    <FormField>
      <FieldHead htmlFor={id} label={label} />
      <FieldBox state="readonly">
        <input id={id} readOnly value={value} {...(ltr ? { dir: 'ltr' } : {})} className="sg-field-box__input" />
      </FieldBox>
    </FormField>
  );
}

export function PersonalInfoPage() {
  const me = useApiQuery(['profile'], '/v1/profile', profileResponseSchema);
  if (me.isPending) return <Page title={t('profile.personal')} backTo="/account"><Loading /></Page>;
  if (me.isError) return <Page title={t('profile.personal')} backTo="/account"><ErrorState onRetry={() => void me.refetch()} /></Page>;
  const p = me.data.profile;
  return (
    <Screen header={<BackHeader title={t('profile.personal')} backTo="/account" />}>
      <div className="sg-hint-line">
        <span className="sg-hint-line__icon">
          <LockIcon size={16} />
        </span>
        <p className="sg-hint-line__text">{t('personal.readonly')}</p>
      </div>
      <ReadOnlyField id="pi-name" label={t('personal.name')} value={[p.firstName, p.lastName].filter(Boolean).join(' ') || '—'} />
      <ReadOnlyField id="pi-nid" label={t('personal.nationalId')} value={p.nationalIdMasked ? toPersianDigits(p.nationalIdMasked) : '—'} ltr />
      <ReadOnlyField id="pi-mobile" label={t('personal.mobile')} value={toPersianDigits(p.mobileMasked)} ltr />
    </Screen>
  );
}
