import type { ReactNode } from 'react';
import { cx } from '../utils.js';
import { PriceChange, type PriceChangeProps } from './PriceChange.js';

export interface PortfolioTile {
  id: string;
  label: ReactNode;
  /** Pre-formatted value (LTR-isolated). */
  value: string;
  unit?: ReactNode;
  tone?: 'gold' | 'cash';
}

export interface PortfolioCardProps {
  title: ReactNode;
  /** Pre-formatted total, e.g. "۱۲٬۴۵۰٬۰۰۰". */
  total: string;
  unit?: ReactNode;
  change?: Pick<PriceChangeProps, 'value' | 'direction' | 'srLabel'>;
  tiles?: readonly PortfolioTile[];
  /** Slot for HomeActionButtons / Buttons under the tiles. */
  actions?: ReactNode;
  /** Slot at the inline-end of the header (e.g. visibility toggle). */
  headerEnd?: ReactNode;
  className?: string;
}

/** Dark hero card summarising the customer's gold + cash holdings. */
export function PortfolioCard({
  title,
  total,
  unit,
  change,
  tiles,
  actions,
  headerEnd,
  className,
}: PortfolioCardProps) {
  return (
    <section className={cx('sg-portfolio', className)}>
      <div className="sg-portfolio__head">
        <span className="sg-portfolio__title sg-t-label">{title}</span>
        {headerEnd}
      </div>
      <div>
        <div className="sg-portfolio__total">
          <span className="sg-t-amount-lg">
            <bdi dir="ltr">{total}</bdi>
          </span>
          {unit ? <span className="sg-portfolio__unit sg-t-body">{unit}</span> : null}
        </div>
        {change ? <PriceChange {...change} onDark /> : null}
      </div>
      {tiles && tiles.length > 0 ? (
        <div className="sg-portfolio__tiles">
          {tiles.map((tile) => (
            <div
              key={tile.id}
              className={cx('sg-portfolio__tile', tile.tone && `sg-portfolio__tile--${tile.tone}`)}
            >
              <span className="sg-portfolio__tile-label sg-t-caption">
                <span className="sg-portfolio__tile-dot" aria-hidden="true" />
                {tile.label}
              </span>
              <span className="sg-t-amount-md">
                <bdi dir="ltr">{tile.value}</bdi>
                {tile.unit ? <span className="sg-t-caption"> {tile.unit}</span> : null}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      {actions ? <div className="sg-portfolio__actions">{actions}</div> : null}
    </section>
  );
}
PortfolioCard.displayName = 'PortfolioCard';
