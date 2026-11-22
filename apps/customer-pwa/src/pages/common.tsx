import { t } from '@sharghi/i18n';
import { Alert, Button, Skeleton, type StatusTone } from '@sharghi/ui';
import type { ReactNode } from 'react';

export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="app__section app__stack">
      <h2 className="sg-t-title-lg">{title}</h2>
      {children}
    </section>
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
      {...(onRetry ? { actions: <Button variant="secondary" size="sm" onPress={onRetry}>{t('common.retry')}</Button> } : {})}
    />
  );
}

export function Empty() {
  return <p className="app__muted sg-t-body">{t('common.empty')}</p>;
}

/** Customer-facing status word + tone for deposits and withdrawals (dot + word, brief §15.1). */
export function stateBadge(kind: 'deposit' | 'withdraw', state: string): { tone: StatusTone; label: string } {
  if (kind === 'deposit') {
    if (state === 'APPROVED') return { tone: 'success', label: t('tx.done') };
    if (state === 'REJECTED') return { tone: 'danger', label: t('tx.failed') };
    return { tone: 'warning', label: t('tx.pending') };
  }
  if (state === 'PAID') return { tone: 'success', label: t('tx.done') };
  if (state === 'RETURNED' || state === 'CANCELLED') return { tone: 'neutral', label: t('tx.returned') };
  return { tone: 'warning', label: t('tx.waiting') };
}
