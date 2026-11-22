import type { HTMLAttributes, ReactNode } from 'react';
import {
  FieldError,
  Input,
  Label,
  Text,
  TextField as AriaTextField,
  type TextFieldProps as AriaTextFieldProps,
} from 'react-aria-components';
import { cx } from '../utils.js';

export interface TextFieldProps
  extends Omit<
    AriaTextFieldProps,
    | 'className'
    | 'children'
    | 'style'
    | 'label'
    | 'description'
    | 'errorMessage'
    | 'placeholder'
    | 'inputMode'
  > {
  label?: ReactNode;
  description?: ReactNode;
  /** Shown when `isInvalid` (or native validation fails). */
  errorMessage?: ReactNode;
  placeholder?: string;
  /** Content rendered at the inline-start edge of the control (e.g. an icon). */
  startAdornment?: ReactNode;
  /** Content rendered at the inline-end edge of the control (e.g. a unit or action). */
  endAdornment?: ReactNode;
  /**
   * Text direction of the typed value. Use `ltr` for phone numbers, emails,
   * IBAN/card numbers inside an RTL layout.
   */
  inputDir?: 'ltr' | 'rtl' | 'auto';
  inputMode?: HTMLAttributes<HTMLInputElement>['inputMode'];
  className?: string;
}

export function TextField({
  label,
  description,
  errorMessage,
  placeholder,
  startAdornment,
  endAdornment,
  inputDir,
  inputMode,
  className,
  ...rest
}: TextFieldProps) {
  return (
    <AriaTextField {...rest} className={cx('sg-field', className)}>
      {label ? <Label className="sg-field__label sg-t-label">{label}</Label> : null}
      <div className="sg-field__control">
        {startAdornment ? <span className="sg-field__adornment">{startAdornment}</span> : null}
        <Input
          className="sg-field__input sg-t-body"
          {...(placeholder !== undefined ? { placeholder } : {})}
          {...(inputDir !== undefined ? { dir: inputDir } : {})}
          {...(inputMode !== undefined ? { inputMode } : {})}
        />
        {endAdornment ? <span className="sg-field__adornment">{endAdornment}</span> : null}
      </div>
      {description ? (
        <Text slot="description" className="sg-field__description sg-t-caption">
          {description}
        </Text>
      ) : null}
      <FieldError className="sg-field__error sg-t-caption">{errorMessage}</FieldError>
    </AriaTextField>
  );
}
TextField.displayName = 'TextField';
