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
  <>
    <path d="M3.5 10.5 12 3.5l8.5 7" />
    <path d="M5.5 9v10.5a1 1 0 0 0 1 1H10v-6h4v6h3.5a1 1 0 0 0 1-1V9" />
  </>,
);

export const WalletIcon = createIcon(
  'WalletIcon',
  <>
    <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17a1 1 0 0 1 1 1v2" />
    <path d="M4 7.5V18a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 1 4 7.5Z" />
    <path d="M16 14h.5" />
  </>,
);

export const TradeIcon = createIcon(
  'TradeIcon',
  <>
    <path d="M8 4v15" />
    <path d="M4.5 7.5 8 4l3.5 3.5" />
    <path d="M16 20V5" />
    <path d="M12.5 16.5 16 20l3.5-3.5" />
  </>,
);

export const ListIcon = createIcon(
  'ListIcon',
  <path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />,
);

export const UserIcon = createIcon(
  'UserIcon',
  <>
    <circle cx="12" cy="8" r="4" />
    <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
  </>,
);

export const BellIcon = createIcon(
  'BellIcon',
  <>
    <path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15z" />
    <path d="M10 20.5a2 2 0 0 0 4 0" />
  </>,
);

export const CheckIcon = createIcon('CheckIcon', <path d="m5 12.5 4.5 4.5L19 7.5" />);

export const CloseIcon = createIcon('CloseIcon', <path d="M6 6l12 12M18 6 6 18" />);

export const PlusIcon = createIcon('PlusIcon', <path d="M12 5v14M5 12h14" />);

export const ArrowUpIcon = createIcon('ArrowUpIcon', <path d="M12 19V5M6 11l6-6 6 6" />);

export const ArrowDownIcon = createIcon('ArrowDownIcon', <path d="M12 5v14M6 13l6 6 6-6" />);

// Design glyph `m14.5 6-6 6 6 6` drawn pointing to the physical right; `.sg-chev-*` mirrors it.
const ChevronBase = createIcon('ChevronBase', <path d="m9.5 6 6 6-6 6" />);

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

/* ───────── Design-board icons (paths copied from design/project/*.dc.html) ───────── */

export const EyeIcon = createIcon(
  'EyeIcon',
  <>
    <path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z" />
    <circle cx="12" cy="12" r="3" />
  </>,
);

export const EyeOffIcon = createIcon(
  'EyeOffIcon',
  <>
    <path d="M3 3l18 18" />
    <path d="M10.6 5.1Q11.3 5 12 5c6 0 9.5 7 9.5 7a16 16 0 0 1-2.7 3.6" />
    <path d="M6.4 6.4C3.9 8.2 2.5 12 2.5 12S6 19 12 19a9 9 0 0 0 5.5-1.9" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
  </>,
);

/** Three stacked bars: melted gold (طلای آب‌شده / ۱۸ عیار). */
export const GoldIcon = createIcon(
  'GoldIcon',
  <>
    <path d="M7.5 11 9.2 6h5.6l1.7 5z" />
    <path d="M3 18.5 4.7 13.5h5.6l1.7 5z" />
    <path d="M12 18.5l1.7-5h5.6l1.7 5z" />
  </>,
);

/** Emami coin. */
export const CoinIcon = createIcon(
  'CoinIcon',
  <>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="5.25" />
  </>,
);

export const BuyGoldIcon = createIcon(
  'BuyGoldIcon',
  <>
    <path d="M3.5 20 5.7 13.5h12.6l2.2 6.5z" />
    <path d="M12 3.5v6.5M8.75 6.75h6.5" />
  </>,
);

export const SellGoldIcon = createIcon(
  'SellGoldIcon',
  <>
    <path d="M3.5 20 5.7 13.5h12.6l2.2 6.5z" />
    <path d="M8.75 6.75h6.5" />
  </>,
);

export const DepositIcon = createIcon(
  'DepositIcon',
  <>
    <path d="M12 4v10.5" />
    <path d="M7.5 10 12 14.5 16.5 10" />
    <path d="M4 16.5v2A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-2" />
  </>,
);

