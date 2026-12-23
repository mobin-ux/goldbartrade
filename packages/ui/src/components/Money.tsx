import { useId, useRef, type MouseEvent, type ReactNode } from 'react';
import { Button as AriaButton, Dialog as AriaDialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { CheckCircleIcon, CheckIcon, ChevronIcon, CopyIcon, ReceiptIcon, TrashIcon } from '../icons.js';
import { cx } from '../utils.js';
import { Button } from './Button.js';
import { fitChars, formatAmountDisplay, useAmountTyping } from './Trade.js';

/* Blocks of Deposit / DepositResult / Withdraw / WithdrawStatus / BankAccounts / BankAdd.dc.html. */

/** "۱ به این کارت واریز کنید": numbered step title. */
export function StepHeading({ step, children }: { step: ReactNode; children: ReactNode }) {
  return (
    <div className="sg-step-heading">
      <span aria-hidden="true" className="sg-step-heading__badge">
        {step}
      </span>
      <h2 className="sg-step-heading__title">{children}</h2>
    </div>
  );
}
StepHeading.displayName = 'StepHeading';

/** White 20px card with 16px padding; `gap` follows the board. */
export function FormCard({ gap, label, children }: { gap: 0 | 12 | 20; label?: string; children: ReactNode }) {
  const className = cx('sg-form-card', `sg-form-card--gap-${gap}`);
  return label ? (
    <section aria-label={label} className={className}>
      {children}
    </section>
  ) : (
    <div className={className}>{children}</div>
  );
}
FormCard.displayName = 'FormCard';

/* ───────── The receiving account (Deposit step 1) ───────── */

export interface PayeeRow {
  id: string;
  label: ReactNode;
  /** Written left-to-right. */
  value: string;
  /** lg: the card number (17/26 700). md: the IBAN (14/24 600). */
  size: 'lg' | 'md';
  copyLabel: string;
  onCopy: () => void;
}

export function PayeeCard({ holderLabel, holder, rows }: { holderLabel: ReactNode; holder: ReactNode; rows: readonly PayeeRow[] }) {
  return (
    <div className="sg-payee">
      <div className="sg-payee__holder">
        <span className="sg-payee__label">{holderLabel}</span>
        <span className="sg-payee__name">{holder}</span>
      </div>
      {rows.map((r) => (
        <div key={r.id} className="sg-payee__row">
          <div className="sg-payee__text">
            <span className="sg-payee__label">{r.label}</span>
            <span dir="ltr" className={cx('sg-payee__value', `sg-payee__value--${r.size}`)}>
              {r.value}
            </span>
          </div>
          <AriaButton aria-label={r.copyLabel} onPress={r.onCopy} className="sg-ghost-icon sg-focusable">
            <CopyIcon size={24} />
          </AriaButton>
        </div>
      ))}
    </div>
  );
}
PayeeCard.displayName = 'PayeeCard';

/* ───────── Form fields ───────── */

/** Label row; with an `action` (a link or a pill) it is 44px tall. */
export function FieldHead({
  htmlFor,
  id,
  label,
  action,
}: {
  /** The input this label names. */
  htmlFor?: string;
  /** Id of the label itself, for groups (`aria-labelledby`). */
  id?: string;
  label: ReactNode;
  action?: ReactNode;
}) {
  const text = htmlFor ? (
    <label htmlFor={htmlFor} {...(id ? { id } : {})} className="sg-field-head__label">
      {label}
    </label>
  ) : (
    <span {...(id ? { id } : {})} className="sg-field-head__label">
      {label}
    </span>
  );
  if (!action) return text;
  return (
    <div className="sg-field-head">
      {text}
      {action}
    </div>
  );
}
FieldHead.displayName = 'FieldHead';

export function FieldHint({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p {...(id ? { id } : {})} className="sg-field-hint">
      {children}
    </p>
  );
}
FieldHint.displayName = 'FieldHint';

/** 12px caption with an 18px icon ("واریز با پایا در چرخه بعدی…"). */
export function HintLine({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="sg-hint-line">
      <span aria-hidden="true" className="sg-hint-line__icon">
        {icon}
      </span>
      <span className="sg-hint-line__text">{children}</span>
    </div>
  );
}
HintLine.displayName = 'HintLine';

/** Green confirmation under a field ("کارت به نام … است."). */
export function FieldSuccess({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <div {...(id ? { id } : {})} role="status" className="sg-field-success">
      <CheckCircleIcon size={16} className="sg-field-success__icon" />
      <span>{children}</span>
    </div>
  );
}
FieldSuccess.displayName = 'FieldSuccess';

/** Label, control, then hint / error lines, 8px apart. */
export function FormField({ children }: { children: ReactNode }) {
  return <div className="sg-form-field">{children}</div>;
}
FormField.displayName = 'FormField';

export type FieldBoxState = 'default' | 'invalid' | 'success' | 'readonly';

/** The 56px (or 64px) input frame; a click on its padding focuses the input. */
export function FieldBox({
  size = 'md',
  state = 'default',
  children,
}: {
  size?: 'md' | 'lg';
  state?: FieldBoxState;
  children: ReactNode;
}) {
  const focusInput = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const input = e.currentTarget.querySelector('input');
    if (input) {
      e.preventDefault();
      input.focus();
    }
  };
  return (
    <div className={cx('sg-field-box', `sg-field-box--${size}`)} data-state={state} onMouseDown={focusInput}>
      {children}
    </div>
  );
}
FieldBox.displayName = 'FieldBox';

