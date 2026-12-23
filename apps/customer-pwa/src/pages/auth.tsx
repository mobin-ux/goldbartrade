import { kycStatusSchema, newIdempotencyKey } from '@sharghi/contracts';
import { normaliseDigits, t, toPersianDigits } from '@sharghi/i18n';
import {
  Button,
  CheckIcon,
  ClockIcon,
  FieldBox,
  FieldError,
  FieldHead,
  FieldHint,
  FlashToast,
  FormField,
  InlineNotice,
  NoteLine,
  OtpInput,
  PencilIcon,
  PhoneIcon,
  ScreenFooter,
  ShieldCheckIcon,
  TapButton,
} from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { Fragment, useEffect, useState, type KeyboardEvent } from 'react';
import { api, ApiError, deviceId, errorText, passcodeLock, session, toE164, type Parser } from '../api.js';
import { haptic } from '../haptics.js';
import { useGoBack } from '../nav.js';
import { useSupportInfo } from '../support-info.js';
import { BackHeader, Screen, showFirstProblem, useFlash } from './common.js';

/** Mobile number between the two sign-in steps, kept in memory only (never in the URL or storage). */
let pendingMobile: string | null = null;
/** When the server allows the next code request (epoch ms), from its `resendAfterSeconds`. */
let resendAt = 0;

interface OtpSent {
  resendAfterSeconds: number;
}
const otpSentParser: Parser<OtpSent> = {
  parse(value) {
    const s = (value ?? {}) as { resendAfterSeconds?: unknown };
    return { resendAfterSeconds: typeof s.resendAfterSeconds === 'number' && s.resendAfterSeconds > 0 ? s.resendAfterSeconds : 0 };
  },
};

async function requestCode(mobile: string): Promise<void> {
  const sent = await api('/v1/auth/otp/request', { method: 'POST', body: { mobile, deviceId: deviceId() }, idempotencyKey: newIdempotencyKey() }, otpSentParser);
  resendAt = Date.now() + sent.resendAfterSeconds * 1000;
}

/** +989123456789 → ۰۹۱۲ ۳۴۵ ۶۷۸۹ (Otp.dc.html). */
export function formatMobile(e164: string): string {
  const local = e164.replace(/^\+98/, '0');
  return toPersianDigits(local.length === 11 ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : local);
}

const onEnter = (action: () => void) => (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    action();
  }
};

/* ───────── /login (Login.dc.html) ───────── */

/** What was filled in when the terms or the privacy text was opened; in memory only, used once. */
let leftForTerms: { mobile: string; accepted: boolean } | null = null;

