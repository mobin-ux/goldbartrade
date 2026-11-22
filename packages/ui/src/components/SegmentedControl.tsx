import type { ReactNode } from 'react';
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';
import { cx } from '../utils.js';

export interface SegmentedOption {
  id: string;
  label: ReactNode;
  isDisabled?: boolean;
}

export interface SegmentedControlProps {
  options: readonly SegmentedOption[];
  value: string;
  onChange: (id: string) => void;
  'aria-label': string;
  isDisabled?: boolean;
  className?: string;
}

/** Single-select pill switcher (e.g. buy / sell, gram / toman). */
export function SegmentedControl({
  options,
  value,
  onChange,
  isDisabled = false,
  className,
  ...aria
}: SegmentedControlProps) {
  return (
    <ToggleButtonGroup
      aria-label={aria['aria-label']}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[value]}
      onSelectionChange={(keys) => {
        const next = [...keys][0];
        if (next !== undefined) onChange(String(next));
      }}
      isDisabled={isDisabled}
      className={cx('sg-segmented', className)}
    >
      {options.map((option) => (
        <ToggleButton
          key={option.id}
          id={option.id}
          isDisabled={option.isDisabled ?? false}
          className="sg-segmented__item sg-focusable"
        >
          {option.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
SegmentedControl.displayName = 'SegmentedControl';
