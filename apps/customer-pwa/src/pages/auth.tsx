import { kycStatusSchema, newIdempotencyKey } from '@sharghi/contracts';
import { normaliseDigits, t, toPersianDigits } from '@sharghi/i18n';
import { Alert, Button, Checkbox, OtpInput, TextField } from '@sharghi/ui';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { api, ApiError, deviceId, errorText, toE164 } from '../api.js';
import { Page } from './common.js';

/** Mobile number between the two sign-in steps, kept in memory only (never in the URL or storage). */
let pendingMobile: string | null = null;

export function LoginPage() {
  const navigate = useNavigate();
  const [mobile, setMobile] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const e164 = toE164(normaliseDigits(mobile));

  async function submit() {
    if (!e164 || !accepted) {
      setError(accepted ? t('login.mobileHint') : t('login.termsRequired'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/v1/auth/otp/request', { method: 'POST', body: { mobile: e164, deviceId: deviceId() }, idempotencyKey: newIdempotencyKey() });
      pendingMobile = e164;
      void navigate({ to: '/otp' });
    } catch (err) {
      setError(errorText(err, t('common.error')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page header="none" title={t('login.title')}>
      <p className="sg-t-body app__muted">{t('login.subtitle')}</p>
      <TextField label={t('login.mobile')} description={t('login.mobileHint')} value={mobile} onChange={setMobile} inputDir="ltr" inputMode="tel" autoComplete="tel" />
      <Checkbox isSelected={accepted} onChange={setAccepted}>
        {t('login.terms')}
      </Checkbox>
      {error ? <Alert tone="danger" title={error} /> : null}
      <Button variant="primary" fullWidth loading={busy} isDisabled={busy} onPress={() => void submit()}>
        {t('login.submit')}
      </Button>
    </Page>
  );
}

export function OtpPage() {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mobile = pendingMobile;

  if (!mobile) {
    return (
      <Page title={t('otp.title')}>
        <Button variant="secondary" onPress={() => void navigate({ to: '/login' })}>
          {t('otp.edit')}
        </Button>
      </Page>
    );
  }

  async function verify(value: string) {
    setBusy(true);
    setError(null);
    try {
      await api('/v1/auth/otp/verify', { method: 'POST', body: { mobile, code: value, deviceId: deviceId() }, idempotencyKey: newIdempotencyKey() });
      pendingMobile = null;
      const kyc = await api('/v1/kyc', {}, kycStatusSchema);
      void navigate({ to: kyc.level === 'L0' ? '/kyc' : '/wallet' });
    } catch (err) {
      setCode('');
      setError(err instanceof ApiError ? errorText(err, t('common.error')) : t('common.offline'));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    try {
      await api('/v1/auth/otp/request', { method: 'POST', body: { mobile, deviceId: deviceId() }, idempotencyKey: newIdempotencyKey() });
    } catch (err) {
      setError(errorText(err, t('common.error')));
    }
  }

  return (
    <Page title={t('otp.title')}>
      <p className="sg-t-body app__muted">{t('otp.subtitle')}</p>
      <p className="sg-t-body">
        {t('otp.sentTo')} <span className="sg-ltr">{toPersianDigits(mobile.replace('+98', '0'))}</span>{' '}
        <Button variant="ghost" size="sm" onPress={() => void navigate({ to: '/login' })}>
          {t('otp.edit')}
        </Button>
      </p>
      <OtpInput value={code} onChange={setCode} onComplete={(v) => void verify(v)} isDisabled={busy} isInvalid={error !== null} autoFocus />
      {error ? <Alert tone="danger" title={error} /> : null}
      <p className="sg-t-caption app__muted">{t('otp.warning')}</p>
      <Button variant="primary" fullWidth loading={busy} isDisabled={busy || code.length !== 6} onPress={() => void verify(code)}>
        {t('otp.submit')}
      </Button>
      <Button variant="ghost" onPress={() => void resend()}>
        {t('otp.resend')}
      </Button>
    </Page>
  );
}
