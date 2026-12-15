import type { ReactNode } from 'react';
import { EyeIcon, EyeOffIcon } from '../icons.js';
import { cx } from '../utils.js';
import { IconButton } from './Navigation.js';

export interface PortfolioRow {
  id: string;
  label: ReactNode;
  /** 18px icon tinted by `tone`. */
  icon: ReactNode;
  tone: 'cash' | 'gold';
  /** Pre-formatted value (Persian digits). */
  value: string;
  unit: ReactNode;
}

export interface PortfolioCardProps {
  title: ReactNode;
  /** Pre-formatted total, e.g. "۶۹۵٬۰۲۰٬۰۰۰". */
  total: string;
  unit: ReactNode;
  /** Prefix the total with ≈ (an estimate at current prices). */
  approximate?: boolean;
  /** A line under the total (HomeNew.dc.html: "after your first deposit…"). */
  note?: ReactNode;
  rows?: readonly PortfolioRow[];
  /** Masks every figure with •••••• . */
  hidden?: boolean;
  onToggleHidden?: () => void;
  /** Toggle button names: `[hide, show]`. */
  toggleLabels?: readonly [string, string];
  /** Accessible name of a masked figure. */
  hiddenLabel?: string;
  className?: string;
}

function Masked({ label, size }: { label: string; size: 'lg' | 'md' }) {
  return (
    <span
      role="img"
      aria-label={label}
      className={cx('sg-portfolio__masked', `sg-portfolio__masked--${size}`)}
    >
      ••••••
    </span>
  );
}

/** Dark hero card summarising cash, gold and coins (home board). */
export function PortfolioCard({
  title,
  total,
  unit,
  approximate = false,
  note,
  rows = [],
  hidden = false,
  onToggleHidden,
  toggleLabels = ['Hide balances', 'Show balances'],
  hiddenLabel = 'Hidden',
  className,
}: PortfolioCardProps) {
  return (
    <section
      aria-label={typeof title === 'string' ? title : undefined}
      className={cx('sg-portfolio', className)}
    >
      <div className="sg-portfolio__head">
        <div className="sg-portfolio__head-start">
          <span className="sg-portfolio__title">{title}</span>
          {onToggleHidden ? (
            <IconButton
              className="sg-portfolio__toggle"
              aria-label={hidden ? toggleLabels[1] : toggleLabels[0]}
              onPress={onToggleHidden}
              icon={hidden ? <EyeOffIcon size={20} /> : <EyeIcon size={20} />}
            />
          ) : null}
        </div>
      </div>
      <div className="sg-portfolio__total">
        {hidden ? (
          <Masked label={hiddenLabel} size="lg" />
        ) : (
          <span className="sg-portfolio__figure">
            {approximate ? <span className="sg-portfolio__approx">≈</span> : null}
            <span className="sg-portfolio__total-value">{total}</span>
            <span className="sg-portfolio__unit">{unit}</span>
          </span>
        )}
        {note ? <p className="sg-portfolio__note">{note}</p> : null}
      </div>
      {rows.length > 0 ? (
        <div className="sg-portfolio__rows">
          {rows.map((row) => (
            <div key={row.id} className="sg-portfolio__row">
              <span
                className={cx('sg-portfolio__row-label', `sg-portfolio__row-label--${row.tone}`)}
              >
                {row.icon}
                <span>{row.label}</span>
              </span>
              {hidden ? (
                <Masked label={hiddenLabel} size="md" />
              ) : (
                <span className="sg-portfolio__figure">
                  <span className="sg-portfolio__row-value">{row.value}</span>
                  <span className="sg-portfolio__unit">{row.unit}</span>
                </span>
              )}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
PortfolioCard.displayName = 'PortfolioCard';
