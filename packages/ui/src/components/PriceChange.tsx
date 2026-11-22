import type { HTMLAttributes } from 'react';
import { ArrowDownIcon, ArrowUpIcon } from '../icons.js';
import { cx } from '../utils.js';

export type PriceDirection = 'up' | 'down' | 'flat';

export interface PriceChangeProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  /** Pre-formatted change, e.g. "۲٫۳٪". Rendered LTR-isolated. */
  value: string;
  direction: PriceDirection;
  /** Spoken description, e.g. "افزایش". Direction is never conveyed by colour alone. */
  srLabel?: string;
  /** Tinted pill background. */
  pill?: boolean;
  /** Use the light-on-dark palette (inside PortfolioCard). */
  onDark?: boolean;
}

export function PriceChange({
  value,
  direction,
  srLabel,
  pill = false,
  onDark = false,
  className,
  ...rest
}: PriceChangeProps) {
  return (
    <span
      {...rest}
      className={cx(
        'sg-price-change',
        `sg-price-change--${direction}`,
        pill && 'sg-price-change--pill',
        onDark && 'sg-price-change--on-dark',
        className,
      )}
    >
      {direction === 'up' ? <ArrowUpIcon size={14} strokeWidth={2} /> : null}
      {direction === 'down' ? <ArrowDownIcon size={14} strokeWidth={2} /> : null}
      {srLabel ? <span className="sg-sr-only">{srLabel}</span> : null}
      <bdi dir="ltr">{value}</bdi>
    </span>
  );
}
PriceChange.displayName = 'PriceChange';
