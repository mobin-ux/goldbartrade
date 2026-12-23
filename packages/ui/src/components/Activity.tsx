import type { ReactNode } from 'react';
import { Button as AriaButton, Radio, RadioGroup } from 'react-aria-components';
import { ChevronIcon } from '../icons.js';
import { cx } from '../utils.js';

/* Lists, status words, detail cards and the asset blocks of Wallet / Transactions / Tx*.dc.html. */

export type StatusWordTone = 'warning' | 'danger' | 'success' | 'neutral';

/** A 6px dot and a 12px/600 word, coloured by tone ("در حال بررسی", "ناموفق"). */
export function StatusWord({ tone, children }: { tone: StatusWordTone; children: ReactNode }) {
  return (
    <span className={cx('sg-status-word', `sg-status-word--${tone}`)}>
      <span className="sg-status-word__dot" aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}
StatusWord.displayName = 'StatusWord';

/** A figure with its unit on one baseline (`۶٫۲۰۰ گرم`). */
export function Amount({
  value,
  unit,
  size = 'md',
  tone = 'primary',
  ltr = false,
  approximate = false,
  className,
}: {
  value: ReactNode;
  unit?: ReactNode;
  /** sm 14/24 600 (compact rows) · md 17/26 700 (rows) · lg 26/36 800 (card) · xl 32/44 800 (totals, hero). */
  size?: 'sm' | 'md' | 'lg' | 'xl';
  tone?: 'primary' | 'muted';
  /** Signed figures are written left-to-right (`+۰٫۴۰۰`, `–۵٬۰۰۰٬۰۰۰`). */
  ltr?: boolean;
  /** A leading "≈" for estimates. */
  approximate?: boolean;
  className?: string;
}) {
  return (
    <span className={cx('sg-figure', className)}>
      {approximate ? <span className="sg-figure__approx">≈</span> : null}
      <span
        className={cx('sg-figure__value', `sg-figure__value--${size}`, `sg-figure__value--${tone}`)}
        {...(ltr ? { dir: 'ltr' } : {})}
      >
        {value}
      </span>
      {unit ? <span className="sg-figure__unit">{unit}</span> : null}
    </span>
  );
}
Amount.displayName = 'Amount';

/* ───────── ItemList / ItemRow ───────── */

export function ItemList({
  variant = 'divided',
  className,
  children,
}: {
  /**
   * divided: 1px gaps between rows (Transactions). inset: rules start after the icon (Wallet).
   * sheet: no card, 64px rows (the trade menu sheet).
   */
  variant?: 'divided' | 'inset' | 'sheet';
  className?: string;
  children: ReactNode;
}) {
  return <div className={cx('sg-item-list', `sg-item-list--${variant}`, className)}>{children}</div>;
}
ItemList.displayName = 'ItemList';

export interface ItemRowProps {
  icon: ReactNode;
  /**
   * gold: gold tile (trades, holdings). cash: page-tinted tile with the cash colour (deposit / withdraw).
   * neutral: page-tinted tile with the primary icon colour.
   */
  iconTone: 'gold' | 'cash' | 'neutral';
  title: ReactNode;
  /** Second line: time and a status word. */
  meta?: ReactNode;
  /** Third line, 12px tertiary. */
  note?: ReactNode;
  /** Trailing figure (an `<Amount>`). */
  value?: ReactNode;
  /** Under the figure, 12px tertiary. */
  secondary?: ReactNode;
  chevron?: boolean;
  onPress?: () => void;
  'aria-label'?: string;
}

export function ItemRow({
  icon,
  iconTone,
  title,
  meta,
  note,
  value,
  secondary,
  chevron = false,
  onPress,
  ...aria
}: ItemRowProps) {
  // Beside a figure the note would be squeezed into a narrow column: it gets the line under both.
  const wideNote = Boolean(note) && value !== undefined && !chevron;
  const noteLine = note ? <span className="sg-item-row__note">{note}</span> : null;
  const body = (
    <>
      <span className={cx('sg-item-row__tile', `sg-item-row__tile--${iconTone}`)}>{icon}</span>
      <span className={cx('sg-item-row__body', wideNote && 'sg-item-row__body--wide-note')}>
        <span className="sg-item-row__text">
          <span className="sg-item-row__title">{title}</span>
          {meta ? <span className="sg-item-row__meta">{meta}</span> : null}
          {wideNote ? null : noteLine}
        </span>
        <span className="sg-item-row__trailing">
          {value !== undefined || secondary ? (
            <span className="sg-item-row__figures">
              {value}
              {secondary ? <span className="sg-item-row__secondary">{secondary}</span> : null}
            </span>
          ) : null}
          {chevron ? <ChevronIcon direction="end" size={18} className="sg-item-row__chevron" /> : null}
        </span>
        {wideNote ? noteLine : null}
      </span>
    </>
  );
  if (!onPress) return <div className="sg-item-row">{body}</div>;
  return (
    <AriaButton
      className="sg-item-row sg-item-row--pressable sg-focusable"
      onPress={onPress}
      {...(aria['aria-label'] ? { 'aria-label': aria['aria-label'] } : {})}
    >
      {body}
    </AriaButton>
  );
}
ItemRow.displayName = 'ItemRow';

/** A day of rows under its 13px heading ("امروز", "۲۳ آبان"). */
export function ItemGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="sg-item-group">
      <h2 className="sg-item-group__title">{title}</h2>
      {children}
    </section>
  );
}
ItemGroup.displayName = 'ItemGroup';

