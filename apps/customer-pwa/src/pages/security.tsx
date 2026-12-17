import {
  customerPreferencesResponseSchema,
  newIdempotencyKey,
  passcodeWrongDetailsSchema,
  securityViewSchema,
  withdrawOtpResponseSchema,
  type BuyUnit,
  type CustomerDeviceView,
  type CustomerPreferences,
  type CustomerPreferencesUpdate,
} from '@sharghi/contracts';
import { fillMessage, formatTehranJalali, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import {
  Alert,
  AlertCircleIcon,
  BackIcon,
  BottomSheet,
  Button,
  CheckCircleIcon,
  ChevronIcon,
  FlashToast,
  LogoutIcon,
  OtpInput,
  ScreenFooter,
  TapButton,
} from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, api, errorText, passcodeLock, useApiQuery, useMoneyMutation } from '../api.js';
import { BackHeader, BoardSwitch, ErrorState, Loading, Screen, Segments, useFlash } from './common.js';

/* Settings.dc.html, Security.dc.html, Passcode.dc.html and the lock screen built from Passcode's keypad (P6-4). */

const PIN_LENGTH = 4;
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/* ───────── shared parts ───────── */

/** A board section: the 15/800 title over a white 20px-radius card of rows. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="set-group">
      <h2 className="set-group__title">{title}</h2>
      <div className="menu-list">{children}</div>
    </section>
  );
}

/** One row of a group: title, optional grey line under it, and whatever sits at the end. */
function Row({ title, sub, end, onPress, tall = false }: { title: string; sub?: string | undefined; end?: ReactNode; onPress?: () => void; tall?: boolean }) {
  const body = (
    <span className={`menu-row__body${tall ? ' set-row--tall' : ''}`}>
      <span className="set-row__text">
        <span className="menu-row__title">{title}</span>
        {sub ? <span className="set-row__sub">{sub}</span> : null}
      </span>
      <span className="menu-row__end">
        {end}
        {onPress ? <ChevronIcon direction="end" size={18} className="menu-row__chevron" /> : null}
      </span>
    </span>
  );
  if (onPress) {
    return (
      <TapButton onPress={onPress} className="menu-row sg-focusable">
        {body}
      </TapButton>
    );
  }
  return <div className="menu-row set-row--static">{body}</div>;
}

/**
 * Passcode.dc.html's keypad: title, four dots, an error line, then the 3×4 keys pinned to the
 * bottom. Digits travel as ASCII; keys show Persian. A hardware keyboard works too.
 */
function PinPad({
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
  return (
    <div className="pin">
      <div className="pin__head">
        <h2 className="pin__title">{title}</h2>
        <p className="pin__sub">{sub}</p>
      </div>
      <div role="img" aria-label={fillMessage(t('passcode.filled'), { n: toPersianDigits(length) })} dir="ltr" className="pin__dots">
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
            <button key={d} type="button" className="pin__key sg-focusable" disabled={busy} onClick={() => onDigit(d)}>
              {toPersianDigits(d)}
            </button>
          ))}
          <span />
          <button type="button" className="pin__key sg-focusable" disabled={busy} onClick={() => onDigit('0')}>
            {toPersianDigits('0')}
          </button>
          <button type="button" className="pin__key pin__key--back sg-focusable" aria-label={t('passcode.backspace')} disabled={busy} onClick={onBack}>
            <BackIcon size={24} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** The SMS step-up sheet (same as the withdrawal one): six digits, then confirm. */
function StepUpSheet({
  open,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  open: boolean;
  busy: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: (code: string) => void;
}) {
  const [code, setCode] = useState('');
  useEffect(() => {
    if (!open || error) setCode('');
  }, [open, error]);
  return (
    <BottomSheet isOpen={open} onOpenChange={(o) => !o && onClose()} title={t('passcode.otpTitle')} closeLabel={t('common.cancel')}>
      <div className="app__stack">
        <p className="sg-t-body app__muted">{t('otp.subtitle')}</p>
        <OtpInput value={code} onChange={setCode} onComplete={onConfirm} isDisabled={busy} isInvalid={Boolean(error)} aria-label={t('passcode.otpTitle')} autoFocus />
        {error ? <Alert tone="danger" title={errorText(error, t('common.error'))} /> : null}
        <Button variant="primary" fullWidth loading={busy} isDisabled={code.length !== 6 || busy} onPress={() => onConfirm(code)}>
          {t('otp.submit')}
        </Button>
      </div>
    </BottomSheet>
  );
}