/** 44px icon button at the end of a field (the calendar of the deposit time). */
export function FieldAction({ label, icon, onPress }: { label: string; icon: ReactNode; onPress: () => void }) {
  return (
    <AriaButton aria-label={label} onPress={onPress} className="sg-ghost-icon sg-field-box__action sg-focusable">
      {icon}
    </AriaButton>
  );
}
FieldAction.displayName = 'FieldAction';

/** Whole-Toman amount in a field box: Persian digits grouped as typed, raw ASCII digits out. */
export function MoneyAmountBox({
  id,
  value,
  onChange,
  unit,
  size = 'md',
  invalid = false,
  describedBy,
}: {
  id: string;
  /** ASCII digits. */
  value: string;
  onChange: (raw: string) => void;
  unit: ReactNode;
  /** md: 16px figure (deposit). lg: 28px figure in a 64px box (withdraw). */
  size?: 'md' | 'lg';
  invalid?: boolean;
  describedBy?: string;
}) {
  const { inputRef, onInput } = useAmountTyping(0, onChange);
  return (
    <FieldBox size={size} state={invalid ? 'invalid' : 'default'}>
      <input
        ref={inputRef}
        id={id}
        dir="ltr"
        inputMode="numeric"
        autoComplete="off"
        enterKeyHint="done"
        value={formatAmountDisplay(value)}
        onChange={onInput}
        aria-invalid={invalid}
        {...(describedBy ? { 'aria-describedby': describedBy } : {})}
        className={cx('sg-field-box__input', size === 'lg' ? 'sg-field-box__input--amount' : 'sg-field-box__input--figure')}
        style={fitChars(formatAmountDisplay(value))}
      />
      <span className="sg-field-box__unit">{unit}</span>
    </FieldBox>
  );
}
MoneyAmountBox.displayName = 'MoneyAmountBox';

/** Gold text link ("افزودن کارت", "افزودن حساب ›"). */
export function TextLink({
  children,
  onPress,
  chevron = false,
}: {
  children: ReactNode;
  onPress: () => void;
  /** With a 16px chevron and 4px side padding (section headers). */
  chevron?: boolean;
}) {
  return (
    <AriaButton onPress={onPress} className={cx('sg-text-link sg-focusable', chevron && 'sg-text-link--chevron')}>
      {children}
      {chevron ? <ChevronIcon direction="end" size={16} /> : null}
    </AriaButton>
  );
}
TextLink.displayName = 'TextLink';

/** 36px outlined pill ("همه موجودی"). */
export function PillButton({ children, onPress }: { children: ReactNode; onPress: () => void }) {
  return (
    <AriaButton onPress={onPress} className="sg-pill-button sg-focusable">
      {children}
    </AriaButton>
  );
}
PillButton.displayName = 'PillButton';

/* ───────── Radio tiles (source card, payout account) ───────── */

export interface ChoiceTileItem {
  id: string;
  icon: ReactNode;
  title: ReactNode;
  /** Written left-to-right (a masked card or IBAN). */
  subtitle?: ReactNode;
}

export function ChoiceTiles({
  name,
  labelledBy,
  value,
  onChange,
  items,
}: {
  name: string;
  labelledBy: string;
  value: string | null;
  onChange: (id: string) => void;
  items: readonly ChoiceTileItem[];
}) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="sg-tiles">
      {items.map((it) => (
        <label key={it.id} className="sg-tile">
          <input
            type="radio"
            name={name}
            value={it.id}
            checked={value === it.id}
            onChange={() => onChange(it.id)}
            className="sg-tile__radio"
          />
          <span aria-hidden="true" className="sg-tile__icon">
            {it.icon}
          </span>
          <span className="sg-tile__text">
            <span className="sg-tile__title">{it.title}</span>
            {it.subtitle ? (
              <span className="sg-tile__subtitle">
                <span dir="ltr">{it.subtitle}</span>
              </span>
            ) : null}
          </span>
        </label>
      ))}
    </div>
  );
}
ChoiceTiles.displayName = 'ChoiceTiles';

