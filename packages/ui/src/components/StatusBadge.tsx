import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from '../utils.js';

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'gold' | 'cash';

export interface StatusBadgeProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  tone?: StatusTone;
  /** Show a leading status dot. Default true. */
  dot?: boolean;
  children: ReactNode;
}

export function StatusBadge({
  tone = 'neutral',
  dot = true,
  className,
  children,
  ...rest
}: StatusBadgeProps) {
  return (
    <span {...rest} className={cx('sg-badge', `sg-badge--${tone}`, className)}>
      {dot ? <span className="sg-badge__dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
StatusBadge.displayName = 'StatusBadge';
