import { useRef, type ChangeEvent, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Button as AriaButton, Dialog as AriaDialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import {
  AlertCircleIcon,
  ClearIcon,
  CloseIcon,
  InfoIcon,
  MinusIcon,
  PlusIcon,
  SwapIcon,
  WarningIcon,
} from '../icons.js';
import { useChangeFlash, useSheetDrag } from '../motion.js';
import { cx } from '../utils.js';
import { sanitizeAmount } from './AmountInput.js';

/* ───────── Side switch (SegmentedControl tone="trade", BuyGold.dc.html) ───────── */

export type TradeSideValue = 'buy' | 'sell';

export interface TradeSideSwitchProps {
  value: TradeSideValue;
  onChange: (side: TradeSideValue) => void;
  'aria-label': string;
  'aria-describedby'?: string;
  buy: { label: ReactNode; icon: ReactNode };
  sell: { label: ReactNode; icon: ReactNode };
}

/** Buy / sell radio group with a sliding thumb: gold for buy, dark for sell. */
export function TradeSideSwitch({ value, onChange, buy, sell, ...aria }: TradeSideSwitchProps) {
  const groupRef = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    let to: TradeSideValue | null = null;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'End') to = 'sell';
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'Home') to = 'buy';
    if (!to) return;
    e.preventDefault();
    if (to !== value) onChange(to);
    groupRef.current?.querySelector<HTMLButtonElement>(`[data-side="${to}"]`)?.focus();
  };
  const option = (side: TradeSideValue, o: { label: ReactNode; icon: ReactNode }) => (
    <button
      type="button"
      role="radio"
      data-side={side}
      aria-checked={value === side}
      tabIndex={value === side ? 0 : -1}
      onClick={() => value !== side && onChange(side)}
      onKeyDown={onKeyDown}
      className="sg-trade-side__option"
    >
      {o.icon}
      <span>{o.label}</span>
    </button>
  );
  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={aria['aria-label']}
      {...(aria['aria-describedby'] ? { 'aria-describedby': aria['aria-describedby'] } : {})}
      className="sg-trade-side"
      data-value={value}
    >
      <span aria-hidden="true" className="sg-trade-side__thumb" />
      {option('buy', buy)}
      {option('sell', sell)}
    </div>
  );
}
TradeSideSwitch.displayName = 'TradeSideSwitch';

/** "تومان می‌پردازید ‹ طلا می‌گیرید" under the side switch. */
export function TradeFlowHint({
  id,
  from,
  to,
}: {
  id?: string;
  from: { icon: ReactNode; label: ReactNode };
  to: { icon: ReactNode; label: ReactNode };
}) {
  return (
    <p id={id} aria-live="polite" className="sg-trade-hint">
      <span className="sg-trade-hint__from">
        {from.icon}
        <span>{from.label}</span>
      </span>
      <svg
        width={16}
        height={16}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        className="sg-icon sg-trade-hint__arrow"
      >
        <path d="m14.5 6-6 6 6 6" />
      </svg>
      <span className="sg-trade-hint__to">
        {to.icon}
        <span>{to.label}</span>
      </span>
    </p>
  );
}
TradeFlowHint.displayName = 'TradeFlowHint';

/* ───────── Rate tile ───────── */

export interface RateTileProps {
  icon: ReactNode;
  label: ReactNode;
  value: ReactNode;
  unit: ReactNode;
  /** `LiveMark`, `QuoteTimer` or a short time. */
  trailing?: ReactNode;
  /** panel: top of the order panel (square corners). sheet: inside the confirm sheet. closed: TradeClosed. */
  variant?: 'panel' | 'sheet' | 'closed';
}

/** Dark price tile: icon, "قیمت خرید هر گرم", the price. */
export function RateTile({ icon, label, value, unit, trailing, variant = 'panel' }: RateTileProps) {
  const flash = useChangeFlash(typeof value === 'string' ? value : null);
  return (
    <div className={cx('sg-rate-tile', `sg-rate-tile--${variant}`)}>
      <span className="sg-rate-tile__icon">{icon}</span>
      <span className="sg-rate-tile__text">
        <span className="sg-rate-tile__label">{label}</span>
        <span className="sg-rate-tile__figure">
          <span className="sg-rate-tile__value" {...(flash ? { 'data-flash': flash } : {})}>{value}</span>
          <span className="sg-rate-tile__unit">{unit}</span>
        </span>
      </span>
      {trailing}
    </div>
  );
}
RateTile.displayName = 'RateTile';