/* ───────── Receipt image ───────── */

export function ReceiptPicker({
  id,
  labelledBy,
  file,
  emptyTitle,
  emptyHint,
  pickLabel,
  replaceLabel,
  accept,
  onPick,
  invalid = false,
  describedBy,
}: {
  id: string;
  labelledBy: string;
  /** The picked file: its name and a status line ("۲۴۸ کیلوبایت، بارگذاری شد"). */
  file: { name: string; status: ReactNode } | null;
  emptyTitle: ReactNode;
  emptyHint: ReactNode;
  pickLabel: ReactNode;
  replaceLabel: ReactNode;
  accept: string;
  onPick: (file: File | null) => void;
  invalid?: boolean;
  describedBy?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="sg-receipt" data-err={invalid ? '1' : '0'}>
      <span aria-hidden="true" className="sg-receipt__thumb">
        <ReceiptIcon size={22} />
      </span>
      <span className="sg-receipt__text">
        {file ? (
          <>
            <span dir="ltr" className="sg-receipt__name">
              {file.name}
            </span>
            <span className="sg-receipt__meta sg-receipt__meta--ok">{file.status}</span>
          </>
        ) : (
          <>
            <span className="sg-receipt__title">{emptyTitle}</span>
            <span className="sg-receipt__meta">{emptyHint}</span>
          </>
        )}
      </span>
      <button
        type="button"
        aria-labelledby={`${labelledBy} ${id}-pick`}
        {...(describedBy ? { 'aria-describedby': describedBy } : {})}
        onClick={() => inputRef.current?.click()}
        className="sg-receipt__button sg-focusable"
      >
        <span id={`${id}-pick`}>{file ? replaceLabel : pickLabel}</span>
      </button>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept}
        tabIndex={-1}
        aria-hidden="true"
        className="sg-sr-only"
        onChange={(e) => {
          onPick(e.target.files?.[0] ?? null);
          e.target.value = '';
        }}
      />
    </div>
  );
}
ReceiptPicker.displayName = 'ReceiptPicker';

/* ───────── Status screens ───────── */

export type MoneyHeroTone = 'pending' | 'failed' | 'cancelled' | 'done';

function HeroGlyph({ tone }: { tone: MoneyHeroTone }) {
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
      {tone === 'cancelled' ? (
        <path d="M6 6l12 12M18 6 6 18" />
      ) : (
        <>
          <circle cx="12" cy="12" r="9" />
          {tone === 'pending' ? <path d="M12 7v5l3 2" /> : null}
          {tone === 'done' ? <path d="m8 12.5 3 3 5-6" /> : null}
          {tone === 'failed' ? (
            <>
              <path d="M12 7.5v5.5" />
              <path d="M12 16.4v.2" />
            </>
          ) : null}
        </>
      )}
    </svg>
  );
}

/** Status word, the amount and a sentence (DepositResult, WithdrawStatus). */
export function MoneyHero({
  tone,
  status,
  value,
  unit,
  message,
}: {
  tone: MoneyHeroTone;
  status: ReactNode;
  value: ReactNode;
  unit: ReactNode;
  message?: ReactNode;
}) {
  return (
    <div className="sg-money-hero">
      <span className={cx('sg-money-hero__status', `sg-money-hero__status--${tone}`)}>
        <HeroGlyph tone={tone} />
        <span>{status}</span>
      </span>
      <span className="sg-figure">
        <span className="sg-figure__value sg-figure__value--xl">{value}</span>
        <span className="sg-figure__unit">{unit}</span>
      </span>
      {message ? <p className="sg-money-hero__message">{message}</p> : null}
    </div>
  );
}
MoneyHero.displayName = 'MoneyHero';

export interface ProgressStep {
  id: string;
  title: ReactNode;
  note?: ReactNode;
  state: 'done' | 'current' | 'todo';
  /** Spoken state ("انجام شد"), read before the title. */
  stateText?: string;
}

