import type { ReactNode } from 'react';
import { ToggleButton, type ToggleButtonProps } from 'react-aria-components';
import { cx } from '../utils.js';

export interface ChipProps
  extends Omit<ToggleButtonProps, 'className' | 'children' | 'style' | 'isSelected' | 'onChange'> {
  selected?: boolean;
  onSelectedChange?: (selected: boolean) => void;
  icon?: ReactNode;
  className?: string;
  children?: ReactNode;
}

/** Toggleable filter chip (e.g. period or category filters). */
export function Chip({
  selected = false,
  onSelectedChange,
  icon,
  className,
  children,
  ...rest
}: ChipProps) {
  return (
    <ToggleButton
      {...rest}
      isSelected={selected}
      {...(onSelectedChange ? { onChange: onSelectedChange } : {})}
      className={cx('sg-chip', 'sg-focusable', className)}
    >
      {icon}
      {children}
    </ToggleButton>
  );
}
Chip.displayName = 'Chip';
