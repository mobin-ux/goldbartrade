import type { ReactNode } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { ChevronIcon, TriangleIcon } from '../icons.js';
import { useChangeFlash } from '../motion.js';
import { cx } from '../utils.js';

/* ───────── NoticeRow: one-line status link (e.g. "deposit under review") ───────── */

export interface NoticeRowProps {
  tone?: 'warning' | 'success' | 'danger' | 'info';
  children: ReactNode;
  onPress?: () => void;
  className?: string;
}

export function NoticeRow({ tone = 'warning', children, onPress, className }: NoticeRowProps) {
  return (
    <AriaButton
      className={cx('sg-notice-row', 'sg-focusable', className)}
      {...(onPress ? { onPress } : {})}
    >
      <span
        className={cx('sg-notice-row__dot', `sg-notice-row__dot--${tone}`)}
        aria-hidden="true"
      />
      <span className="sg-notice-row__text">{children}</span>
      <ChevronIcon direction="end" size={16} className="sg-notice-row__chevron" />
    </AriaButton>
  );
}
NoticeRow.displayName = 'NoticeRow';

/* ───────── CashStrip: cash wallet label with pill actions ───────── */

export interface CashStripAction {
  id: string;
  label: string;
  icon: ReactNode;
  onPress: () => void;
}

export function CashStrip({
  label,
  icon,
  actions,
  className,
}: {
  label: string;
  icon: ReactNode;
  actions: readonly CashStripAction[];
  className?: string;
}) {
  return (
    <section aria-label={label} className={cx('sg-cash-strip', className)}>
      <span className="sg-cash-strip__label">
        {icon}
        <span>{label}</span>
      </span>
      {actions.map((a) => (
        <AriaButton key={a.id} className="sg-cash-strip__pill sg-focusable" onPress={a.onPress}>
          <span className="sg-cash-strip__pill-icon">{a.icon}</span>
          <span className="sg-cash-strip__pill-label">{a.label}</span>
        </AriaButton>
      ))}
    </section>
  );
}
CashStrip.displayName = 'CashStrip';

/* ───────── SectionHeader: 15px/800 heading with an optional live stamp ───────── */

export function SectionHeader({
  title,
  live,
  action,
  titleId,
  className,
}: {
  title: ReactNode;
  /** Id of the heading, for a group it names. */
  titleId?: string;
  /** e.g. "به‌روز ۱۹:۵۹" — shown with the green live dot. */
  live?: ReactNode;
  /** A gold text link at the end ("افزودن حساب ›"). */
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('sg-section-header', className)}>
      <h2 {...(titleId ? { id: titleId } : {})} className="sg-section-header__title">
        {title}
      </h2>
      {live ? (
        <span className="sg-section-header__live">
          <span className="sg-section-header__live-dot" aria-hidden="true" />
          <span>{live}</span>
        </span>
      ) : null}
      {action}
    </div>
  );
}
SectionHeader.displayName = 'SectionHeader';

/* ───────── PriceTile: instrument price card (home grid) ───────── */

export interface PriceTileProps {
  icon: ReactNode;
  name: ReactNode;
  /** Pre-formatted price; null when there is none ("—"). */
  price: string | null;
  /** e.g. "تومان، هر گرم". */
  unit: ReactNode;
  /** Pre-formatted change, e.g. "+۰٫۸۲٪"; omitted when there is no 24h reference. */
  change?: { direction: 'up' | 'down'; value: string } | null;
  /**
   * Says why the price is not live ("در حال به‌روزرسانی"). Takes the line of the unit and the
   * change, so the tile keeps its size.
   */
  status?: string | undefined;
  onPress?: (() => void) | undefined;
  className?: string;
}

export function PriceTile({
  icon,
  name,
  price,
  unit,
  change,
  status,
  onPress,
  className,
}: PriceTileProps) {
  const flash = useChangeFlash(price);
  return (
    <AriaButton
      className={cx('sg-price-tile', 'sg-focusable', className)}
      {...(onPress ? { onPress } : { isDisabled: true })}
    >
      <span className="sg-price-tile__name">
        {icon}
        <span className="sg-price-tile__name-text">{name}</span>
      </span>
      <span className="sg-price-tile__body">
        <span className="sg-price-tile__price" {...(flash ? { 'data-flash': flash } : {})}>{price ?? '—'}</span>
        <span className="sg-price-tile__meta">
          {status ? (
            <span className="sg-price-tile__status">{status}</span>
          ) : (
            <span className="sg-price-tile__unit">{unit}</span>
          )}
          {change && !status ? (
            <span className="sg-price-tile__changes">
              <span
                className={cx(
                  'sg-price-tile__change',
                  `sg-price-tile__change--${change.direction}`,
                )}
              >
                <TriangleIcon direction={change.direction} />
                <span dir="ltr">{change.value}</span>
              </span>
            </span>
          ) : null}
        </span>
      </span>
    </AriaButton>
  );
}
PriceTile.displayName = 'PriceTile';
