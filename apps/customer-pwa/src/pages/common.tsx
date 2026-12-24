import type { WalletAdjustmentUnit } from '@sharghi/contracts';
import { formatGramsFromMg, formatTomanFromRial, t, toPersianDigits } from '@sharghi/i18n';
import { Alert, AppBar, Brand, Button, CloseIcon, IconButton, Skeleton, type StatusTone } from '@sharghi/ui';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { haptic } from '../haptics.js';
import { HealthAlert } from '../HealthAlert.js';
import { screenMotion, useGoBack } from '../nav.js';

export type ScreenGap = 16 | 20 | 24 | 32;

/** One design board: its header, then `<main>` (16/16/24 padding; the gap varies by board). */
export function Screen({
  header,
  gap = 16,
  footer,
  children,
}: {
  header?: ReactNode;
  gap?: ScreenGap;
  /** Sticky action bar after `<main>` (a `ScreenFooter`). */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const [motion] = useState(screenMotion.current);
  useEffect(() => screenMotion.done(), []);
  return (
    <>
      {header}
      <main className={`app__main app__main--gap-${gap}${motion === 'none' ? '' : ` app__main--${motion}`}`}>
        <HealthAlert />
        {children}
      </main>
      {footer}
    </>
  );
}

/** Back arrow + title; back returns to the previous screen, or to `backTo` on a deep link. */
export function BackHeader({ title, backTo }: { title: string; backTo: string }) {
  const back = useGoBack(backTo);
  return <AppBar title={title} backLabel={t('common.back')} onBack={back} />;
}

/** Title + close (X) at the end; closing goes to `to` (outcome and status screens). */
export function CloseHeader({ title, to = '/' }: { title: string; to?: string }) {
  const navigate = useNavigate();
  return (
    <AppBar
      title={title}
      start={<span className="app__bar-gap" />}
      end={<IconButton aria-label={t('trade.close')} icon={<CloseIcon />} onPress={() => void navigate({ to, replace: true })} />}
    />
  );
}

/** A short confirmation toast (`FlashToast`), cleared after 2.4 s. */
export function useFlash() {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = (text: string) => {
    clearTimeout(timer.current);
    setMessage(text);
    timer.current = setTimeout(() => setMessage(null), 2400);
  };
  return { message, show };
}

/** Copies text; false when the phone refused, so nobody pastes an old account number believing it is new. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers and in-app web views: select it in a hidden field and copy that.
    const focused = document.activeElement;
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true;
    field.className = 'sg-sr-only';
    document.body.append(field);
    field.select();
    const done = typeof document.execCommand === 'function' && document.execCommand('copy');
    field.remove();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
    return done;
  }
}

/** A copy button's press: copies, then says so — or says that it failed. */
export function useCopy(show: (text: string) => void) {
  return (text: string, done: string) =>
    void copyText(text).then((ok) => {
      haptic(ok ? 'tap' : 'error');
      show(ok ? done : t('common.error'));
    });
}

/** After a refused submit: the first field with a problem comes into view and takes the cursor. */
export function showFirstProblem(): void {
  requestAnimationFrame(() => {
    const field = document.querySelector<HTMLElement>('main [aria-invalid="true"]');
    const place = field ?? document.querySelector<HTMLElement>('main .sg-field-error');
    if (!place) return;
    haptic('error');
    field?.focus({ preventScroll: true });
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    place.scrollIntoView?.({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
  });
}

export interface PageProps {
  title: string;
  /** `back`: back arrow + title (inner screens). `large`: 24px tab title. `brand`: wordmark. `none`: no header (sign-in). */
  header?: 'back' | 'large' | 'brand' | 'none';
  /** Where back goes when there is no history to return to (a deep link). */
  backTo?: string;
  end?: ReactNode;
  gap?: ScreenGap;
  children: ReactNode;
}

export function Page({ title, header = 'back', backTo = '/', end, gap, children }: PageProps) {
  const back = useGoBack(backTo);
  const bar =
    header === 'none' ? null : header === 'brand' ? (
      <AppBar
        variant="brand"
        title={<Brand name={t('app.brandName')} accent={t('app.brandAccent')} />}
        end={end}
      />
    ) : header === 'large' ? (
      <AppBar variant="large" title={title} end={end} />
    ) : (
      <AppBar title={title} onBack={back} backLabel={t('common.back')} end={end} />
    );
  return (
    <Screen header={bar} {...(gap ? { gap } : {})}>
      {header === 'none' ? <h1 className="sg-t-title-lg app__page-title">{title}</h1> : null}
      <div className="app__stack">{children}</div>
    </Screen>
  );
}

export function Loading() {
  return (
    <div aria-busy="true" className="app__stack">
      <Skeleton height={56} />
      <Skeleton height={56} />
    </div>
  );
}

export function ErrorState({ onRetry }: { onRetry?: () => void }) {
  return (
    <Alert
      tone="danger"
      title={t('common.error')}
      {...(onRetry
        ? {
            actions: (
              <Button variant="secondary" size="sm" onPress={onRetry}>
                {t('common.retry')}
              </Button>
            ),
          }
        : {})}
    />
  );
}

export function Empty() {
  return <p className="app__muted sg-t-body">{t('common.empty')}</p>;
}

/** Customer-facing status word + tone for deposits and withdrawals (dot + word, brief §15.1). */
export function stateBadge(
  kind: 'deposit' | 'withdraw',
  state: string,
): { tone: StatusTone; label: string } {
  if (kind === 'deposit') {
    if (state === 'APPROVED') return { tone: 'success', label: t('tx.done') };
    if (state === 'REJECTED') return { tone: 'danger', label: t('tx.failed') };
    return { tone: 'warning', label: t('tx.pending') };
  }
  if (state === 'PAID') return { tone: 'success', label: t('tx.done') };
  if (state === 'RETURNED' || state === 'CANCELLED')
    return { tone: 'neutral', label: t('tx.returned') };
  return { tone: 'warning', label: t('tx.waiting') };
}

/** The board's segmented choice: real radio inputs inside labels. */
export function Segments<V extends string>({
  name,
  label,
  options,
  value,
  onChange,
}: {
  name: string;
  label: string;
  options: ReadonlyArray<{ value: V; label: string }>;
  value: V;
  onChange: (v: V) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="board-seg">
      {options.map((o) => (
        <label key={o.value} className="board-seg__item">
          <input
            type="radio"
            name={name}
            className="sg-sr-only"
            checked={o.value === value}
            onChange={() => onChange(o.value)}
          />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

/**
 * The board's switch: a 44×26 track inside a 48×44 hit area, a real checkbox underneath. `locked`
 * shows a setting that cannot change (it stays at `checked`, without the busy look of `disabled`),
 * and `description` explains why to screen readers.
 */
export function BoardSwitch({
  label,
  checked,
  disabled,
  locked = false,
  description,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  locked?: boolean;
  description?: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className={`board-switch${locked ? ' board-switch--locked' : ''}`} {...(description ? { title: description } : {})}>
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        {...(description ? { 'aria-description': description } : {})}
        className="sg-sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="board-switch__track" aria-hidden="true">
        <span className="board-switch__knob" />
      </span>
    </label>
  );
}

/** An amount in the unit it is held in: Toman, grams or coins. */
export function heldAmount(unit: WalletAdjustmentUnit, amount: string): { text: string; unit: string } {
  if (unit === 'IRR') return { text: formatTomanFromRial(amount), unit: t('common.toman') };
  return unit === 'XAU750_MG' ? { text: formatGramsFromMg(BigInt(amount)), unit: t('wallet.gram') } : { text: toPersianDigits(amount), unit: t('wallet.piece') };
}
