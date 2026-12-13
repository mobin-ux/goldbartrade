import { newIdempotencyKey, staffLoginPolicySchema } from '@sharghi/contracts';
import { fillMessage, normaliseDigits, t, toPersianDigits, type MessageKey } from '@sharghi/i18n';
import { Button } from '@sharghi/ui';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { ApiError, staffApi } from '../api.js';
import { ShieldCheckIcon } from '../icons.js';

const LOGIN_ERRORS = ['INVALID_CREDENTIALS', 'ACCOUNT_LOCKED', 'IP_NOT_ALLOWED', 'MFA_NOT_ENROLLED'] as const;

function loginError(err: unknown): string {
  const code = err instanceof ApiError ? err.code : '';
  return (LOGIN_ERRORS as readonly string[]).includes(code)
    ? t(`admin.login.err.${code}` as MessageKey)
    : t('admin.login.err.other');
}

/** AdminLogin board: brand row, sign-in card, and the note on where and how sign-in is checked. */
export function StaffLoginPage() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = normaliseDigits(totp).replace(/\D/g, '').slice(0, 6);
  const policy = useQuery({
    queryKey: ['staff', 'login-policy'],
    queryFn: async () => staffLoginPolicySchema.parse(await staffApi('/v1/staff/auth/policy')),
    staleTime: 5 * 60_000,
  });
  const ready = username.trim() !== '' && password !== '' && code.length === 6;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await staffApi<{ staff?: { mustChangePassword?: boolean } }>('/v1/staff/auth/login', {
        method: 'POST',
        body: { username: username.trim().toLowerCase(), password, totp: code },
        idempotencyKey: newIdempotencyKey(),
      });
      void navigate({ to: res.staff?.mustChangePassword ? '/password' : '/' });
    } catch (err) {
      setError(loginError(err));
      setTotp('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="adm-login">
      <div className="adm-login__brand">
        <span className="adm-login__logo">
          <span>شرقی</span>
          <span className="adm-login__logo-gold">گلد</span>
        </span>
        <span className="adm-login__tag">{t('admin.login.panel')}</span>
      </div>
      <form className="adm-login__card" aria-labelledby="lg-t" onSubmit={(e) => void submit(e)} noValidate>
        <div className="adm-login__head">
          <h1 id="lg-t" className="adm-login__title">
            {t('admin.login.title')}
          </h1>
          <p className="adm-login__text">{t('admin.login.subtitle')}</p>
        </div>
        <div className="adm-field">
          <label className="adm-field__label" htmlFor="lu">
            {t('admin.login.username')}
          </label>
          <div className="adm-inp">
            <input
              id="lu"
              dir="ltr"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>
        </div>
        <div className="adm-field">
          <label className="adm-field__label" htmlFor="lp">
            {t('admin.login.password')}
          </label>
          <div className="adm-inp">
            <input
              id="lp"
              dir="ltr"
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
          </div>
        </div>
        <div className="adm-field">
          <label className="adm-field__label" htmlFor="l2">
            {t('admin.login.totp')}
          </label>
          <div className="adm-inp" data-invalid={error ? 'true' : undefined}>
            <input
              id="l2"
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder={t('admin.login.totpPlaceholder')}
              value={totp}
              onChange={(e) => setTotp(e.target.value)}
              aria-describedby="l2-hint"
            />
          </div>
          <p id="l2-hint" className="adm-field__hint">
            {t('admin.login.totpHint')}
          </p>
        </div>
        {error ? (
          <p className="adm-login__error" role="alert">
            {error}
          </p>
        ) : null}
        <Button type="submit" variant="primary" fullWidth loading={busy} isDisabled={!ready || busy} className="adm-login__submit">
          {t('admin.login.submit')}
        </Button>
      </form>
      {policy.data ? (
        <div className="adm-login__note">
          <ShieldCheckIcon size={18} />
          <span>
            {policy.data.ipAllowlistEnforced ? t('admin.login.noteOffice') : null}
            {fillMessage(t('admin.login.note'), { count: toPersianDigits(policy.data.lockoutAttempts) })}
          </span>
        </div>
      ) : null}
    </div>
  );
}
