import { newIdempotencyKey, passcodeWrongDetailsSchema } from '@sharghi/contracts';
import { fillMessage, t, toPersianDigits } from '@sharghi/i18n';
import { AlertCircleIcon, BackIcon, Button, LogoutIcon, ScreenFooter } from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, api, errorText, passcodeLock, session } from '../api.js';
import { clearDrafts } from '../drafts.js';
import { haptic } from '../haptics.js';
import { Screen } from './common.js';

/* The lock screen, apart from the other security screens: it comes with the app, so it can always cover it. */

export const PIN_LENGTH = 4;
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/**
 * Passcode.dc.html's keypad: title, four dots, an error line, then the 3×4 keys pinned to the
 * bottom. Digits travel as ASCII; keys show Persian. A hardware keyboard works too.
 */
export function PinPad({
  title,
  sub,
  length,
  error,
  busy,
  onDigit,
  onBack,
  extra,
}: {
  title: string;
  sub: string;
  length: number;
  error: string | null;
  busy: boolean;
  onDigit: (d: string) => void;
  onBack: () => void;
  extra?: ReactNode;
}) {
  const handlers = useRef({ onDigit, onBack, busy });
  handlers.current = { onDigit, onBack, busy };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (handlers.current.busy || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (/^[0-9]$/.test(e.key)) handlers.current.onDigit(e.key);
      else if (/^[۰-۹]$/.test(e.key)) handlers.current.onDigit(String(e.key.charCodeAt(0) - 0x06f0));
      else if (e.key === 'Backspace') handlers.current.onBack();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const press = (action: () => void) => {
    haptic('tap');
    action();
  };
  return (
    <div className="pin">
      <div className="pin__head">
        <h2 className="pin__title">{title}</h2>
        <p className="pin__sub">{sub}</p>
      </div>
      <div role="img" aria-label={fillMessage(t('passcode.filled'), { n: toPersianDigits(length) })} dir="ltr" className={`pin__dots${error ? ' pin__dots--wrong' : ''}`}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <span key={i} className={`pin__dot${i < length ? ' pin__dot--on' : ''}`} />
        ))}
      </div>
      {error ? (
        <div role="alert" className="pin__error">
          <AlertCircleIcon size={16} />
          <span>{error}</span>
        </div>
      ) : null}
      {extra}
      <div className="pin__pad-wrap">
        <div dir="ltr" className="pin__pad">
          {DIGITS.map((d) => (
            <button key={d} type="button" className="pin__key sg-focusable" disabled={busy} onClick={() => press(() => onDigit(d))}>
              {toPersianDigits(d)}
            </button>
          ))}
          <span />
          <button type="button" className="pin__key sg-focusable" disabled={busy} onClick={() => press(() => onDigit('0'))}>
            {toPersianDigits('0')}
          </button>
          <button type="button" className="pin__key pin__key--back sg-focusable" aria-label={t('passcode.backspace')} disabled={busy} onClick={() => press(onBack)}>
            <BackIcon size={24} />
          </button>
        </div>
      </div>
    </div>
  );
}

/* ───────── the lock screen ───────── */

/**
 * Shown by the shell while the server says this session waits for the passcode. A right passcode
 * lifts the lock and refreshes every screen; too many wrong ones sign the device out (the server
 * decides both). "Forgot" signs out, so the customer comes back in by SMS.
 */
export function LockScreen() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function signedOut() {
    passcodeLock.set(false);
    queryClient.clear();
    clearDrafts();
    session.end();
    void navigate({ to: '/login', replace: true });
  }

  async function submit(passcode: string) {
    setBusy(true);
    // Gone while it is checked, so the next wrong one is seen (and felt) as a new one.
    setError(null);
    try {
      await api('/v1/security/unlock', { method: 'POST', body: { passcode }, idempotencyKey: newIdempotencyKey() });
      passcodeLock.set(false);
      void queryClient.invalidateQueries();
    } catch (err) {
      haptic('error');
      if (err instanceof ApiError && err.code === 'PASSCODE_WRONG') {
        const left = passcodeWrongDetailsSchema.safeParse(err.details);
        setError(fillMessage(t('lock.wrong'), { n: toPersianDigits(left.success ? left.data.attemptsLeft : 0) }));
      } else if (err instanceof ApiError && err.status === 401) {
        signedOut();
      } else {
        setError(errorText(err, t('common.error')));
      }
    } finally {
      setPin('');
      setBusy(false);
    }
  }

  async function forgot() {
    setBusy(true);
    try {
      await api('/v1/auth/logout', { method: 'POST', body: {}, idempotencyKey: newIdempotencyKey() });
    } catch {
      // Signed out on the server when reachable; the app forgets the session either way.
    } finally {
      setBusy(false);
      signedOut();
    }
  }

  return (
    <Screen
      footer={
        <ScreenFooter>
          <Button variant="ghost" fullWidth iconStart={<LogoutIcon size={20} />} isDisabled={busy} onPress={() => void forgot()}>
            {t('lock.forgot')}
          </Button>
        </ScreenFooter>
      }
    >
      <PinPad
        title={t('lock.title')}
        sub={t('lock.sub')}
        length={pin.length}
        error={error}
        busy={busy}
        onDigit={(d) => {
          const next = (pin + d).slice(0, PIN_LENGTH);
          setPin(next);
          if (next.length === PIN_LENGTH) void submit(next);
        }}
        onBack={() => setPin((p) => p.slice(0, -1))}
      />
    </Screen>
  );
}
