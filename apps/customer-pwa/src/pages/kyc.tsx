import { kycStatusSchema, newIdempotencyKey, profileResponseSchema } from '@sharghi/contracts';
import { normaliseDigits, t, toPersianDigits, tDynamic } from '@sharghi/i18n';
import { Alert, Button, ListRow, RowList, StatusBadge, SummaryRow, TextField } from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { api, errorText, fileToBase64, useApiQuery } from '../api.js';
import { ErrorState, Loading, Page } from './common.js';

const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'] as const;
const YEARS = Array.from({ length: 88 }, (_, i) => 1387 - i);
const pad = (n: number) => String(n).padStart(2, '0');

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

  async function submit() {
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
        void navigate({ to: '/bank-accounts/add' });
      }
    } catch (err) {
      setMessage({ tone: 'danger', text: errorText(err, t('common.error')) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title={t('kyc.title')}>
      <h3 className="sg-t-title">{t('kyc.heading')}</h3>
      <p className="sg-t-body app__muted">{t('kyc.subtitle')}</p>
      <TextField label={t('kyc.nationalId')} value={nationalId} onChange={setNationalId} inputDir="ltr" inputMode="numeric" maxLength={10} />
      <fieldset className="app__fieldset">
        <legend className="sg-t-body-strong">{t('kyc.birthDate')}</legend>
        <div className="app__row">
          <label className="app__select">
            <span className="sg-t-caption">{t('kyc.day')}</span>
            <select value={day} onChange={(e) => setDay(Number(e.target.value))}>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>{toPersianDigits(d)}</option>
              ))}
            </select>
          </label>
          <label className="app__select">
            <span className="sg-t-caption">{t('kyc.month')}</span>
            <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>{m}</option>
              ))}
            </select>
          </label>
          <label className="app__select">
            <span className="sg-t-caption">{t('kyc.year')}</span>
            <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {YEARS.map((y) => (
                <option key={y} value={y}>{toPersianDigits(y)}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="sg-t-caption app__muted">{t('kyc.birthHint')}</p>
      </fieldset>
      {message ? <Alert tone={message.tone} title={message.text} /> : <p className="sg-t-caption app__muted">{t('kyc.matchHint')}</p>}
      <Button variant="primary" fullWidth loading={busy} isDisabled={busy || id.length !== 10} onPress={() => void submit()}>
        {t('kyc.submit')}
      </Button>
    </Page>
  );
}

function limitText(v: string | null): string {
  return v === null ? t('verification.disabled') : `${toPersianDigits(BigInt(v) / 1_000_000n)} میلیون ${t('common.toman')}`;
}

export function VerificationPage() {
  const queryClient = useQueryClient();
  const kyc = useApiQuery(['kyc'], '/v1/kyc', kycStatusSchema);
  const [files, setFiles] = useState<{ id?: File; selfie?: File }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (kyc.isPending) return <Page title={t('verification.title')}><Loading /></Page>;
  if (kyc.isError) return <Page title={t('verification.title')}><ErrorState onRetry={() => void kyc.refetch()} /></Page>;
  const { level, tiers, requests } = kyc.data;
  const l3Open = requests.some((r) => r.level === 'L3' && (r.state === 'SUBMITTED' || r.state === 'UNDER_REVIEW'));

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
    <Page title={t('verification.title')}>
      <p className="sg-t-body app__muted">{t('verification.subtitle')}</p>
      <RowList>
        {(['L1', 'L2', 'L3'] as const).map((lv) => (
          <ListRow
            key={lv}
            title={t(`level.${lv}`)}
            subtitle={`${t('verification.dailyBuy')}: ${limitText(tiers[lv]?.dailyBuyToman ?? null)} · ${t('verification.dailyWithdraw')}: ${limitText(tiers[lv]?.dailyWithdrawalToman ?? null)}`}
            {...(lv === level ? { trailing: <StatusBadge tone="success">{t('verification.current')}</StatusBadge> } : {})}
          />
        ))}
      </RowList>
      {level === 'L2' && !l3Open ? (
        <div className="app__stack">
          <p className="sg-t-body">{t('verification.l3Docs')}</p>
          <input type="file" accept="image/jpeg,image/png" aria-label="NATIONAL_ID_CARD" onChange={(e) => setFiles((f) => ({ ...f, ...(e.target.files?.[0] ? { id: e.target.files[0] } : {}) }))} />
          <input type="file" accept="video/mp4,video/webm" aria-label="SELFIE_VIDEO" onChange={(e) => setFiles((f) => ({ ...f, ...(e.target.files?.[0] ? { selfie: e.target.files[0] } : {}) }))} />
          {error ? <Alert tone="danger" title={error} /> : null}
          <Button variant="primary" fullWidth loading={busy} isDisabled={busy || !files.id || !files.selfie} onPress={() => void upload()}>
            {t('verification.upgradeL3')}
          </Button>
        </div>
      ) : null}
      {l3Open ? <Alert tone="info" title={t('kyc.underReview')} /> : null}
    </Page>
  );
}

