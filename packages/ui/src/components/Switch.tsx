import type { ReactNode } from 'react';
import { Switch as AriaSwitch, type SwitchProps as AriaSwitchProps } from 'react-aria-components';
import { cx } from '../utils.js';

export interface SwitchProps extends Omit<AriaSwitchProps, 'className' | 'children' | 'style'> {
  className?: string;
  children?: ReactNode;
}

/** Label sits at inline-start, track at inline-end; the thumb slides logically so RTL just works. */
export function Switch({ className, children, ...rest }: SwitchProps) {
  return (
    <AriaSwitch {...rest} className={cx('sg-switch', 'sg-t-body', className)}>
      <span>{children}</span>
      <span className="sg-switch__track" aria-hidden="true">
        <span className="sg-switch__thumb" />
      </span>
    </AriaSwitch>
  );
}
Switch.displayName = 'Switch';