/** The three-step timeline card ("ثبت درخواست › بررسی › اضافه شدن به کیف پول"). */
export function ProgressSteps({ label, steps }: { label: string; steps: readonly ProgressStep[] }) {
  return (
    <section aria-label={label} className="sg-progress">
      <ol className="sg-progress__list">
        {steps.map((s, i) => {
          const last = i === steps.length - 1;
          return (
            <li
              key={s.id}
              {...(s.state === 'current' ? { 'aria-current': 'step' as const } : {})}
              className={cx('sg-progress__step', `sg-progress__step--${s.state}`)}
            >
              <span aria-hidden="true" className="sg-progress__rail">
                <span className="sg-progress__mark">
                  {s.state === 'done' ? <CheckIcon size={14} strokeWidth={2.5} /> : null}
                  {s.state === 'current' ? <span className="sg-progress__dot" /> : null}
                </span>
                {last ? null : <span className="sg-progress__line" />}
              </span>
              <span className="sg-progress__text">
                {s.stateText ? <span className="sg-sr-only">{s.stateText}: </span> : null}
                <span className="sg-progress__title">{s.title}</span>
                {s.note ? <span className="sg-progress__note">{s.note}</span> : null}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
ProgressSteps.displayName = 'ProgressSteps';

/* ───────── Bank accounts ───────── */

/** One bank: icon, name, status word, remove button, then the card / IBAN rows (`DetailRow`). */
export function BankCard({
  icon,
  name,
  status,
  removeLabel,
  onRemove,
  children,
}: {
  icon: ReactNode;
  name: string;
  status?: ReactNode;
  removeLabel: string;
  onRemove?: () => void;
  children: ReactNode;
}) {
  return (
    <section aria-label={name} className="sg-bank-card">
      <div className="sg-bank-card__head">
        <span aria-hidden="true" className="sg-bank-card__tile">
          {icon}
        </span>
        <span className="sg-bank-card__title">
          <span className="sg-bank-card__name">{name}</span>
          {status}
        </span>
        {onRemove ? (
          <AriaButton aria-label={removeLabel} onPress={onRemove} className="sg-ghost-icon sg-bank-card__remove sg-focusable">
            <TrashIcon size={24} />
          </AriaButton>
        ) : null}
      </div>
      <div className="sg-bank-card__rows">{children}</div>
    </section>
  );
}
BankCard.displayName = 'BankCard';

/** "بانک ملت" with a 28px bank tile, inside the card-number field. */
export function BankChip({ icon, name }: { icon: ReactNode; name: ReactNode }) {
  return (
    <span className="sg-bank-chip">
      <span aria-hidden="true" className="sg-bank-chip__tile">
        {icon}
      </span>
      <span className="sg-bank-chip__name">{name}</span>
    </span>
  );
}
BankChip.displayName = 'BankChip';

/* ───────── Confirm dialog (cancel withdrawal, remove account) ───────── */

export function ConfirmDialog({
  isOpen,
  onCancel,
  icon,
  title,
  description,
  cancelLabel,
  confirmLabel,
  onConfirm,
  busy = false,
  error,
  tone = 'danger',
}: {
  isOpen: boolean;
  onCancel: () => void;
  /** Shown in the 56px tile (red for `danger`, page-grey for `neutral`). */
  icon: ReactNode;
  title: ReactNode;
  description: ReactNode;
  cancelLabel: ReactNode;
  confirmLabel: ReactNode;
  onConfirm: () => void;
  busy?: boolean;
  /** A `FieldError` when the last attempt failed. */
  error?: ReactNode;
  /** `danger`: remove-style (BankRemove.dc.html). `neutral`: a dark confirm button (Logout.dc.html). */
  tone?: 'danger' | 'neutral';
}) {
  const descId = useId();
  return (
    <ModalOverlay
      isOpen={isOpen}
      isDismissable={!busy}
      onOpenChange={(open) => !open && !busy && onCancel()}
      className="sg-notice-overlay"
    >
      <Modal className="sg-confirm">
        <AriaDialog role="alertdialog" aria-describedby={descId} className="sg-confirm__dialog">
          <div className="sg-confirm__icon-row">
            <span className={cx('sg-confirm__icon', tone === 'neutral' && 'sg-confirm__icon--neutral')}>{icon}</span>
          </div>
          <div className="sg-confirm__text">
            <Heading slot="title" className="sg-confirm__title">
              {title}
            </Heading>
            <p id={descId} className="sg-confirm__desc">
              {description}
            </p>
          </div>
          {error}
          <div className="sg-confirm__actions">
            <Button variant="secondary" fullWidth isDisabled={busy} onPress={onCancel}>
              {cancelLabel}
            </Button>
            <Button variant={tone === 'neutral' ? 'primary' : 'danger'} fullWidth loading={busy} isDisabled={busy} onPress={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}
ConfirmDialog.displayName = 'ConfirmDialog';