export function LiveMark({ label }: { label: ReactNode }) {
  return (
    <span className="sg-live-mark">
      <span className="sg-live-mark__dot" />
      <span className="sg-live-mark__label">{label}</span>
    </span>
  );
}
LiveMark.displayName = 'LiveMark';

const RING_R = 7;
const RING_C = 2 * Math.PI * RING_R;

/** "۲۴ ثانیه" with a ring that empties as the locked price runs out (geometry only, no money). */
export function QuoteTimer({
  secondsLeft,
  totalSeconds,
  text,
  'aria-label': ariaLabel,
}: {
  secondsLeft: number;
  totalSeconds: number;
  text: ReactNode;
  'aria-label': string;
}) {
  const share = totalSeconds > 0 ? Math.max(0, Math.min(1, secondsLeft / totalSeconds)) : 0;
  return (
    <span role="timer" aria-label={ariaLabel} className="sg-quote-timer">
      <svg width={18} height={18} viewBox="0 0 18 18" aria-hidden="true" focusable="false" className="sg-quote-timer__ring">
        <circle cx="9" cy="9" r={RING_R} fill="none" stroke="var(--hero-border)" strokeWidth={2} />
        <circle
          cx="9"
          cy="9"
          r={RING_R}
          fill="none"
          stroke="var(--hero-gold)"
          strokeWidth={2}
          strokeLinecap="round"
          className="sg-quote-timer__progress"
          style={{ strokeDasharray: RING_C.toFixed(2), strokeDashoffset: (RING_C * (1 - share)).toFixed(2) }}
        />
      </svg>
      <span className="sg-quote-timer__text">{text}</span>
    </span>
  );
}
QuoteTimer.displayName = 'QuoteTimer';

/* ───────── Order panel ───────── */

export function TradePanel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="sg-trade-panel">
      {children}
    </section>
  );
}
TradePanel.displayName = 'TradePanel';

export function TradePanelBody({ children }: { children: ReactNode }) {
  return <div className="sg-trade-panel__body">{children}</div>;
}
TradePanelBody.displayName = 'TradePanelBody';

/** "موجودی: ۲۸۶٬۴۰۵٬۸۰۰ تومان [همه]" — fills the input with everything available. */
export function AvailableButton({
  label,
  value,
  unit,
  action,
  'aria-label': ariaLabel,
  onPress,
}: {
  label: ReactNode;
  value: ReactNode;
  unit: ReactNode;
  action: ReactNode;
  'aria-label': string;
  onPress: () => void;
}) {
  return (
    <button type="button" aria-label={ariaLabel} onClick={onPress} className="sg-avail">
      {label}
      <b className="sg-avail__value">{value}</b>
      {unit}
      <span className="sg-avail__action">{action}</span>
    </button>
  );
}
AvailableButton.displayName = 'AvailableButton';

/** Tells the stylesheet how long the shown amount is, so a long one shrinks instead of being cut off. */
export function fitChars(shown: string): CSSProperties {
  return { '--_chars': Math.max(1, shown.length) } as CSSProperties;
}

/** Groups an ASCII amount for display with Persian digits: "1234.5" → "۱٬۲۳۴٫۵". */
export function formatAmountDisplay(raw: string): string {
  if (raw === '') return '';
  const [whole = '', fraction] = raw.split('.');
  const grouped = (whole === '' ? '0' : whole).replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  const text = fraction === undefined ? grouped : `${grouped}٫${fraction}`;
  return text.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!);
}

const isAmountChar = (ch: string) => /[0-9۰-۹٠-٩٫.]/.test(ch);

/**
 * Typing into a grouped amount box (`۱٬۲۳۴٫۵`): keeps the raw ASCII value, caps the whole part
 * (8 digits with decimals, 12 without) and puts the caret back after the same digit.
 */
export function useAmountTyping(maxDecimals: number, onChange: (raw: string) => void) {
  const inputRef = useRef<HTMLInputElement>(null);
  const onInput = (e: ChangeEvent<HTMLInputElement>) => {
    const el = e.target;
    const caret = el.selectionStart ?? el.value.length;
    const before = [...el.value.slice(0, caret)].filter(isAmountChar).length;
    let next = sanitizeAmount(el.value, maxDecimals);
    const [whole = '', fraction] = next.split('.');
    next = maxDecimals > 0 ? `${whole.slice(0, 8)}${fraction === undefined ? '' : `.${fraction}`}` : whole.slice(0, 12);
    onChange(next);
    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input || document.activeElement !== input) return;
      let seen = 0;
      let i = 0;
      while (i < input.value.length && seen < before) {
        if (isAmountChar(input.value[i]!)) seen += 1;
        i += 1;
      }
      input.setSelectionRange(i, i);
    });
  };
  return { inputRef, onInput };
}