/** "قوانین و مقررات و حریم خصوصی …": each name is a link once the company has published its text (P6-35). */
function TermsText({ onOpen }: { onOpen: () => void }) {
  const content = useSupportInfo().data?.content;
  const link = (part: string) => {
    if (part === '{terms}') return content?.terms ? <Link to="/support/terms" onClick={onOpen} className="auth__terms-link">{t('support.terms')}</Link> : t('support.terms');
    if (part === '{privacy}') return content?.privacy ? <Link to="/support/privacy" onClick={onOpen} className="auth__terms-link">{t('support.privacy')}</Link> : t('support.privacy');
    return part;
  };
  return (
    <span className="auth__terms-text">
      {t('login.terms').split(/(\{\w+\})/).map((part, i) => <Fragment key={i}>{link(part)}</Fragment>)}
    </span>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  // Back from the code to correct the number: it is still there, and the terms were accepted.
  const [mobile, setMobile] = useState(() => leftForTerms?.mobile ?? pendingMobile?.replace(/^\+98/, '0') ?? '');
  const [accepted, setAccepted] = useState(() => leftForTerms?.accepted ?? pendingMobile !== null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const e164 = toE164(normaliseDigits(mobile));
  const back = useGoBack('/');
  useEffect(() => {
    leftForTerms = null;
    if (session.signedIn) back();
    // only on arrival: "back" from the app must not end on a sign-in form
  }, []);
  const mobileError = tried && !e164 ? t('login.mobileInvalid') : null;

  async function submit() {
    setTried(true);
    if (!e164) return showFirstProblem();
    if (!accepted || busy) return;
    setBusy(true);
    setError(null);
    try {
      await requestCode(e164);
      pendingMobile = e164;
      void navigate({ to: '/otp' });
    } catch (err) {
      setError(errorText(err, t('common.error')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      gap={20}
      footer={
        <ScreenFooter gap={8}>
          <Button variant="primary" size="lg" fullWidth loading={busy} isDisabled={busy || !accepted} onPress={() => void submit()}>
            {t('login.submit')}
          </Button>
          {accepted ? null : <p className="auth__footer-note">{t('login.termsRequired')}</p>}
        </ScreenFooter>
      }
    >
      <div className="auth__hero">
        <span className="auth__brand">
          <span>{t('app.brandName')}</span>
          <span className="auth__brand-accent">{t('app.brandAccent')}</span>
        </span>
        <p className="auth__text">{t('login.tagline')}</p>
      </div>
      <div className="auth__heading auth__heading--login">
        <h1 className="auth__title">{t('login.title')}</h1>
        <p className="auth__text">{t('login.subtitle')}</p>
      </div>
      <FormField>
        <FieldHead htmlFor="login-mobile" label={t('login.mobile')} />
        <FieldBox state={mobileError ? 'invalid' : 'default'}>
          <PhoneIcon size={20} className="auth__field-icon" />
          <input
            id="login-mobile"
            type="tel"
            dir="ltr"
            inputMode="tel"
            autoComplete="tel"
            enterKeyHint="go"
            placeholder={toPersianDigits('09120000000')}
            value={mobile}
            onChange={(e) => {
              setMobile(e.target.value);
              setError(null);
            }}
            onKeyDown={onEnter(() => void submit())}
            aria-invalid={mobileError !== null}
            aria-describedby={mobileError ? 'login-mobile-error' : 'login-mobile-hint'}
            className="sg-field-box__input"
          />
        </FieldBox>
        {mobileError ? (
          <FieldError id="login-mobile-error">{mobileError}</FieldError>
        ) : (
          <FieldHint id="login-mobile-hint">{t('login.mobileHint')}</FieldHint>
        )}
      </FormField>
      <label className="auth__terms" {...(accepted ? { 'data-checked': '' } : {})}>
        <input type="checkbox" className="sg-sr-only" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
        <span className="auth__check" aria-hidden="true">
          <CheckIcon size={15} strokeWidth={2.75} />
        </span>
        <TermsText onOpen={() => (leftForTerms = { mobile, accepted })} />
      </label>
      {error ? <InlineNotice tone="danger">{error}</InlineNotice> : null}
    </Screen>
  );
}

/* ───────── /otp (Otp.dc.html) ───────── */

function useSecondsUntil(at: number): number {
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Math.ceil((at - now) / 1000));
  const running = left > 0;
  useEffect(() => {
    setNow(Date.now());
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running, at]);
  return left;
}

const mmss = (s: number) => toPersianDigits(`${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);

export function OtpPage() {
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const toLogin = useGoBack('/login');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nextAt, setNextAt] = useState(resendAt);
  const left = useSecondsUntil(nextAt);
  const flash = useFlash();
  const mobile = pendingMobile;

  if (!mobile) {
    return (
      <Screen
        gap={20}
        header={<BackHeader title={t('otp.barTitle')} backTo="/login" />}
        footer={
          <ScreenFooter>
            <Button variant="primary" size="lg" fullWidth onPress={() => void navigate({ to: '/login' })}>
              {t('login.submit')}
            </Button>
          </ScreenFooter>
        }
      >
        <div className="auth__heading">
          <h1 className="auth__title">{t('otp.title')}</h1>
          <p className="auth__text">{t('otp.noNumber')}</p>
        </div>
      </Screen>
    );
  }

  async function verify(value: string) {
    if (busy || value.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      await api('/v1/auth/otp/verify', { method: 'POST', body: { mobile, code: value, deviceId: deviceId() }, idempotencyKey: newIdempotencyKey() });
      pendingMobile = null;
      // A fresh session starts unlocked (a lock left from the old one must not cover the new one).
      passcodeLock.set(false);
      // Whoever used this phone before, their figures are not this customer's.
      queryClient.clear();
      const kyc = await api('/v1/kyc', {}, kycStatusSchema);
      const wanted = session.wanted;
      session.wanted = null;
      session.signedIn = true;
      // Back to the screen that asked for the sign-in, in place of this one.
      if (kyc.level === 'L0') void navigate({ to: '/kyc', replace: true });
      else router.history.replace(wanted ?? '/');
    } catch (err) {
      haptic('error');
      setCode('');
      setError(err instanceof ApiError ? errorText(err, t('common.error')) : t('common.offline'));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (!mobile || left > 0) return;
    setError(null);
    try {
      await requestCode(mobile);
      setNextAt(resendAt);
      setCode('');
      flash.show(t('otp.resent'));
    } catch (err) {
      setError(errorText(err, t('common.error')));
    }
  }

  return (
    <Screen
      gap={20}
      header={<BackHeader title={t('otp.barTitle')} backTo="/login" />}
      footer={
        <ScreenFooter>
          <Button variant="primary" size="lg" fullWidth loading={busy} isDisabled={busy || code.length !== 6} onPress={() => void verify(code)}>
            {t('otp.submit')}
          </Button>
        </ScreenFooter>
      }
    >
      <div className="auth__heading">
        <h1 className="auth__title">{t('otp.title')}</h1>
        <p className="auth__text">{t('otp.subtitle')}</p>
      </div>
      <div className="auth__sent">
        <div className="auth__sent-text">
          <span className="auth__sent-label">{t('otp.sentTo')}</span>
          <span dir="ltr" className="auth__sent-number">{formatMobile(mobile)}</span>
        </div>
        <TapButton aria-label={t('otp.editLabel')} onPress={toLogin} className="auth__edit sg-focusable">
          <PencilIcon size={18} />
          {t('otp.edit')}
        </TapButton>
      </div>
      <FormField>
        <OtpInput
          className="auth__otp"
          aria-label={t('otp.codeLabel')}
          value={code}
          onChange={(v) => {
            setCode(v);
            if (v) setError(null);
          }}
          onComplete={(v) => void verify(v)}
          isDisabled={busy}
          isInvalid={error !== null}
          autoFocus
        />
        {error ? <FieldError id="otp-error">{error}</FieldError> : null}
      </FormField>
      <div className="auth__resend">
        <span className="auth__resend-info">
          <ClockIcon size={18} />
          <span className="auth__resend-label">{t('otp.resend')}</span>
          {left > 0 ? <span dir="ltr" className="auth__resend-time">{mmss(left)}</span> : null}
        </span>
        <TapButton isDisabled={left > 0} onPress={() => void resend()} className="auth__resend-button sg-focusable">
          {t('otp.resendShort')}
        </TapButton>
      </div>
      <NoteLine icon={<ShieldCheckIcon size={18} />}>{t('otp.warning')}</NoteLine>
      {flash.message ? <FlashToast>{flash.message}</FlashToast> : null}
    </Screen>
  );
}
