import type { ReactNode } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { CheckIcon, CloseIcon } from '../icons.js';
import { cx } from '../utils.js';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

export interface AlertProps {
  tone?: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  /** Optional action buttons rendered under the message. */
  actions?: ReactNode;
  /** Renders a dismiss button when provided. */
  onDismiss?: () => void;
  dismissLabel?: string;
  className?: string;
}

/** Small circled glyph so tone is not conveyed by colour alone. */
function ToneGlyph({ tone }: { tone: AlertTone }) {
  if (tone === 'success') return <CheckIcon size={20} strokeWidth={2.25} />;
  return (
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
      className="sg-icon"
    >
      <circle cx="12" cy="12" r="9" />
      <path d={tone === 'info' ? 'M12 11v5M12 8h.01' : 'M12 7.5v5.5M12 16.5h.01'} />
    </svg>
  );
}

export function Alert({
  tone = 'info',
  title,
  children,
  actions,
  onDismiss,
  dismissLabel = 'Dismiss',
  className,
}: AlertProps) {
  const assertive = tone === 'danger' || tone === 'warning';
  return (
    <div
      role={assertive ? 'alert' : 'status'}
      className={cx('sg-alert', `sg-alert--${tone}`, className)}
    >
      <span className="sg-alert__icon">
        <ToneGlyph tone={tone} />
      </span>
      <div className="sg-alert__body">
        {title ? <div className="sg-alert__title sg-t-body-strong">{title}</div> : null}
        {children ? <div className="sg-alert__text sg-t-body">{children}</div> : null}
        {actions ? <div className="sg-alert__actions">{actions}</div> : null}
      </div>
      {onDismiss ? (
        <AriaButton
          className="sg-alert__dismiss sg-focusable"
          aria-label={dismissLabel}
          onPress={onDismiss}
        >
          <CloseIcon size={18} />
        </AriaButton>
      ) : null}
    </div>
  );
}
Alert.displayName = 'Alert';
