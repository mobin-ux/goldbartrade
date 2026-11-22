import type { ReactNode } from 'react';
import {
  Radio,
  RadioGroup,
  type RadioGroupProps,
  type RadioProps,
} from 'react-aria-components';
import { CheckIcon } from '../icons.js';
import { cx } from '../utils.js';

export interface ChoiceCardGroupProps
  extends Omit<RadioGroupProps, 'className' | 'children' | 'style'> {
  className?: string;
  children?: ReactNode;
}

/** Radio group wrapper that stacks ChoiceCards. */
export function ChoiceCardGroup({ className, children, ...rest }: ChoiceCardGroupProps) {
  return (
    <RadioGroup {...rest} className={cx('sg-choice-group', className)}>
      {children}
    </RadioGroup>
  );
}
ChoiceCardGroup.displayName = 'ChoiceCardGroup';

export interface ChoiceCardProps extends Omit<RadioProps, 'className' | 'children' | 'style'> {
  title: ReactNode;
  description?: ReactNode;
  /** Optional leading visual (usually an IconCircle). */
  icon?: ReactNode;
  className?: string;
}

/** Large selectable card; must be rendered inside a ChoiceCardGroup. */
export function ChoiceCard({ title, description, icon, className, ...rest }: ChoiceCardProps) {
  return (
    <Radio {...rest} className={cx('sg-choice', className)}>
      {icon}
      <span className="sg-choice__body">
        <span className="sg-t-body-strong">{title}</span>
        {description ? <span className="sg-choice__desc sg-t-caption">{description}</span> : null}
      </span>
      <span className="sg-choice__mark" aria-hidden="true">
        <CheckIcon size={14} strokeWidth={2.5} />
      </span>
    </Radio>
  );
}
ChoiceCard.displayName = 'ChoiceCard';