export function deviceName(d: Pick<CustomerDeviceView, 'browser' | 'system'>): string {
  return fillMessage(t('security.deviceName'), {
    browser: tDynamic(`security.browser.${d.browser}`),
    system: tDynamic(`security.system.${d.system}`),
  });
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
    void navigate({ to: '/login' });
  }

  async function submit(passcode: string) {
    setBusy(true);
    try {
      await api('/v1/security/unlock', { method: 'POST', body: { passcode }, idempotencyKey: newIdempotencyKey() });
      setError(null);
      passcodeLock.set(false);
      void queryClient.invalidateQueries();
    } catch (err) {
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

/* ───────── /passcode (Passcode.dc.html) ───────── */

type PasscodeStep = 'new' | 'repeat' | 'done';

export function PasscodePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const security = useApiQuery(['security'], '/v1/security', securityViewSchema);
  const [step, setStep] = useState<PasscodeStep>('new');
  const [pin, setPin] = useState('');
  const [first, setFirst] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [intent, setIntent] = useState<'set' | 'off'>('set');
  const [challenge, setChallenge] = useState<string | null>(null);
  /** Was the passcode on when this change began (for the done screen's words)? */
  const [wasOn, setWasOn] = useState(false);

  const stepUp = useMoneyMutation((_: undefined, key) =>
    api('/v1/security/passcode/otp', { method: 'POST', body: {}, idempotencyKey: key }, withdrawOtpResponseSchema),
  );
  const save = useMoneyMutation((vars: { challengeId: string; code: string; passcode: string }, key) =>
    api('/v1/security/passcode', { method: 'POST', body: vars, idempotencyKey: key }),
  );
  const off = useMoneyMutation((vars: { challengeId: string; code: string }, key) =>
    api('/v1/security/passcode/off', { method: 'POST', body: vars, idempotencyKey: key }),
  );

  const enabled = security.data?.passcode.enabled ?? false;
  const title = enabled ? t('passcode.titleChange') : t('passcode.titleSet');
  const header = <BackHeader title={title} backTo="/security" />;
  if (security.isPending) return <Screen header={header}><Loading /></Screen>;
  if (security.isError) return <Screen header={header}><ErrorState onRetry={() => void security.refetch()} /></Screen>;

  function restart(message: string | null) {
    setStep('new');
    setPin('');
    setFirst('');
    setError(message);
  }

  function askCode(next: 'set' | 'off') {
    setIntent(next);
    setWasOn(enabled);
    stepUp.mutate(undefined, { onSuccess: (res) => setChallenge(res.challengeId) });
  }

  function press(d: string) {
    if (step === 'done' || stepUp.isPending) return;
    const next = (pin + d).slice(0, PIN_LENGTH);
    if (next.length < PIN_LENGTH) {
      setPin(next);
      setError(null);
      return;
    }
    if (step === 'new') {
      setFirst(next);
      setPin('');
      setStep('repeat');
      setError(null);
      return;
    }
    if (next !== first) {
      restart(t('passcode.mismatch'));
      return;
    }
    setPin(next);
    askCode('set');
  }

  function confirm(code: string) {
    if (challenge === null) return;
    const done = () => {
      setChallenge(null);
      void queryClient.invalidateQueries({ queryKey: ['security'] });
    };
    if (intent === 'off') {
      off.mutate({ challengeId: challenge, code }, { onSuccess: () => { done(); void navigate({ to: '/security' }); } });
    } else {
      save.mutate({ challengeId: challenge, code, passcode: first }, { onSuccess: () => { done(); setStep('done'); } });
    }
  }

  const confirming = intent === 'off' ? off : save;
  const sheet = (
    <StepUpSheet
      open={challenge !== null}
      busy={confirming.isPending}
      error={confirming.isError ? confirming.error : null}
      onClose={() => {
        setChallenge(null);
        confirming.reset();
        if (intent === 'set') restart(null);
      }}
      onConfirm={confirm}
    />
  );

  if (step === 'done') {
    return (
      <Screen
        header={header}
        gap={24}
        footer={
          <ScreenFooter>
            <Button variant="primary" size="lg" fullWidth onPress={() => void navigate({ to: '/security' })}>
              {t('passcode.back')}
            </Button>
          </ScreenFooter>
        }
      >
        <div className="pin__done">
          <span className="pin__done-title">
            <CheckCircleIcon size={18} />
            <span>{wasOn ? t('passcode.changed') : t('passcode.enabled')}</span>
          </span>
          <p className="pin__sub">
            {wasOn ? t('passcode.doneNote') : fillMessage(t('passcode.doneNoteSet'), { minutes: toPersianDigits(security.data.relockMinutes) })}
          </p>
        </div>
      </Screen>
    );
  }

  return (
    <Screen header={header} gap={24}>
      <PinPad
        title={step === 'repeat' ? t('passcode.repeat') : t('passcode.new')}
        sub={step === 'repeat' ? t('passcode.repeatSub') : t('passcode.newSub')}
        length={pin.length}
        error={error ?? (stepUp.isError ? errorText(stepUp.error, t('common.error')) : null)}
        busy={stepUp.isPending}
        onDigit={press}
        onBack={() => setPin((p) => p.slice(0, -1))}
        extra={
          enabled && step === 'new' && pin === '' ? (
            <div className="pin__extra">
              <Button variant="danger-soft" size="sm" isDisabled={stepUp.isPending} onPress={() => askCode('off')}>
                {t('passcode.turnOff')}
              </Button>
            </div>
          ) : null
        }
      />
      {sheet}
    </Screen>
  );
}

/* ───────── /security (Security.dc.html) ───────── */

export function SecurityPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const security = useApiQuery(['security'], '/v1/security', securityViewSchema);
  const flash = useFlash();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const header = <BackHeader title={t('security.title')} backTo="/settings" />;
  if (security.isPending) return <Screen header={header}><Loading /></Screen>;
  if (security.isError) return <Screen header={header}><ErrorState onRetry={() => void security.refetch()} /></Screen>;
  const view = security.data;
  const others = view.devices.filter((d) => !d.current);

  async function signOut(path: string, id: string, message: string) {
    setBusy(id);
    setFailed(null);
    try {
      await api(path, { method: 'POST', body: {}, idempotencyKey: newIdempotencyKey() });
      flash.show(message);
      await queryClient.invalidateQueries({ queryKey: ['security'] });
    } catch (err) {
      setFailed(err);
    } finally {
      setBusy(null);
    }
  }

  const passcodeSub = view.passcode.enabled && view.passcode.changedAt
    ? fillMessage(t('security.passcodeChanged'), { date: formatTehranJalali(new Date(view.passcode.changedAt), 'd MMMM yyyy') })
    : t('security.passcodeOff');

  return (
    <Screen header={header} gap={20}>
      <Group title={t('security.login')}>
        <Row title={t('security.passcode')} sub={passcodeSub} tall onPress={() => void navigate({ to: '/passcode' })} />
        <Row
          title={t('security.withdrawSms')}
          sub={t('security.withdrawSmsHint')}
          tall
          end={<BoardSwitch label={t('security.withdrawSms')} checked disabled locked description={t('security.withdrawSmsLocked')} onChange={() => undefined} />}
        />
      </Group>
      <Group title={t('security.devices')}>
        {view.devices.map((d) => {
          const name = deviceName(d);
          return (
            <Row
              key={d.id}
              title={name}
              tall
              sub={d.current ? t('security.now') : fillMessage(t('security.lastSeen'), { when: formatTehranJalali(new Date(d.lastSeenAt), 'd MMMM HH:mm') })}
              end={
                d.current ? (
                  <span className="set-this-device">
                    <span className="set-this-device__dot" aria-hidden="true" />
                    {t('security.thisDevice')}
                  </span>
                ) : (
                  <Button
                    variant="danger-soft"
                    size="sm"
                    className="set-signout"
                    aria-label={fillMessage(t('security.signOutLabel'), { name })}
                    loading={busy === d.id}
                    isDisabled={busy !== null}
                    onPress={() => void signOut(`/v1/security/devices/${d.id}/sign-out`, d.id, fillMessage(t('security.signedOutOne'), { name }))}
                  >
                    {t('security.signOut')}
                  </Button>
                )
              }
            />
          );
        })}
      </Group>
      {failed ? <Alert tone="danger" title={errorText(failed, t('common.error'))} /> : null}
      {others.length > 0 ? (
        <Button
          variant="danger-soft"
          size="lg"
          fullWidth
          iconStart={<LogoutIcon size={18} />}
          loading={busy === 'others'}
          isDisabled={busy !== null}
          onPress={() => void signOut('/v1/security/devices/sign-out-others', 'others', t('security.signedOutOthers'))}
        >
          {t('security.signOutOthers')}
        </Button>
      ) : null}
      {flash.message ? <FlashToast>{flash.message}</FlashToast> : null}
    </Screen>
  );
}