export const WithdrawIcon = createIcon(
  'WithdrawIcon',
  <>
    <path d="M12 14.5V4" />
    <path d="M7.5 8.5 12 4l4.5 4.5" />
    <path d="M4 16.5v2A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-2" />
  </>,
);

/** Receipt: the transactions tab. */
export const ReceiptIcon = createIcon(
  'ReceiptIcon',
  <>
    <path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2z" />
    <path d="M9 8h6M9 11.5h6M9 15h3.5" />
  </>,
);

/** Solid 8-grid triangle used beside a price change (up = rise). */
export function TriangleIcon({ direction, size = 7 }: { direction: 'up' | 'down'; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 8 8"
      aria-hidden="true"
      focusable="false"
      className="sg-icon"
    >
      <path d={direction === 'up' ? 'M4 1 7.5 7h-7z' : 'M4 7 .5 1h7z'} fill="currentColor" />
    </svg>
  );
}
TriangleIcon.displayName = 'TriangleIcon';

/** Back: on the RTL boards the arrow points right (inline-start); mirrored for LTR. */
export const BackIcon = createIcon(
  'BackIcon',
  <>
    <path d="M5 12h14" />
    <path d="M13 6l6 6-6 6" />
  </>,
);

export const SettingsIcon = createIcon(
  'SettingsIcon',
  <>
    <circle cx="12" cy="12" r="3" />
    <circle cx="12" cy="12" r="7" />
    <path d="M12 2.5V5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.75 1.75M16.95 16.95l1.75 1.75M5.3 18.7l1.75-1.75M16.95 7.05l1.75-1.75" />
  </>,
);

/** Transactions: a buy (arrow into the bottom-left corner). Drawn as on the boards, not mirrored. */
export const BuyArrowIcon = createIcon(
  'BuyArrowIcon',
  <>
    <path d="M17 7 7 17" />
    <path d="M7 9v8h8" />
  </>,
);

/** Transactions: a sale (arrow out of the top-right corner). */
export const SellArrowIcon = createIcon(
  'SellArrowIcon',
  <>
    <path d="M7 17 17 7" />
    <path d="M9 7h8v8" />
  </>,
);

/** Two opposite arrows: the trade tab and the amount box's unit switch. */
export const SwapIcon = TradeIcon;

export const MinusIcon = createIcon('MinusIcon', <path d="M5 12h14" />);

/** Circled ×: clears an input. */
export const ClearIcon = createIcon(
  'ClearIcon',
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="m9.2 9.2 5.6 5.6M14.8 9.2l-5.6 5.6" />
  </>,
);

export const AlertCircleIcon = createIcon(
  'AlertCircleIcon',
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5v5.5" />
    <path d="M12 16.4v.2" />
  </>,
);

/** PriceDetail.dc.html header: make a price alert. */
export const AlarmIcon = createIcon(
  'AlarmIcon',
  <>
    <circle cx="12" cy="13" r="7.5" />
    <path d="M12 9v4l2.5 1.5" />
    <path d="M4.5 4.5 2.5 6.5" />
    <path d="M19.5 4.5l2 2" />
  </>,
);

export const InfoIcon = createIcon(
  'InfoIcon',
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5.5" />
    <path d="M12 7.6v.2" />
  </>,
);

export const WarningIcon = createIcon(
  'WarningIcon',
  <>
    <path d="M10.3 4.2 2.6 17.5a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z" />
    <path d="M12 9.5v4" />
    <path d="M12 16.8v.2" />
  </>,
);

export const ClockIcon = createIcon(
  'ClockIcon',
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </>,
);

export const LockIcon = createIcon(
  'LockIcon',
  <>
    <rect x="5" y="10.5" width="14" height="10" rx="2" />
    <path d="M8 10.5v-3a4 4 0 0 1 8 0v3" />
  </>,
);

export const RefreshIcon = createIcon(
  'RefreshIcon',
  <>
    <path d="M20 11a8 8 0 0 0-14.3-4.3L4 8.5" />
    <path d="M4 4v4.5h4.5" />
    <path d="M4 13a8 8 0 0 0 14.3 4.3L20 15.5" />
    <path d="M20 20v-4.5h-4.5" />
  </>,
);

