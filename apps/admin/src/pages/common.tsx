import { formatTehranJalali, formatTomanFromRial, t } from '@sharghi/i18n';
import { Alert, Button, Dialog, Skeleton, StatusBadge, type StatusTone } from '@sharghi/ui';
import { useState, type ReactNode } from 'react';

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

export function LoadError() {
  return <Alert tone="danger" title={t('common.error')} />;
}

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
