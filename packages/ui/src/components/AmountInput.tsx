import { useId, type ChangeEvent, type ReactNode } from 'react';
import { cx, toLatinDigits } from '../utils.js';

export interface AmountInputProps {
  /** Raw value: ASCII digits with an optional single `.` decimal separator. */
  value: string;
  onChange: (value: string) => void;
  label: ReactNode;
  /** Unit shown beside the number (e.g. "تومان", "گرم"). */
  unit?: ReactNode;
  placeholder?: string;
  /** Maximum digits after the decimal point. `0` (default) allows integers only. */
  maxDecimals?: number;
  /** Group the integer part with thousands separators for display. Default true. */
  groupThousands?: boolean;
  hint?: ReactNode;
  errorMessage?: ReactNode;
  isInvalid?: boolean;
  isDisabled?: boolean;
  autoFocus?: boolean;
  name?: string;
  className?: string;
}

/** Strip anything that is not a digit/decimal point and enforce decimal rules. */
export function sanitizeAmount(input: string, maxDecimals: number): string {
  const ascii = toLatinDigits(input).replace(/[٫]/g, '.').replace(/[,،\s]/g, '');
  let out = '';
  let seenDot = false;
  let decimals = 0;
  for (const ch of ascii) {
    if (ch >= '0' && ch <= '9') {
      if (seenDot) {
        if (decimals >= maxDecimals) continue;
        decimals += 1;
      }
      out += ch;
    } else if (ch === '.' && maxDecimals > 0 && !seenDot) {
      seenDot = true;
      out += out === '' ? '0.' : '.';
    }
  }
  return out.replace(/^0+(?=\d)/, '');
}

function formatAmount(raw: string, group: boolean): string {
  if (!group) return raw;
  const [intPart = '', fraction] = raw.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

export function AmountInput({
  value,
  onChange,
  label,
  unit,
  placeholder = '0',
  maxDecimals = 0,
  groupThousands = true,
  hint,
  errorMessage,
  isInvalid = false,
  isDisabled = false,
  autoFocus = false,
  name,
  className,
}: AmountInputProps) {
  const id = useId();
  const descId = `${id}-desc`;
  const invalid = isInvalid || Boolean(errorMessage);
  const describedBy = hint || errorMessage ? descId : undefined;

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onChange(sanitizeAmount(event.target.value, maxDecimals));
  };

  return (
    <div className={cx('sg-amount', className)} {...(invalid ? { 'data-invalid': '' } : {})}>
      <label htmlFor={id} className="sg-field__label sg-t-label">
        {label}
      </label>
      <div className="sg-amount__row">
        <input
          id={id}
          name={name}
          className="sg-amount__input"
          type="text"
          inputMode={maxDecimals > 0 ? 'decimal' : 'numeric'}
          autoComplete="off"
          dir="ltr"
          placeholder={placeholder}
          value={formatAmount(value, groupThousands)}
          onChange={handleChange}
          disabled={isDisabled}
          autoFocus={autoFocus}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
        />
        {unit ? <span className="sg-amount__unit sg-t-body-strong">{unit}</span> : null}
      </div>
      {errorMessage ? (
        <div id={descId} role="alert" className="sg-amount__error sg-t-caption">
          {errorMessage}
        </div>
      ) : hint ? (
        <div id={descId} className="sg-amount__hint sg-t-caption">
          {hint}
        </div>
      ) : null}
    </div>
  );
}
AmountInput.displayName = 'AmountInput';