/* ───────── FilterChips: one-choice pill row that scrolls sideways ───────── */

export function FilterChips({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: readonly { id: string; label: ReactNode }[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onChange={onChange}
      orientation="horizontal"
      className={cx('sg-filter-chips', className)}
    >
      {options.map((o) => (
        <Radio key={o.id} value={o.id} className="sg-filter-chip">
          <span className="sg-filter-chip__label">{o.label}</span>
        </Radio>
      ))}
    </RadioGroup>
  );
}
FilterChips.displayName = 'FilterChips';

/* ───────── Detail screens (TxDetail family) ───────── */

function StatusGlyph({ tone }: { tone: 'success' | 'danger' | 'warning' }) {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className="sg-icon"
    >
      <circle cx="12" cy="12" r="9" />
      {tone === 'success' ? (
        <path d="m8 12.5 3 3 5-6" />
      ) : (
        <>
          <path d="M12 7.5v5.5" />
          <path d="M12 16.4v.2" />
        </>
      )}
    </svg>
  );
}

export function DetailHero({
  status,
  title,
  amount,
}: {
  status?: { tone: 'success' | 'danger' | 'warning'; label: ReactNode } | null;
  title: ReactNode;
  /** An `<Amount size="xl">`. */
  amount: ReactNode;
}) {
  return (
    <div className="sg-detail-hero">
      {status ? (
        <span className={cx('sg-detail-hero__status', `sg-detail-hero__status--${status.tone}`)}>
          <StatusGlyph tone={status.tone} />
          <span>{status.label}</span>
        </span>
      ) : null}
      <h1 className="sg-detail-hero__title">{title}</h1>
      {amount}
    </div>
  );
}
DetailHero.displayName = 'DetailHero';

export function DetailCard({ children }: { children: ReactNode }) {
  return <div className="sg-detail-card">{children}</div>;
}
DetailCard.displayName = 'DetailCard';

export function DetailRow({ label, ltr = false, children }: { label: ReactNode; ltr?: boolean; children: ReactNode }) {
  return (
    <div className="sg-detail-row">
      <span className="sg-detail-row__label">{label}</span>
      <span className="sg-detail-row__value" {...(ltr ? { dir: 'ltr' } : {})}>
        {children}
      </span>
    </div>
  );
}
DetailRow.displayName = 'DetailRow';

/** The card's last row: a code written left-to-right and a copy button. */
export function DetailCodeRow({
  label,
  code,
  copyLabel,
  onCopy,
}: {
  label: ReactNode;
  code: string;
  copyLabel: string;
  onCopy: () => void;
}) {
  return (
    <div className="sg-detail-row sg-detail-row--code">
      <span className="sg-detail-row__label">{label}</span>
      <span className="sg-detail-row__code">
        <span className="sg-detail-row__value" dir="ltr">
          {code}
        </span>
        <AriaButton className="sg-detail-row__copy sg-focusable" aria-label={copyLabel} onPress={onCopy}>
          <svg
            width={24}
            height={24}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
            className="sg-icon"
          >
            <rect x="8" y="8" width="12" height="12" rx="2" />
            <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
          </svg>
        </AriaButton>
      </span>
    </div>
  );
}
DetailCodeRow.displayName = 'DetailCodeRow';

/** Boxed message without a border (TxFailed): 20px icon, 14px text in the tone colour. */
export function InlineNotice({ tone, children }: { tone: 'danger' | 'warning'; children: ReactNode }) {
  return (
    <div role="alert" className={cx('sg-inline-notice', `sg-inline-notice--${tone}`)}>
      <svg
        width={20}
        height={20}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        className="sg-icon sg-inline-notice__icon"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v5.5" />
        <path d="M12 16.4v.2" />
      </svg>
      <div className="sg-inline-notice__body">
        <span className="sg-inline-notice__text">{children}</span>
      </div>
    </div>
  );
}
InlineNotice.displayName = 'InlineNotice';

