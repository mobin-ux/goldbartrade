import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from '../utils.js';

export type IconCircleTone =
  | 'neutral'
  | 'gold'
  | 'success'
  | 'danger'
  | 'warning'
  | 'info'
  | 'cash'
  | 'dark';
export type IconCircleSize = 'sm' | 'md' | 'lg';

export interface IconCircleProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  tone?: IconCircleTone;
  size?: IconCircleSize;
  children: ReactNode;
}

export function IconCircle({
  tone = 'neutral',
  size = 'md',
  className,
  children,
  ...rest
}: IconCircleProps) {
  return (
    <span
      {...rest}
      className={cx(
        'sg-icon-circle',
        `sg-icon-circle--${size}`,
        tone !== 'neutral' && `sg-icon-circle--${tone}`,
        className,
      )}
    >
      {children}
    </span>
  );
}
IconCircle.displayName = 'IconCircle';
