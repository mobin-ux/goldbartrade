import type { ReactNode } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { ChevronIcon } from '../icons.js';
import { cx } from '../utils.js';
import { IconCircle, type IconCircleTone } from './IconCircle.js';
import { PriceChange, type PriceChangeProps } from './PriceChange.js';
import { StatusBadge, type StatusBadgeProps } from './StatusBadge.js';

interface RowShellProps {
  onPress?: (() => void) | undefined;
  className?: string | undefined;
  'aria-label'?: string | undefined;
  children: ReactNode;
}

/** Renders a pressable button row when `onPress` is set, otherwise a static block. */
function RowShell({ onPress, className, children, ...aria }: RowShellProps) {
  if (onPress) {
    return (
      <AriaButton
        onPress={onPress}
        className={cx('sg-row', 'sg-row--pressable', 'sg-focusable', className)}
        {...(aria['aria-label'] !== undefined ? { 'aria-label': aria['aria-label'] } : {})}
      >
        {children}
      </AriaButton>
    );
  }
  return <div className={cx('sg-row', className)}>{children}</div>;
}

export interface RowBaseProps {
  onPress?: () => void;
  /** Card style: rounded with a subtle border (for standalone rows outside a list). */
  card?: boolean;
  className?: string;
  'aria-label'?: string;
}

/* ───────── ListRow ───────── */

export interface ListRowProps extends RowBaseProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Leading visual (IconCircle, avatar…). */
  leading?: ReactNode;
  /** Trailing content (value, badge, switch…). */
  trailing?: ReactNode;
  /** Show an inline-end chevron (mirrors in RTL). Defaults to true when pressable. */
  chevron?: boolean;
}

export function ListRow({
  title,
  subtitle,
  leading,
  trailing,
  chevron,
  onPress,
  card,
  className,
  ...aria
}: ListRowProps) {
  const showChevron = chevron ?? Boolean(onPress);
  return (
    <RowShell
      onPress={onPress}
      className={cx(card && 'sg-row--card', className)}
      aria-label={aria['aria-label']}
    >
      {leading}
      <span className="sg-row__body">
        <span className="sg-row__title sg-t-body-strong">{title}</span>
        {subtitle ? <span className="sg-row__subtitle sg-t-caption">{subtitle}</span> : null}
      </span>
      {trailing || showChevron ? (
        <span className="sg-row__trail sg-row__trail--inline">
          {trailing}
          {showChevron ? <ChevronIcon direction="end" size={20} className="sg-row__chevron" /> : null}
        </span>
      ) : null}
    </RowShell>
  );
}
ListRow.displayName = 'ListRow';

/* ───────── PriceRow ───────── */

export interface PriceRowProps extends RowBaseProps {
  /** Instrument name, e.g. "طلای ۱۸ عیار". */
  title: ReactNode;
  subtitle?: ReactNode;
  /** Pre-formatted price. Rendered LTR-isolated. */
  price: string;
  /** Unit shown after the price (e.g. "تومان"). */
  unit?: ReactNode;
  change?: Pick<PriceChangeProps, 'value' | 'direction' | 'srLabel'>;
  leading?: ReactNode;
}

export function PriceRow({
  title,
  subtitle,
  price,
  unit,
  change,
  leading,
  onPress,
  card,
  className,
  ...aria
}: PriceRowProps) {
  return (
    <RowShell
      onPress={onPress}
      className={cx(card && 'sg-row--card', className)}
      aria-label={aria['aria-label']}
    >
      {leading}
      <span className="sg-row__body">
        <span className="sg-row__title sg-t-body-strong">{title}</span>
        {subtitle ? <span className="sg-row__subtitle sg-t-caption">{subtitle}</span> : null}
      </span>
      <span className="sg-row__trail">
        <span className="sg-row__value sg-t-amount-md">
          <bdi dir="ltr">{price}</bdi>
          {unit ? <span className="sg-t-caption"> {unit}</span> : null}
        </span>
        {change ? <PriceChange {...change} /> : null}
      </span>
    </RowShell>
  );
}
PriceRow.displayName = 'PriceRow';

/* ───────── TransactionRow ───────── */

export type TransactionKind = 'buy' | 'sell' | 'deposit' | 'withdraw';

const KIND_TONE: Record<TransactionKind, IconCircleTone> = {
  buy: 'gold',
  sell: 'neutral',
  deposit: 'success',
  withdraw: 'danger',
};

export interface TransactionRowProps extends RowBaseProps {
  kind: TransactionKind;
  /** Icon rendered inside the leading circle. */
  icon: ReactNode;
  title: ReactNode;
  /** Date/time or reference. */
  subtitle?: ReactNode;
  /** Pre-formatted amount, e.g. "+۲٫۵ گرم". Rendered LTR-isolated. */
  amount: string;
  /** Colours the amount; defaults from `kind` (deposit/buy = up, sell/withdraw = down). */
  amountTone?: 'up' | 'down' | 'neutral';
  status?: Pick<StatusBadgeProps, 'tone'> & { label: ReactNode };
}

const KIND_AMOUNT_TONE: Record<TransactionKind, 'up' | 'down'> = {
  buy: 'up',
  deposit: 'up',
  sell: 'down',
  withdraw: 'down',
};

export function TransactionRow({
  kind,
  icon,
  title,
  subtitle,
  amount,
  amountTone,
  status,
  onPress,
  card,
  className,
  ...aria
}: TransactionRowProps) {
  const tone = amountTone ?? KIND_AMOUNT_TONE[kind];
  return (
    <RowShell
      onPress={onPress}
      className={cx(card && 'sg-row--card', className)}
      aria-label={aria['aria-label']}
    >
      <IconCircle tone={KIND_TONE[kind]}>{icon}</IconCircle>
      <span className="sg-row__body">
        <span className="sg-row__title sg-t-body-strong">{title}</span>
        {subtitle ? <span className="sg-row__subtitle sg-t-caption">{subtitle}</span> : null}
      </span>
      <span className="sg-row__trail">
        <span
          className={cx(
            'sg-row__value',
            'sg-t-body-strong',
            tone === 'up' && 'sg-row__value--up',
            tone === 'down' && 'sg-row__value--down',
          )}
        >
          <bdi dir="ltr">{amount}</bdi>
        </span>
        {status ? (
          <StatusBadge tone={status.tone ?? 'neutral'}>{status.label}</StatusBadge>
        ) : null}
      </span>
    </RowShell>
  );
}
TransactionRow.displayName = 'TransactionRow';

/* ───────── SummaryRow ───────── */

export interface SummaryRowProps {
  label: ReactNode;
  value: ReactNode;
  /** Bold, larger value (totals). */
  strong?: boolean;
  /** Bottom hairline. */
  divider?: boolean;
  className?: string;
}

export function SummaryRow({ label, value, strong = false, divider = false, className }: SummaryRowProps) {
  return (
    <div
      className={cx(
        'sg-summary-row',
        divider && 'sg-summary-row--divider',
        strong && 'sg-summary-row--strong',
        className,
      )}
    >
      <span className="sg-summary-row__label sg-t-body">{label}</span>
      <span className="sg-summary-row__value sg-t-body-strong">{value}</span>
    </div>
  );
}
SummaryRow.displayName = 'SummaryRow';

/** Container that draws hairlines between rows and rounds the corners. */
export function RowList({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('sg-list', className)}>{children}</div>;
}
RowList.displayName = 'RowList';