const meSchema = profileResponseSchema;

export function ProfilePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useApiQuery(['profile'], '/v1/profile', meSchema);

  async function logout() {
    try {
      await api('/v1/auth/logout', { method: 'POST', body: {}, idempotencyKey: newIdempotencyKey() });
    } finally {
      queryClient.clear();
      void navigate({ to: '/login' });
    }
  }

  if (me.isPending) return <Page header="large" title={t('profile.title')}><Loading /></Page>;
  if (me.isError) return <Page header="large" title={t('profile.title')}><ErrorState onRetry={() => void me.refetch()} /></Page>;
  const p = me.data.profile;
  const name = [p.firstName, p.lastName].filter(Boolean).join(' ');

  return (
    <Page header="large" title={t('profile.title')}>
      <RowList>
        <ListRow
          title={name || toPersianDigits(p.mobileMasked)}
          subtitle={<span className="sg-ltr">{toPersianDigits(p.mobileMasked)}</span>}
          trailing={p.level === 'L0' ? undefined : <StatusBadge tone="success">{t('profile.verified')}</StatusBadge>}
        />
      </RowList>
      <RowList>
        <ListRow title={t('profile.personal')} chevron onPress={() => void navigate({ to: '/profile/personal' })} />
        <ListRow title={t('profile.banks')} chevron onPress={() => void navigate({ to: '/bank-accounts' })} />
        <ListRow title={t('profile.level')} subtitle={tDynamic(`level.${p.level}`)} chevron onPress={() => void navigate({ to: p.level === 'L0' ? '/kyc' : '/verification' })} />
        <ListRow title={t('notifications.title')} chevron onPress={() => void navigate({ to: '/notifications' })} />
      </RowList>
      <Button variant="danger-soft" fullWidth onPress={() => void logout()}>
        {t('profile.logout')}
      </Button>
    </Page>
  );
}

export function PersonalInfoPage() {
  const me = useApiQuery(['profile'], '/v1/profile', meSchema);
  if (me.isPending) return <Page title={t('profile.personal')}><Loading /></Page>;
  if (me.isError) return <Page title={t('profile.personal')}><ErrorState onRetry={() => void me.refetch()} /></Page>;
  const p = me.data.profile;
  return (
    <Page title={t('profile.personal')}>
      <p className="sg-t-body app__muted">{t('personal.readonly')}</p>
      <SummaryRow label={t('personal.name')} value={[p.firstName, p.lastName].filter(Boolean).join(' ') || '—'} />
      <SummaryRow label={t('personal.nationalId')} value={<span className="sg-ltr">{p.nationalIdMasked ? toPersianDigits(p.nationalIdMasked) : '—'}</span>} />
      <SummaryRow label={t('personal.mobile')} value={<span className="sg-ltr">{toPersianDigits(p.mobileMasked)}</span>} />
    </Page>
  );
}
