import type { ReactNode, SVGProps } from 'react';
import { cx } from './utils.js';

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'ref' | 'children'> {
  /** Pixel size (square). Defaults to the 24px design grid. */
  size?: number | string;
  /** Accessible name. When omitted the icon is decorative (aria-hidden). */
  title?: string;
}

function createIcon(displayName: string, paths: ReactNode) {
  function Icon({ size = 24, title, className, ...rest }: IconProps) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        role={title ? 'img' : undefined}
        aria-hidden={title ? undefined : true}
        focusable="false"
        className={cx('sg-icon', className)}
        {...rest}
      >
        {title ? <title>{title}</title> : null}
        {paths}
      </svg>
    );
  }
  Icon.displayName = displayName;
  return Icon;
}

export const HomeIcon = createIcon(
  'HomeIcon',
  <path d="M3.5 10.8 12 4l8.5 6.8V19a1.5 1.5 0 0 1-1.5 1.5h-3.5V14h-7v6.5H5A1.5 1.5 0 0 1 3.5 19z" />,
);

export const WalletIcon = createIcon(
  'WalletIcon',
  <>
    <path d="M4 7v10a2 2 0 0 0 2 2h12.5a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 18.5 8H6a2 2 0 0 1-2-1 2 2 0 0 1 2-2h11" />
    <path d="M16 13.5h.01" />
  </>,
);

export const TradeIcon = createIcon(
  'TradeIcon',
  <>
    <path d="M7 4 3.5 7.5 7 11" />
    <path d="M3.5 7.5h17" />
    <path d="m17 13 3.5 3.5L17 20" />
    <path d="M20.5 16.5h-17" />
  </>,
);

export const ListIcon = createIcon(
  'ListIcon',
  <path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />,
);

export const UserIcon = createIcon(
  'UserIcon',
  <>
    <circle cx="12" cy="8" r="3.5" />
    <path d="M5 20a7 7 0 0 1 14 0" />
  </>,
);

export const BellIcon = createIcon(
  'BellIcon',
  <>
    <path d="M6 10.5a6 6 0 0 1 12 0c0 4 1.5 5.5 2 6.5H4c.5-1 2-2.5 2-6.5z" />
    <path d="M10 20a2 2 0 0 0 4 0" />
  </>,
);

export const CheckIcon = createIcon('CheckIcon', <path d="m5 12.5 4.5 4.5L19 7.5" />);

export const CloseIcon = createIcon('CloseIcon', <path d="M6 6l12 12M18 6 6 18" />);

export const PlusIcon = createIcon('PlusIcon', <path d="M12 5v14M5 12h14" />);

export const ArrowUpIcon = createIcon('ArrowUpIcon', <path d="M12 19V5M6 11l6-6 6 6" />);

export const ArrowDownIcon = createIcon('ArrowDownIcon', <path d="M12 5v14M6 13l6 6 6-6" />);

const ChevronBase = createIcon('ChevronBase', <path d="m9 5 7 7-7 7" />);

export type ChevronDirection = 'start' | 'end' | 'up' | 'down';

export interface ChevronIconProps extends IconProps {
  /**
   * Logical direction. `end` points toward the inline-end edge (right in LTR,
   * left in RTL), `start` the opposite — the glyph mirrors automatically.
   */
  direction?: ChevronDirection;
}

export function ChevronIcon({ direction = 'end', className, ...rest }: ChevronIconProps) {
  return <ChevronBase className={cx(`sg-chev-${direction}`, className)} {...rest} />;
}
ChevronIcon.displayName = 'ChevronIcon';
