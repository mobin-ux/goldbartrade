import type { ReactNode } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { BackIcon } from '../icons.js';
import { cx } from '../utils.js';

/* ───────── IconButton (shared by AppBar) ───────── */

export interface IconButtonProps {
  icon: ReactNode;
  'aria-label': string;
  onPress?: () => void;
  /** Shows a notification dot. */
  dot?: boolean;
  isDisabled?: boolean;
  className?: string;
}

export function IconButton({
  icon,
  onPress,
  dot = false,
  isDisabled = false,
  className,
  ...aria
}: IconButtonProps) {
  return (
    <AriaButton
      aria-label={aria['aria-label']}
      isDisabled={isDisabled}
      className={cx('sg-icon-button', 'sg-focusable', className)}
      {...(onPress ? { onPress } : {})}
    >
      {icon}
      {dot ? <span className="sg-icon-button__dot" aria-hidden="true" /> : null}
    </AriaButton>
  );
}
IconButton.displayName = 'IconButton';

/* ───────── AppBar ───────── */

export interface AppBarProps {
  /**
   * `default`: back button + 15px title (inner screens). `large`: 24px tab title, 64px tall.
   * `brand`: the wordmark (home and trade). Matches the three headers on the design boards.
   */
  variant?: 'default' | 'large' | 'brand';
  title?: ReactNode;
  /** Shows a back button at inline-start (the arrow points to the inline-start edge). */
  onBack?: () => void;
  backLabel?: string;
  /** Custom inline-start content placed before the title. */
  start?: ReactNode;
  /** Inline-end actions (IconButtons, link buttons). */
  end?: ReactNode;
  className?: string;
}

export function AppBar({ variant = 'default', title, onBack, backLabel = 'Back', start, end, className }: AppBarProps) {
  return (
    <header className={cx('sg-app-bar', variant !== 'default' && `sg-app-bar--${variant}`, className)}>
      <div className="sg-app-bar__start">
        {start ?? (onBack ? <IconButton aria-label={backLabel} onPress={onBack} icon={<BackIcon className="sg-back-icon" />} /> : null)}
        {variant === 'brand' ? title : title ? <h1 className="sg-app-bar__title">{title}</h1> : null}
      </div>
      <div className="sg-app-bar__end">{end}</div>
    </header>
  );
}
AppBar.displayName = 'AppBar';

/** The two-tone wordmark: name in primary text, accent in gold text. */
export function Brand({ name, accent }: { name: string; accent: string }) {
  return (
    <span className="sg-brand">
      <span className="sg-brand__name">{name}</span>
      <span className="sg-brand__accent">{accent}</span>
    </span>
  );
}
Brand.displayName = 'Brand';

/* ───────── BottomNav ───────── */

export interface BottomNavItem {
  id: string;
  label: string;
  icon: ReactNode;
  /** Count badge. 0/undefined hides it. */
  badge?: number;
}

export interface BottomNavProps {
  items: readonly BottomNavItem[];
  selectedId: string;
  onSelect: (id: string) => void;
  'aria-label'?: string;
  className?: string;
}

export function BottomNav({ items, selectedId, onSelect, className, ...aria }: BottomNavProps) {
  return (
    <nav aria-label={aria['aria-label'] ?? 'Main'} className={cx('sg-bottom-nav', className)}>
      {items.map((item) => {
        const selected = item.id === selectedId;
        return (
          <AriaButton
            key={item.id}
            className="sg-bottom-nav__item sg-focusable"
            onPress={() => onSelect(item.id)}
            {...(selected ? { 'aria-current': 'page' as const } : {})}
          >
            <span className="sg-bottom-nav__icon">{item.icon}</span>
            <span className="sg-bottom-nav__label">{item.label}</span>
            {item.badge ? (
              <span className="sg-bottom-nav__badge">
                <span className="sg-sr-only">{item.badge}</span>
                <span aria-hidden="true">{item.badge > 99 ? '99+' : item.badge}</span>
              </span>
            ) : null}
          </AriaButton>
        );
      })}
    </nav>
  );
}
BottomNav.displayName = 'BottomNav';

/* ───────── TapButton: an unstyled pressable for screen-specific rows and text actions ───────── */

export interface TapButtonProps {
  className: string;
  onPress?: () => void;
  isDisabled?: boolean;
  'aria-label'?: string;
  children: ReactNode;
}

/**
 * A plain button with touch-correct press handling (react-aria): `data-pressed` while a finger is
 * down, no hover state from touches, and a tap cancelled by scrolling does not fire.
 */
export function TapButton({ className, onPress, isDisabled = false, children, ...aria }: TapButtonProps) {
  return (
    <AriaButton
      className={className}
      isDisabled={isDisabled}
      {...(onPress ? { onPress } : {})}
      {...(aria['aria-label'] ? { 'aria-label': aria['aria-label'] } : {})}
    >
      {children}
    </AriaButton>
  );
}
TapButton.displayName = 'TapButton';
