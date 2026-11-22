import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { cx, toLatinDigits } from '../utils.js';

export interface OtpInputProps {
  /** Digits entered so far (ASCII). */
  value: string;
  onChange: (value: string) => void;
  /** Called once when `value` reaches `length`. */
  onComplete?: (value: string) => void;
  length?: number;
  /** Accessible name for the whole code field. */
  'aria-label'?: string;
  isInvalid?: boolean;
  isDisabled?: boolean;
  autoFocus?: boolean;
  className?: string;
}

/**
 * One-time-code input. A single transparent <input> receives typing, paste and
 * SMS autofill (`autocomplete="one-time-code"`); the visible cells are a
 * presentation of its value. Digits always render LTR.
 */
export function OtpInput({
  value,
  onChange,
  onComplete,
  length = 6,
  'aria-label': ariaLabel = 'One-time code',
  isInvalid = false,
  isDisabled = false,
  autoFocus = false,
  className,
}: OtpInputProps) {
  const [focused, setFocused] = useState(false);
  const completedRef = useRef<string | null>(null);

  useEffect(() => {
    if (value.length === length && completedRef.current !== value) {
      completedRef.current = value;
      onComplete?.(value);
    } else if (value.length < length) {
      completedRef.current = null;
    }
  }, [value, length, onComplete]);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const digits = toLatinDigits(event.target.value).replace(/\D/g, '').slice(0, length);
    onChange(digits);
  };

  const activeIndex = Math.min(value.length, length - 1);

  return (
    <div className={cx('sg-otp', className)} {...(isInvalid ? { 'data-invalid': '' } : {})}>
      <div className="sg-otp__cells" aria-hidden="true">
        {Array.from({ length }, (_, index) => (
          <div
            key={index}
            className="sg-otp__cell"
            {...(focused && index === activeIndex ? { 'data-active': '' } : {})}
          >
            {value[index] ?? ''}
          </div>
        ))}
      </div>
      <input
        className="sg-otp__input"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        value={value}
        onChange={handleChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        disabled={isDisabled}
        autoFocus={autoFocus}
        aria-label={ariaLabel}
        aria-invalid={isInvalid || undefined}
      />
    </div>
  );
}
OtpInput.displayName = 'OtpInput';
