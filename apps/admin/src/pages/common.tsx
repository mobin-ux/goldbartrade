import { formatTehranJalali, formatTomanFromRial, t, toPersianDigits } from '@sharghi/i18n';
import { Alert, Button, Dialog, Skeleton, StatusBadge, type StatusTone } from '@sharghi/ui';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '../api.js';

export function AdminPage({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="admin__page">
      <header className="admin__page-head">
        <h1 className="sg-t-title-lg admin__page-title">{title}</h1>
        {actions}
      </header>
      {children}
    </section>
  );
}

export function TableSkeleton() {
  return (
    <div aria-busy="true" className="admin__stack">
      <Skeleton height={40} />
      <Skeleton height={40} />
      <Skeleton height={40} />
    </div>
  );
}

/** Why a page could not load: no access for this role (retrying cannot help), else a failure. */
export function LoadError({ error }: { error?: Error | null | undefined }) {
  if (isForbidden(error)) return <Alert tone="info" title={t('admin.err.noAccess')} />;
  return <Alert tone="danger" title={t('common.error')} />;
}

export const isForbidden = (error: Error | null | undefined): boolean => error instanceof ApiError && error.status === 403;

export const toman = (irr: string): string => `${formatTomanFromRial(irr)}`;
export const when = (iso: string): string => formatTehranJalali(new Date(iso));

export function Badge({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return <StatusBadge tone={tone}>{children}</StatusBadge>;
}

/**
 * Confirmation step for money and destructive actions (brief §15.5): restates amount and target,
 * and can collect an extra input (tracking code, reason) before running.
 */
export function ConfirmAction({
  label,
  title,
  description,
  variant = 'primary',
  isDisabled,
  busy,
  extra,
  onConfirm,
}: {
  label: string;
  title: string;
  description: string;
  variant?: 'primary' | 'secondary' | 'danger' | 'danger-soft' | 'tonal';
  isDisabled?: boolean;
  busy: boolean;
  extra?: ReactNode;
  onConfirm: () => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant={variant} isDisabled={isDisabled ?? false} onPress={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog
        isOpen={open}
        onOpenChange={setOpen}
        title={title}
        description={description}
        role="alertdialog"
        footer={
          <>
            <Button variant="secondary" onPress={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button
              variant={variant === 'danger-soft' ? 'danger' : variant}
              loading={busy}
              isDisabled={busy}
              onPress={() => void onConfirm().then((ok) => ok && setOpen(false))}
            >
              {label}
            </Button>
          </>
        }
      >
        {extra}
      </Dialog>
    </>
  );
}

// ---------------------------------------------------------------------------
// Board primitives of the admin slices (AdminPricing, AdminApprovals, …), styled by `adm-*`.
// ---------------------------------------------------------------------------

/** Page title row: h1 24/34/800, subtitle 14/24, actions at the far end. */
export function AdmPageHead({ title, subtitle, extra, children }: { title: string; subtitle?: string; extra?: ReactNode; children?: ReactNode }) {
  return (
    <div className="adm-head">
      <div className="adm-head__text">
        <div className="adm-head__title-row">
          <h1 className="adm-head__title">{title}</h1>
          {extra}
        </div>
        {subtitle ? <p className="adm-head__sub">{subtitle}</p> : null}
      </div>
      {children ? <div className="adm-actions">{children}</div> : null}
    </div>
  );
}

/** White 20px-radius section with the board's 16/24 title and optional 12/18 caption. */
export function AdmCard({
  titleId,
  title,
  caption,
  actions,
  flushTable = false,
  testId,
  children,
}: {
  titleId: string;
  title: string;
  caption?: string;
  actions?: ReactNode;
  /** The card body is a table that runs edge to edge (head padding 16 20 12). */
  flushTable?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <section className="adm-card" aria-labelledby={titleId} {...(testId ? { 'data-testid': testId } : {})}>
      <div className={`adm-card__head${flushTable ? ' adm-card__head--table' : ''}`}>
        <div className="adm-card__titles">
          <h2 id={titleId} className="adm-card__title">
            {title}
          </h2>
          {caption ? <p className="adm-caption">{caption}</p> : null}
        </div>
        {actions ? <div className="adm-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export type StatusDotTone = 'success' | 'warning' | 'danger' | 'neutral';

/** 6px dot + 12/600 label, coloured by state (tables on the boards). */
export function StatusDot({ tone, children }: { tone: StatusDotTone; children: ReactNode }) {
  return (
    <span className={`adm-status adm-status--${tone}`}>
      <span className="adm-status__dot" aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}

/** A short confirmation toast (the boards' data-toast), cleared after 2.4 s. */
export function useFlash() {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!message) return undefined;
    const id = window.setTimeout(() => setMessage(null), 2400);
    return () => window.clearTimeout(id);
  }, [message]);
  const show = useCallback((m: string) => setMessage(m), []);
  return { message, show };
}

export function Flash({ message }: { message: string | null }) {
  return (
    <div className="adm-flash-region" role="status" aria-live="polite">
      {message ? <div className="adm-flash">{message}</div> : null}
    </div>
  );
}

/** The server's clock now, ticking each second: its `now` at fetch time plus the time since. */
export function useServerNow(serverIso: string, fetchedAt: number): number {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, []);
  return Date.parse(serverIso) + Math.max(0, tick - fetchedAt);
}

/** A countdown as mm:ss in Persian digits; never negative. */
export function mmss(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return toPersianDigits(`${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);
}

/** "م‌ک": first letters of the first and last name, joined by a ZWNJ as on the board. */
export function initials(name: string | null): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '—';
  return words.length === 1 ? words[0]!.charAt(0) : `${words[0]!.charAt(0)}‌${words[words.length - 1]!.charAt(0)}`;
}

/** The boards' short mask: "•••• ۴۲۱۸" from a server mask (card or IBAN); never more than the server shows. */
export function tailMask(masked: string | null): string {
  const digits = (masked ?? '').replace(/[^0-9]/g, '');
  return digits.length >= 4 ? `•••• ${toPersianDigits(digits.slice(-4))}` : '—';
}