/** Sticky bottom bar for a screen's actions (bg-page, 12/16/20 padding; 4px between buttons, or 8). */
export function ScreenFooter({ gap = 4, children }: { gap?: 4 | 8; children: ReactNode }) {
  return <div className={cx('sg-screen-footer', gap === 8 && 'sg-screen-footer--gap-8')}>{children}</div>;
}
ScreenFooter.displayName = 'ScreenFooter';

/** The boards' dark confirmation toast (fixed, 96px above the bottom). */
export function FlashToast({ children }: { children: ReactNode }) {
  return (
    <div role="status" aria-live="polite" className="sg-flash-toast">
      <svg
        width={18}
        height={18}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        className="sg-icon"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="m8 12.5 3 3 5-6" />
      </svg>
      <span>{children}</span>
    </div>
  );
}
FlashToast.displayName = 'FlashToast';

/* ───────── Assets screen blocks (Wallet.dc.html) ───────── */

export interface AssetMixPart {
  id: string;
  label: string;
  /** Pre-formatted, e.g. "۴۱٪". */
  percentText: string;
  /** Bar share, 0–100 (the last part takes the remainder). */
  percent: number;
  tone: 'cash' | 'gold';
}

/** Total value, then the cash / metal composition bar and legend. */
export function AssetTotal({
  label,
  total,
  unit,
  mixLabel,
  parts,
}: {
  label: string;
  total: ReactNode;
  unit: ReactNode;
  /** Spoken description of the bar. */
  mixLabel: string;
  parts: readonly AssetMixPart[] | null;
}) {
  return (
    <section aria-label={label} className="sg-asset-total">
      <span className="sg-asset-total__label">{label}</span>
      <Amount value={total} unit={unit} size="xl" approximate />
      {parts && parts.length > 0 ? (
        <div role="img" aria-label={mixLabel} className="sg-asset-mix">
          <div aria-hidden="true" className="sg-asset-mix__bar">
            {parts.map((p, i) => (
              <span
                key={p.id}
                className={cx('sg-asset-mix__part', `sg-asset-mix__part--${p.tone}`)}
                style={i === parts.length - 1 ? { flex: 1 } : { inlineSize: `${p.percent}%` }}
              />
            ))}
          </div>
          <div className="sg-asset-mix__legend">
            {parts.map((p) => (
              <span key={p.id} className="sg-asset-mix__item">
                <span className={cx('sg-asset-mix__swatch', `sg-asset-mix__part--${p.tone}`)} />
                <span className="sg-asset-mix__name">{p.label}</span>
                <span className="sg-asset-mix__pct">{p.percentText}</span>
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
AssetTotal.displayName = 'AssetTotal';

export interface CashCardRow {
  id: string;
  tone: 'warning' | 'neutral';
  label: ReactNode;
  amount: ReactNode;
  onPress?: () => void;
}

/** Cash wallet card: available balance, money in flight, deposit / withdraw. */
export function CashCard({
  title,
  icon,
  link,
  availableLabel,
  amount,
  unit,
  rows,
  note,
  actions,
}: {
  title: string;
  icon: ReactNode;
  link?: { label: string; onPress: () => void };
  availableLabel: ReactNode;
  amount: ReactNode;
  unit: ReactNode;
  rows: readonly CashCardRow[];
  note?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <section aria-label={title} className="sg-cash-card">
      <div className="sg-cash-card__head">
        <span className="sg-cash-card__title">
          {icon}
          <span>{title}</span>
        </span>
        {link ? (
          <AriaButton className="sg-cash-card__link sg-focusable" onPress={link.onPress}>
            {link.label}
          </AriaButton>
        ) : null}
      </div>
      <div className="sg-cash-card__balance">
        <span className="sg-cash-card__caption">{availableLabel}</span>
        <Amount value={amount} unit={unit} size="lg" />
      </div>
      {rows.length > 0 ? (
        <div className="sg-cash-card__rows">
          {rows.map((r) => (
            <AriaButton
              key={r.id}
              className="sg-cash-card__row sg-focusable"
              {...(r.onPress ? { onPress: r.onPress } : {})}
            >
              <StatusWord tone={r.tone}>{r.label}</StatusWord>
              <span className="sg-cash-card__row-end">
                <span className="sg-cash-card__row-amount">{r.amount}</span>
                <ChevronIcon direction="end" size={16} className="sg-cash-card__chevron" />
              </span>
            </AriaButton>
          ))}
        </div>
      ) : null}
      {rows.length > 0 && note ? <p className="sg-cash-card__note">{note}</p> : null}
      <div className="sg-cash-card__actions">{actions}</div>
    </section>
  );
}
CashCard.displayName = 'CashCard';
