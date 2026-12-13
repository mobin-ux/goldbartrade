import { newIdempotencyKey, STAFF_PASSWORD_MIN_LENGTH } from '@sharghi/contracts';
import { hasMessage, t, type MessageKey } from '@sharghi/i18n';
import { Button } from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { ApiError, staffApi } from '../api.js';

function passwordError(err: unknown): string {
  const key = `admin.pw.err.${err instanceof ApiError ? err.code : ''}`;
  return hasMessage(key) ? t(key as MessageKey) : t('admin.pw.err.other');
}

/**
 * First sign-in with a temporary password: every other staff endpoint answers
 * PASSWORD_CHANGE_REQUIRED until the member sets their own password here.
 */
export function PasswordChangePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mismatch = repeat !== '' && repeat !== next;
  const ready = current !== '' && next.length >= STAFF_PASSWORD_MIN_LENGTH && next === repeat && next !== current;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await staffApi('/v1/staff/auth/password', {
        method: 'POST',
        body: { currentPassword: current, newPassword: next },
        idempotencyKey: newIdempotencyKey(),
      });
      setCurrent('');
      setNext('');
      setRepeat('');
      await queryClient.invalidateQueries();
      void navigate({ to: '/' });
    } catch (err) {
      setError(passwordError(err));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    try {
      await staffApi('/v1/staff/auth/logout', { method: 'POST', body: {}, idempotencyKey: newIdempotencyKey() });
    } finally {
      void navigate({ to: '/login' });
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
      <form className="adm-login__card" aria-labelledby="pw-t" onSubmit={(e) => void submit(e)} noValidate>
        <div className="adm-login__head">
          <h1 id="pw-t" className="adm-login__title">
            {t('admin.pw.title')}
          </h1>
          <p className="adm-login__text">{t('admin.pw.text')}</p>
        </div>
        <div className="adm-field">
          <label className="adm-field__label" htmlFor="pc">
            {t('admin.pw.current')}
          </label>
          <div className="adm-inp">
            <input id="pc" dir="ltr" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
          </div>
        </div>
        <div className="adm-field">
          <label className="adm-field__label" htmlFor="pn">
            {t('admin.pw.new')}
          </label>
          <div className="adm-inp">
            <input id="pn" dir="ltr" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" aria-describedby="pn-hint" />
          </div>
          <p id="pn-hint" className="adm-field__hint">
            {t('admin.pw.rule')}
          </p>
        </div>
        <div className="adm-field">
          <label className="adm-field__label" htmlFor="pr">
            {t('admin.pw.repeat')}
          </label>
          <div className="adm-inp" data-invalid={mismatch ? 'true' : undefined}>
            <input id="pr" dir="ltr" type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" aria-invalid={mismatch || undefined} />
          </div>
          {mismatch ? <p className="adm-field__hint">{t('admin.pw.mismatch')}</p> : null}
        </div>
        {error ? (
          <p className="adm-login__error" role="alert">
            {error}
          </p>
        ) : null}
        <Button type="submit" variant="primary" fullWidth loading={busy} isDisabled={!ready || busy} className="adm-login__submit">
          {t('admin.pw.submit')}
        </Button>
        <Button variant="secondary" fullWidth onPress={() => void logout()}>
          {t('admin.pw.logout')}
        </Button>
      </form>
    </div>
  );
}