/* ───────── /settings (Settings.dc.html) ───────── */

export function SettingsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const prefs = useApiQuery(['preferences'], '/v1/preferences', customerPreferencesResponseSchema);
  const [saving, setSaving] = useState<keyof CustomerPreferences | null>(null);
  const [failed, setFailed] = useState(false);
  const header = <BackHeader title={t('settings.title')} backTo="/account" />;
  if (prefs.isPending) return <Screen header={header}><Loading /></Screen>;
  if (prefs.isError) return <Screen header={header}><ErrorState onRetry={() => void prefs.refetch()} /></Screen>;
  const p = prefs.data.preferences;

  /** Saved on the server first; the switch moves when the answer comes back (no guessing). */
  async function change(field: keyof CustomerPreferences, update: CustomerPreferencesUpdate) {
    setSaving(field);
    setFailed(false);
    try {
      const res = await api('/v1/preferences', { method: 'POST', body: update, idempotencyKey: newIdempotencyKey() }, customerPreferencesResponseSchema);
      queryClient.setQueryData(['preferences'], res);
    } catch {
      setFailed(true);
    } finally {
      setSaving(null);
    }
  }

  const toggle = (field: 'notifyTransactions' | 'notifyPriceAlerts' | 'notifyNews' | 'hideBalances', label: string) => (
    <BoardSwitch label={label} checked={p[field]} disabled={saving === field} onChange={(v) => void change(field, { [field]: v })} />
  );

  return (
    <Screen header={header} gap={20}>
      <Group title={t('settings.securityGroup')}>
        <Row title={t('settings.securityRow')} sub={t('settings.securityHint')} tall onPress={() => void navigate({ to: '/security' })} />
      </Group>
      <Group title={t('settings.notifications')}>
        <Row title={t('settings.notify.transactions')} end={toggle('notifyTransactions', t('settings.notify.transactionsLabel'))} />
        <Row title={t('settings.notify.alerts')} end={toggle('notifyPriceAlerts', t('settings.notify.alertsLabel'))} />
        <Row title={t('settings.notify.news')} end={toggle('notifyNews', t('settings.notify.newsLabel'))} />
      </Group>
      <Group title={t('settings.display')}>
        <Row title={t('settings.hide')} sub={t('settings.hideHint')} end={toggle('hideBalances', t('settings.hide'))} />
        <div className="set-unit">
          <span className="menu-row__title">{t('settings.unit')}</span>
          <Segments<BuyUnit>
            name="buy-unit"
            label={t('settings.unitLabel')}
            options={[
              { value: 'TOMAN', label: t('settings.unit.TOMAN') },
              { value: 'GRAM', label: t('settings.unit.GRAM') },
            ]}
            value={p.buyUnit}
            onChange={(v) => {
              if (v !== p.buyUnit && saving === null) void change('buyUnit', { buyUnit: v });
            }}
          />
        </div>
      </Group>
      {failed ? <Alert tone="danger" title={t('settings.saveFailed')} /> : null}
      <Group title={t('settings.about')}>
        <Row title={t('settings.support')} onPress={() => void navigate({ to: '/support' })} />
        <Row title={t('settings.version')} end={<span className="menu-row__value">{toPersianDigits(__APP_VERSION__).replace(/\./g, '٫')}</span>} />
      </Group>
    </Screen>
  );
}
