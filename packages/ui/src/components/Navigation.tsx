import type { ReactNode } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { ChevronIcon } from '../icons.js';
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
  title?: ReactNode;
  /** Shows a back button at inline-start; the chevron mirrors in RTL. */
  onBack?: () => void;
  backLabel?: string;
  /** Custom inline-start content (replaces the back button). */
  start?: ReactNode;
  /** Inline-end actions (IconButtons). */
  end?: ReactNode;
  /** Align the title to the inline-start instead of centring. */
  alignStart?: boolean;
  className?: string;
}

export function AppBar({
  title,
  onBack,
  backLabel = 'Back',
  start,
  end,
  alignStart = false,
  className,
}: AppBarProps) {
  return (
    <header className={cx('sg-app-bar', alignStart && 'sg-app-bar--start-aligned', className)}>
      <div className="sg-app-bar__slot">
        {start ??
          (onBack ? (
            <IconButton
              aria-label={backLabel}
              onPress={onBack}
              icon={<ChevronIcon direction="start" />}
            />
          ) : null)}
      </div>
      {title ? <h1 className="sg-app-bar__title sg-t-title">{title}</h1> : <div style={{ flex: 1 }} />}
      <div className="sg-app-bar__slot sg-app-bar__slot--end">{end}</div>
    </header>
  );
}
AppBar.displayName = 'AppBar';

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

export function BottomNav({
  items,
  selectedId,
  onSelect,
  className,
  ...aria
}: BottomNavProps) {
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
            {item.icon}
            <span>{item.label}</span>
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