export interface AmountFieldProps {
  id: string;
  label: ReactNode;
  available?: ReactNode;
  /** Raw value: ASCII digits and at most one `.`. */
  value: string;
  onChange: (raw: string) => void;
  /** Digits allowed after the decimal point (0 for Toman, 3 for grams). */
  maxDecimals: number;
  unitLabel: ReactNode;
  unitAriaLabel: string;
  onToggleUnit: () => void;
  clearLabel: string;
  /** "۱۰ میلیون تومان" under the box. */
  words?: ReactNode;
  wordsId: string;
  helpId: string;
  invalid?: boolean;
  /** Presets and the error line. */
  children?: ReactNode;
}

/** The large amount box of the gold form: digits, clear, unit switch. */
export function AmountField({
  id,
  label,
  available,
  value,
  onChange,
  maxDecimals,
  unitLabel,
  unitAriaLabel,
  onToggleUnit,
  clearLabel,
  words,
  wordsId,
  helpId,
  invalid = false,
  children,
}: AmountFieldProps) {
  const { inputRef, onInput } = useAmountTyping(maxDecimals, onChange);
  const focusBox = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      e.preventDefault();
      inputRef.current?.focus();
    }
  };
  return (
    <div className="sg-amount-field">
      <div className="sg-amount-field__head">
        <label htmlFor={id} className="sg-amount-field__label">
          {label}
        </label>
        {available}
      </div>
      <div className="sg-amount-field__box" data-err={invalid ? '1' : '0'} onMouseDown={focusBox}>
        <input
          ref={inputRef}
          id={id}
          dir="ltr"
          inputMode={maxDecimals > 0 ? 'decimal' : 'numeric'}
          autoComplete="off"
          enterKeyHint="done"
          placeholder="۰"
          value={formatAmountDisplay(value)}
          onChange={onInput}
          aria-invalid={invalid}
          aria-describedby={`${wordsId} ${helpId}`}
          className="sg-amount-field__input"
          style={fitChars(formatAmountDisplay(value))}
        />
        {value !== '' ? (
          <button
            type="button"
            aria-label={clearLabel}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChange('')}
            className="sg-amount-field__clear"
          >
            <ClearIcon size={20} />
          </button>
        ) : null}
        <button type="button" aria-label={unitAriaLabel} onClick={onToggleUnit} className="sg-amount-field__unit">
          {unitLabel}
          <SwapIcon size={16} />
        </button>
      </div>
      {words ? (
        <div id={wordsId} className="sg-amount-field__words">
          {words}
        </div>
      ) : null}
      {children}
    </div>
  );
}
AmountField.displayName = 'AmountField';

export interface QuantityStepperProps {
  labelId: string;
  label: ReactNode;
  available?: ReactNode;
  value: ReactNode;
  unit: ReactNode;
  incLabel: string;
  decLabel: string;
  onInc: () => void;
  onDec: () => void;
  incDisabled?: boolean;
  decDisabled?: boolean;
  invalid?: boolean;
  children?: ReactNode;
}

/** Coin count with + / − (BuyCoin.dc.html). */
export function QuantityStepper({
  labelId,
  label,
  available,
  value,
  unit,
  incLabel,
  decLabel,
  onInc,
  onDec,
  incDisabled = false,
  decDisabled = false,
  invalid = false,
  children,
}: QuantityStepperProps) {
  return (
    <div className="sg-amount-field">
      <div className="sg-amount-field__head">
        <span id={labelId} className="sg-amount-field__label">
          {label}
        </span>
        {available}
      </div>
      <div role="group" aria-labelledby={labelId} className="sg-qty" data-err={invalid ? '1' : '0'}>
        <button type="button" aria-label={incLabel} onClick={onInc} disabled={incDisabled} className="sg-qty__step">
          <PlusIcon size={22} />
        </button>
        <span aria-live="polite" className="sg-qty__figure">
          <span className="sg-qty__value">{value}</span>
          <span className="sg-qty__unit">{unit}</span>
        </span>
        <button type="button" aria-label={decLabel} onClick={onDec} disabled={decDisabled} className="sg-qty__step">
          <MinusIcon size={22} />
        </button>
      </div>
      {children}
    </div>
  );
}
QuantityStepper.displayName = 'QuantityStepper';