export const BankIcon = createIcon(
  'BankIcon',
  <>
    <path d="M3 9.5 12 4l9 5.5" />
    <path d="M5 10.5v7M9.7 10.5v7M14.3 10.5v7M19 10.5v7" />
    <path d="M3.5 20.5h17" />
  </>,
);

export const CardIcon = createIcon(
  'CardIcon',
  <>
    <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
    <path d="M3 10h18" />
    <path d="M7 14.5h4" />
  </>,
);

export const CopyIcon = createIcon(
  'CopyIcon',
  <>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </>,
);

/** Delivery.dc.html / Wallet.dc.html: physical delivery (a box). */
export const DeliveryIcon = createIcon(
  'DeliveryIcon',
  <>
    <path d="M12 3 4 7v10l8 4 8-4V7z" />
    <path d="M4 7l8 4 8-4" />
    <path d="M12 11v10" />
  </>,
);

/** Delivery.dc.html: the gallery (a shop front). */
export const StoreIcon = createIcon(
  'StoreIcon',
  <>
    <path d="M4 9.5 5.5 4h13L20 9.5" />
    <path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0" />
    <path d="M5.5 12.5V20h13v-7.5" />
    <path d="M10 20v-4.5h4V20" />
  </>,
);

export const CalendarIcon = createIcon(
  'CalendarIcon',
  <>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
    <path d="M3.5 10h17" />
    <path d="M8 3v4M16 3v4" />
  </>,
);

export const ShieldCheckIcon = createIcon(
  'ShieldCheckIcon',
  <>
    <path d="M12 3 5 6v5.5c0 4.3 3 7.8 7 9.5 4-1.7 7-5.2 7-9.5V6z" />
    <path d="m9 12 2.2 2.2L15.5 10" />
  </>,
);

export const TrashIcon = createIcon(
  'TrashIcon',
  <>
    <path d="M4 7h16" />
    <path d="M10 11v6M14 11v6" />
    <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
    <path d="M9 7V4.5h6V7" />
  </>,
);

export const CheckCircleIcon = createIcon(
  'CheckCircleIcon',
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="m8 12.5 3 3 5-6" />
  </>,
);

/** Mobile handset (Login.dc.html phone field). */
export const PhoneIcon = createIcon(
  'PhoneIcon',
  <>
    <rect x="6.5" y="3" width="11" height="18" rx="2.5" />
    <path d="M11 17.5h2" />
  </>,
);

/** Pencil (Otp.dc.html "edit number"). */
export const PencilIcon = createIcon(
  'PencilIcon',
  <>
    <path d="M4 20h4L19 9l-4-4L4 16z" />
    <path d="M13.5 6.5l4 4" />
  </>,
);

/** Door with an arrow leaving it (Profile.dc.html sign-out). Mirrored in LTR by the caller if needed. */
export const LogoutIcon = createIcon(
  'LogoutIcon',
  <>
    <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
    <path d="M10 8l-4 4 4 4" />
    <path d="M6 12h10" />
  </>,
);

/** Camera (Verification.dc.html level 3 and its upgrade button). */
export const CameraIcon = createIcon(
  'CameraIcon',
  <>
    <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2L9 4.5h6L16.5 7h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
    <circle cx="12" cy="12.5" r="3.5" />
  </>,
);

/** Magnifier (Support.dc.html FAQ search). */
export const SearchIcon = createIcon(
  'SearchIcon',
  <>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m20 20-4.4-4.4" />
  </>,
);

/** Telephone receiver (Support.dc.html "تماس تلفنی"). */
export const CallIcon = createIcon('CallIcon', <path d="M5 4h3.5l1.5 4-2 1.5a11 11 0 0 0 6.5 6.5l1.5-2 4 1.5V19a1.5 1.5 0 0 1-1.5 1.5A16 16 0 0 1 3.5 5.5 1.5 1.5 0 0 1 5 4z" />);

/** Speech bubble (Support.dc.html "ارسال تیکت"). */
export const ChatIcon = createIcon(
  'ChatIcon',
  <>
    <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v10a1.5 1.5 0 0 1-1.5 1.5H9l-5 4z" />
    <path d="M8 9h8M8 12.5h5" />
  </>,
);
