import type { ReactNode } from 'react';
import { Checkbox as AriaCheckbox, type CheckboxProps as AriaCheckboxProps } from 'react-aria-components';
import { CheckIcon } from '../icons.js';
import { cx } from '../utils.js';

export interface CheckboxProps extends Omit<AriaCheckboxProps, 'className' | 'children' | 'style'> {
  className?: string;
  children?: ReactNode;
}

export function Checkbox({ className, children, ...rest }: CheckboxProps) {
  return (
    <AriaCheckbox {...rest} className={cx('sg-checkbox', 'sg-t-body', className)}>
      {({ isSelected, isIndeterminate }) => (
        <>
          <span className="sg-checkbox__box" aria-hidden="true">
            {isIndeterminate ? (
              <span className="sg-checkbox__dash" />
            ) : isSelected ? (
              <CheckIcon size={16} strokeWidth={2.5} />
            ) : null}
          </span>
          {children}
        </>
      )}
    </AriaCheckbox>
  );
}
Checkbox.displayName = 'Checkbox';
