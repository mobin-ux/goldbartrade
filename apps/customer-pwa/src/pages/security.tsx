import {
  customerPreferencesResponseSchema,
  newIdempotencyKey,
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
import { useEffect, useState, type ReactNode } from 'react';
import { api, errorText, useApiQuery, useMoneyMutation } from '../api.js';
import { useGoBack } from '../nav.js';
import { BackHeader, BoardSwitch, ErrorState, Loading, Screen, Segments, useFlash } from './common.js';
import { PIN_LENGTH, PinPad } from './lock.js';

/* Settings.dc.html, Security.dc.html, Passcode.dc.html and the lock screen built from Passcode's keypad (P6-4). */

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

/* ───────── /passcode (Passcode.dc.html) ───────── */

type PasscodeStep = 'new' | 'repeat' | 'done';

export function PasscodePage() {
  const toSecurity = useGoBack('/security');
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
      off.mutate({ challengeId: challenge, code }, { onSuccess: () => { done(); toSecurity(); } });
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
            <Button variant="primary" size="lg" fullWidth onPress={toSecurity}>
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
