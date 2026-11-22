import type { ReactNode } from 'react';
import { Button as AriaButton, type ButtonProps as AriaButtonProps } from 'react-aria-components';
import { cx } from '../utils.js';

export interface HomeActionButtonProps
  extends Omit<AriaButtonProps, 'className' | 'children' | 'style'> {
  icon: ReactNode;
  label: ReactNode;
  /** `buy` uses the gold action colour; default is tonal. */
  tone?: 'default' | 'buy';
  className?: string;
}

/** Round icon action with a caption below (Home screen quick actions). */
export function HomeActionButton({
  icon,
  label,
  tone = 'default',
  className,
  ...rest
}: HomeActionButtonProps) {
  return (
    <AriaButton
      {...rest}
      className={cx('sg-home-action', 'sg-focusable', tone === 'buy' && 'sg-home-action--buy', className)}
    >
      <span className="sg-home-action__circle" aria-hidden="true">
        {icon}
      </span>
      <span>{label}</span>
    </AriaButton>
  );
}
HomeActionButton.displayName = 'HomeActionButton';
