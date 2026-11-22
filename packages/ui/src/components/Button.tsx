import type { ReactNode } from 'react';
import { Button as AriaButton, type ButtonProps as AriaButtonProps } from 'react-aria-components';
import { cx } from '../utils.js';

export type ButtonVariant =
  | 'primary'
  | 'buy'
  | 'secondary'
  | 'tonal'
  | 'danger'
  | 'danger-soft'
  | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends Omit<AriaButtonProps, 'className' | 'children' | 'style'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Stretch to the full inline size of the container. */
  fullWidth?: boolean;
  /** Shows a spinner and blocks presses while keeping the label for layout stability. */
  loading?: boolean;
  /** Leading icon (inline-start; flips automatically in RTL). */
  iconStart?: ReactNode;
  /** Trailing icon (inline-end). */
  iconEnd?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  loading = false,
  iconStart,
  iconEnd,
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <AriaButton
      {...rest}
      {...(loading ? { isPending: true } : {})}
      className={cx(
        'sg-button',
        'sg-focusable',
        `sg-button--${variant}`,
        `sg-button--${size}`,
        fullWidth && 'sg-button--block',
        className,
      )}
    >
      {loading ? <span className="sg-button__spinner" aria-hidden="true" /> : iconStart}
      {children}
      {loading ? null : iconEnd}
    </AriaButton>
  );
}
Button.displayName = 'Button';