export interface PresetChip {
  id: string;
  label: ReactNode;
  selected: boolean;
  onPress: () => void;
}

export function PresetChips({ label, items }: { label: string; items: readonly PresetChip[] }) {
  return (
    <div role="group" aria-label={label} className="sg-presets">
      {items.map((p) => (
        <button
          key={p.id}
          type="button"
          aria-pressed={p.selected}
          onClick={p.onPress}
          className={cx('sg-presets__chip', p.selected && 'sg-presets__chip--on')}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}
PresetChips.displayName = 'PresetChips';

/** Red line under the amount; `action` is an inline link-style button ("فروش همه"). */
export function FieldError({
  id,
  children,
  action,
}: {
  id: string;
  children: ReactNode;
  action?: { label: ReactNode; onPress: () => void };
}) {
  return (
    <div id={id} role="alert" className="sg-field-error">
      <AlertCircleIcon size={16} className="sg-field-error__icon" />
      <span>
        {children}
        {action ? (
          <button type="button" onClick={action.onPress} className="sg-field-error__action">
            {action.label}
          </button>
        ) : null}
      </span>
    </div>
  );
}
FieldError.displayName = 'FieldError';

/** Warning box with a small action button ("برای این خرید … تومان کم دارید." + واریز تومان). */
export function ShortfallNotice({ children, action }: { children: ReactNode; action: ReactNode }) {
  return (
    <div role="status" className="sg-shortfall">
      <WarningIcon size={20} className="sg-shortfall__icon" />
      <div className="sg-shortfall__body">
        <span className="sg-shortfall__text">{children}</span>
        {action}
      </div>
    </div>
  );
}
ShortfallNotice.displayName = 'ShortfallNotice';

/** Fee line (with an explanation button) and the dashed result line at the bottom of the panel. */
export function TradeSummary({
  feeLabel,
  feeAriaLabel,
  onFeeInfo,
  fee,
  resultLabel,
  result,
  resultUnit,
  unit,
}: {
  feeLabel: ReactNode;
  feeAriaLabel: string;
  onFeeInfo: () => void;
  fee: ReactNode;
  resultLabel: ReactNode;
  result: ReactNode;
  resultUnit: ReactNode;
  unit: ReactNode;
}) {
  return (
    <div className="sg-trade-summary">
      <div className="sg-trade-summary__row">
        <button type="button" aria-label={feeAriaLabel} onClick={onFeeInfo} className="sg-trade-summary__fee">
          {feeLabel}
          <InfoIcon size={14} className="sg-trade-summary__info" />
        </button>
        <span className="sg-trade-summary__figure">
          <span className="sg-trade-summary__value">{fee}</span>
          <span className="sg-trade-summary__unit">{unit}</span>
        </span>
      </div>
      <div className="sg-trade-summary__row sg-trade-summary__row--result">
        <span className="sg-trade-summary__result-label">{resultLabel}</span>
        <span className="sg-trade-summary__figure">
          <span className="sg-trade-summary__result">{result}</span>
          <span className="sg-trade-summary__unit">{resultUnit}</span>
        </span>
      </div>
    </div>
  );
}
TradeSummary.displayName = 'TradeSummary';

/* ───────── Key / value facts (confirm sheet, pending, receipt) ───────── */

export interface Fact {
  id: string;
  label: ReactNode;
  value: ReactNode;
  tone?: 'up' | 'down';
  /** Words rather than a figure (e.g. a date): proportional digits, may wrap. */
  text?: boolean;
}

export function FactList({ facts, children }: { facts: readonly Fact[]; children?: ReactNode }) {
  return (
    <div className="sg-facts">
      {facts.map((f) => (
        <div key={f.id} className="sg-fact">
          <span>{f.label}</span>
          <span className={cx('sg-fact__value', f.tone && `sg-fact__value--${f.tone}`, f.text && 'sg-fact__value--text')}>{f.value}</span>
        </div>
      ))}
      {children}
    </div>
  );
}
FactList.displayName = 'FactList';

/** Dashed total under a fact list. */
export function FactTotal({ label, value, unit }: { label: ReactNode; value: ReactNode; unit: ReactNode }) {
  return (
    <div className="sg-fact-total">
      <span className="sg-fact-total__label">{label}</span>
      <span className="sg-fact-total__figure">
        <span className="sg-fact-total__value">{value}</span>
        <span className="sg-fact-total__unit">{unit}</span>
      </span>
    </div>
  );
}
FactTotal.displayName = 'FactTotal';

/** A fact row holding a left-to-right code and a copy button. */
export function FactCodeRow({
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
    <div className="sg-fact">
      <span>{label}</span>
      <span className="sg-fact__code">
        <span dir="ltr" className="sg-fact__value sg-fact__value--code">
          {code}
        </span>
        <AriaButton aria-label={copyLabel} onPress={onCopy} className="sg-fact__copy sg-focusable">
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
FactCodeRow.displayName = 'FactCodeRow';

export function FactCard({ children }: { children: ReactNode }) {
  return <div className="sg-fact-card">{children}</div>;
}
FactCard.displayName = 'FactCard';

/* ───────── Outcome screens ───────── */

function OutcomeGlyph({ kind }: { kind: 'done' | 'pending' | 'failed' }) {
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
      {kind === 'failed' ? (
        <path d="M6 6l12 12M18 6 6 18" />
      ) : (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d={kind === 'done' ? 'm8 12.5 3 3 5-6' : 'M12 7v5l3 2'} />
        </>
      )}
    </svg>
  );
}

/** Status word, optional title, big figure and a sentence (pending / rejected / receipt). */
export function OutcomeHero({
  kind,
  status,
  title,
  value,
  unit,
  message,
}: {
  kind: 'done' | 'pending' | 'failed';
  status: ReactNode;
  title?: ReactNode;
  value: ReactNode;
  unit: ReactNode;
  message?: ReactNode;
}) {
  return (
    <div className="sg-outcome">
      <span className={cx('sg-outcome__status', `sg-outcome__status--${kind}`)}>
        <OutcomeGlyph kind={kind} />
        <span>{status}</span>
      </span>
      {title ? <h1 className="sg-outcome__title">{title}</h1> : null}
      <div className="sg-outcome__figure">
        <span className="sg-outcome__value">{value}</span>
        <span className="sg-outcome__unit">{unit}</span>
      </div>
      {message ? <p className="sg-outcome__message">{message}</p> : null}
    </div>
  );
}
OutcomeHero.displayName = 'OutcomeHero';

/** "در حال تأیید نهایی" card with the review countdown and its bar. */
export function CountdownCard({
  title,
  subtitle,
  time,
  timeLabel,
  percent,
}: {
  title: ReactNode;
  subtitle: ReactNode;
  time: ReactNode;
  timeLabel: string;
  /** 0–100, bar width. */
  percent: number;
}) {
  return (
    <div className="sg-countdown">
      <div className="sg-countdown__head">
        <span className="sg-countdown__text">
          <span className="sg-countdown__title">{title}</span>
          <span className="sg-countdown__subtitle">{subtitle}</span>
        </span>
        <span role="timer" aria-label={timeLabel} dir="ltr" className="sg-countdown__time">
          {time}
        </span>
      </div>
      <div aria-hidden="true" className="sg-countdown__track">
        <div className="sg-countdown__bar" style={{ inlineSize: `${Math.max(0, Math.min(100, percent)).toFixed(1)}%` }} />
      </div>
    </div>
  );
}
CountdownCard.displayName = 'CountdownCard';

/** Quiet note with a leading icon (role="note"). */
export function NoteLine({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div role="note" className="sg-note-line">
      <span className="sg-note-line__icon">{icon}</span>
      <div className="sg-note-line__body">
        <span className="sg-note-line__text">{children}</span>
      </div>
    </div>
  );
}
NoteLine.displayName = 'NoteLine';

export function ReasonCard({
  label,
  children,
  variant = 'trade',
}: {
  label: ReactNode;
  children: ReactNode;
  /** money: 12px tertiary label and a 600 sentence (DepositRejected.dc.html). */
  variant?: 'trade' | 'money';
}) {
  return (
    <div className={cx('sg-reason', variant === 'money' && 'sg-reason--money')}>
      <div className="sg-reason__inner">
        <span className="sg-reason__label">{label}</span>
        <span className="sg-reason__text">{children}</span>
      </div>
    </div>
  );
}
ReasonCard.displayName = 'ReasonCard';

/* ───────── Sheets and dialogs ───────── */

export interface ActionSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: ReactNode;
  closeLabel: string;
  children: ReactNode;
  footer?: ReactNode;
  /** While a request is on its way: nothing closes the sheet, so it cannot look cancelled when it is not. */
  busy?: boolean;
  /** confirm: the trade confirm sheet. menu: the trade menu sheet (TradeSheet.dc.html). */
  variant?: 'confirm' | 'menu';
}

/** Bottom sheet with the boards' header, body and footer spacing. */
export function ActionSheet({ isOpen, onClose, title, closeLabel, children, footer, busy = false, variant = 'confirm' }: ActionSheetProps) {
  const sheet = useRef<HTMLDivElement>(null);
  const drag = useSheetDrag(sheet, onClose, !busy);
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={(open) => !open && onClose()}
      isDismissable={!busy}
      isKeyboardDismissDisabled={busy}
      className="sg-action-sheet-overlay"
    >
      <Modal ref={sheet} className={cx('sg-action-sheet', `sg-action-sheet--${variant}`)}>
        <AriaDialog className="sg-action-sheet__dialog">
          <div className="sg-action-sheet__drag" {...drag}>
            <div className="sg-action-sheet__grip" aria-hidden="true">
              <span className="sg-action-sheet__handle" />
            </div>
            <div className="sg-action-sheet__header">
              <div className="sg-action-sheet__heading">
                <Heading slot="title" className="sg-action-sheet__title">
                  {title}
                </Heading>
              </div>
              <AriaButton aria-label={closeLabel} onPress={onClose} isDisabled={busy} className="sg-action-sheet__close sg-focusable">
                <CloseIcon size={24} />
              </AriaButton>
            </div>
          </div>
          <div className="sg-action-sheet__body">{children}</div>
          {footer ? <div className="sg-action-sheet__footer">{footer}</div> : null}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}
ActionSheet.displayName = 'ActionSheet';

/** Centred alert dialog with an icon tile ("قیمت تغییر کرد"). */
export function NoticeDialog({
  isOpen,
  icon,
  title,
  description,
  children,
  actions,
  note,
}: {
  isOpen: boolean;
  icon: ReactNode;
  title: ReactNode;
  description: ReactNode;
  children?: ReactNode;
  actions: ReactNode;
  note?: ReactNode;
}) {
  return (
    <ModalOverlay isOpen={isOpen} isDismissable={false} className="sg-notice-overlay">
      <Modal className="sg-notice">
        <AriaDialog role="alertdialog" className="sg-notice__dialog">
          <span className="sg-notice__icon">{icon}</span>
          <Heading slot="title" className="sg-notice__title">
            {title}
          </Heading>
          <p className="sg-notice__desc">{description}</p>
          {children}
          <div className="sg-notice__actions">
            {actions}
            {note ? <p className="sg-notice__note">{note}</p> : null}
          </div>
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}
NoticeDialog.displayName = 'NoticeDialog';

/** Old and new rate inside the price-changed dialog. */
export function RateCompare({
  kind,
  oldLabel,
  oldValue,
  newLabel,
  newValue,
  unit,
  delta,
}: {
  kind: ReactNode;
  oldLabel: ReactNode;
  oldValue: ReactNode;
  newLabel: ReactNode;
  newValue: ReactNode;
  unit: ReactNode;
  /** Signed amount and percent, each written left-to-right. */
  delta: { amount: string; percent: string };
}) {
  return (
    <div className="sg-rate-compare">
      <div className="sg-rate-compare__kind">{kind}</div>
      <div className="sg-rate-compare__row">
        <span>{oldLabel}</span>
        <span className="sg-rate-compare__old">
          {oldValue} <span className="sg-rate-compare__unit">{unit}</span>
        </span>
      </div>
      <div className="sg-rate-compare__row sg-rate-compare__row--new">
        <span className="sg-rate-compare__new-label">{newLabel}</span>
        <span className="sg-rate-compare__new">
          <span className="sg-rate-compare__new-value">
            {newValue} <span className="sg-rate-compare__unit">{unit}</span>
          </span>
          <span className="sg-rate-compare__delta">
            <span dir="ltr">{delta.amount}</span> {unit} · <span dir="ltr">{delta.percent}</span>
          </span>
        </span>
      </div>
    </div>
  );
}
RateCompare.displayName = 'RateCompare';
