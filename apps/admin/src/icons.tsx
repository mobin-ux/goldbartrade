import type { ReactNode } from 'react';

/** Admin icons, drawn exactly as in the Admin* boards (24 grid, 1.75 stroke, round caps). */
function Svg({ size = 20, children }: { size?: number | undefined; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

type IconProps = { size?: number | undefined };

export const DashboardIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <rect x="3" y="3" width="7" height="7" rx="2" />
    <rect x="14" y="3" width="7" height="7" rx="2" />
    <rect x="3" y="14" width="7" height="7" rx="2" />
    <rect x="14" y="14" width="7" height="7" rx="2" />
  </Svg>
);
export const DeskIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M8 4v15" />
    <path d="M4.5 7.5 8 4l3.5 3.5" />
    <path d="M16 20V5" />
    <path d="M12.5 16.5 16 20l3.5-3.5" />
  </Svg>
);
export const OrdersIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2z" />
    <path d="M9 8h6M9 11.5h6M9 15h3.5" />
  </Svg>
);
export const PricingIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z" />
    <circle cx="8" cy="8" r="1.5" />
  </Svg>
);
export const MarketIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);
export const HedgeIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M12 4v16" />
    <path d="M8 20h8" />
    <path d="M5 7h14" />
    <path d="M5 7 2.5 13.5a2.5 2.5 0 0 0 5 0z" />
    <path d="M19 7l-2.5 6.5a2.5 2.5 0 0 0 5 0z" />
  </Svg>
);
export const CounterpartiesIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </Svg>
);
export const TreasuryIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <rect x="3" y="3" width="18" height="16" rx="3" />
    <circle cx="12" cy="11" r="4" />
    <path d="M12 7v1.5M12 13.5V15M8 11h1.5M14.5 11H16" />
    <path d="M7 19v2M17 19v2" />
  </Svg>
);
export const DepositsIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M12 4v10.5" />
    <path d="M7.5 10 12 14.5 16.5 10" />
    <path d="M4 16.5v2A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-2" />
  </Svg>
);
export const WithdrawalsIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M12 14.5V4" />
    <path d="M7.5 8.5 12 4l4.5 4.5" />
    <path d="M4 16.5v2A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-2" />
  </Svg>
);
export const DeliveryIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M12 3 4 7v10l8 4 8-4V7z" />
    <path d="M4 7l8 4 8-4" />
    <path d="M12 11v10" />
  </Svg>
);
export const ReconcileIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M7 4 3 8l4 4" />
    <path d="M3 8h13" />
    <path d="M17 12l4 4-4 4" />
    <path d="M21 16H8" />
  </Svg>
);
export const CustomersIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" />
    <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" />
    <path d="M18.5 14.8c1.7.7 2.7 2.4 3 5.2" />
  </Svg>
);
export const KycIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <circle cx="9" cy="11" r="2" />
    <path d="M6 16a3 3 0 0 1 6 0" />
    <path d="M14.5 10h3.5M14.5 13.5h3.5" />
  </Svg>
);
export const SupportIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2" />
    <rect x="3.5" y="13.5" width="4" height="6" rx="1.5" />
    <rect x="16.5" y="13.5" width="4" height="6" rx="1.5" />
    <path d="M18.5 19.5a3 3 0 0 1-3 2H13" />
  </Svg>
);
export const FinanceIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17a1 1 0 0 1 1 1v2" />
    <path d="M4 7.5V18a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 1 4 7.5Z" />
    <path d="M16 14h.5" />
  </Svg>
);
export const ReportsIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M3.5 17 9 11.5l4 4L20.5 8" />
    <path d="M15 8h5.5v5.5" />
  </Svg>
);
export const ApprovalsIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5 1.6 0 3 .5 4.1 1.4" />
    <path d="M15.5 18l2 2 4-4" />
  </Svg>
);
export const BroadcastIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M4 10v4a1 1 0 0 0 1 1h2l6 4V5L7 9H5a1 1 0 0 0-1 1z" />
    <path d="M17 9a4 4 0 0 1 0 6" />
  </Svg>
);
export const SettingsIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </Svg>
);
export const StaffIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M12 3 5 6v5.5c0 4.3 3 7.8 7 9.5 4-1.7 7-5.2 7-9.5V6z" />
    <path d="m9 12 2.2 2.2L15.5 10" />
  </Svg>
);
export const AuditIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
  </Svg>
);
export const LogoutIcon = ({ size }: IconProps) => (
  <Svg size={size}>
    <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
    <path d="M10 8l-4 4 4 4" />
    <path d="M6 12h10" />
  </Svg>
);
export const SearchIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m20 20-4.4-4.4" />
  </Svg>
);
export const BellIcon = ({ size = 22 }: IconProps) => (
  <Svg size={size}>
    <path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15z" />
    <path d="M10 20.5a2 2 0 0 0 4 0" />
  </Svg>
);
export const PowerIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="M12 3v8" />
    <path d="M6.3 6.8a8 8 0 1 0 11.4 0" />
  </Svg>
);
export const PencilIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="M4 20h4L19 9l-4-4L4 16z" />
    <path d="M13.5 6.5l4 4" />
  </Svg>
);
export const CheckCircleIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="9" />
    <path d="m8 12.5 3 3 5-6" />
  </Svg>
);
export const CheckIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Svg>
);
export const CloseIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Svg>
);
export const InfoIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5.5" />
    <path d="M12 7.6v.2" />
  </Svg>
);
export const DownloadIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="M12 4v11" />
    <path d="M7 10l5 5 5-5" />
    <path d="M5 20h14" />
  </Svg>
);
export const UploadIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="M12 16V4" />
    <path d="M7 9l5-5 5 5" />
    <path d="M5 20h14" />
  </Svg>
);
export const FileIcon = ({ size = 20 }: IconProps) => (
  <Svg size={size}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5" />
    <path d="M9 13h6M9 17h4" />
  </Svg>
);
export const WarningIcon = ({ size = 20 }: IconProps) => (
  <Svg size={size}>
    <path d="M10.3 4.2 2.6 17.5a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z" />
    <path d="M12 9.5v4" />
    <path d="M12 16.8v.2" />
  </Svg>
);
export const AlertCircleIcon = ({ size = 20 }: IconProps) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5v5.5" />
    <path d="M12 16.4v.2" />
  </Svg>
);
/** Points to the reading direction's end (left in RTL). */
export const ChevronIcon = ({ size = 16 }: IconProps) => (
  <Svg size={size}>
    <path d="m14.5 6-6 6 6 6" />
  </Svg>
);
export const LockIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <rect x="5" y="10.5" width="14" height="10" rx="2" />
    <path d="M8 10.5v-3a4 4 0 0 1 8 0v3" />
  </Svg>
);
export const XCircleIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="9" />
    <path d="m9.2 9.2 5.6 5.6M14.8 9.2l-5.6 5.6" />
  </Svg>
);
/** Chevron pointing to the start side in RTL (the boards' "previous page"). */
export const ChevronStartIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="m9.5 6 6 6-6 6" />
  </Svg>
);
export const ChevronDownIcon = ({ size = 16 }: IconProps) => (
  <Svg size={size}>
    <path d="m6 9 6 6 6-6" />
  </Svg>
);
/** AdminOrderDetail back link (points to the start side in RTL). */
export const BackIcon = ({ size = 16 }: IconProps) => (
  <Svg size={size}>
    <path d="M5 12h14" />
    <path d="M13 6l6 6-6 6" />
  </Svg>
);
export const PrintIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="M7 9V3h10v6" />
    <path d="M7 14h10v7H7z" />
    <rect x="3" y="9" width="18" height="8" rx="2" />
  </Svg>
);
export const EyeIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);
export const PlusIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);
export const CalendarIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
    <path d="M3.5 10h17" />
    <path d="M8 3v4M16 3v4" />
  </Svg>
);
export const BankIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="M3 9.5 12 4l9 5.5" />
    <path d="M5 10.5v7M9.7 10.5v7M14.3 10.5v7M19 10.5v7" />
    <path d="M3.5 20.5h17" />
  </Svg>
);
export const ZoomIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m20 20-4.4-4.4" />
  </Svg>
);
export const RotateIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="M20 11a8 8 0 0 0-14.3-4.3L4 8.5" />
    <path d="M4 4v4.5h4.5" />
    <path d="M4 13a8 8 0 0 0 14.3 4.3L20 15.5" />
    <path d="M20 20v-4.5h-4.5" />
  </Svg>
);

export const MessageIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v10a1.5 1.5 0 0 1-1.5 1.5H9l-5 4z" />
    <path d="M8 9h8M8 12.5h5" />
  </Svg>
);

export const BlockIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="9" />
    <path d="M5.6 5.6l12.8 12.8" />
  </Svg>
);

export const CircleIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="9" />
  </Svg>
);

export const ShieldCheckIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="M12 3 5 6v5.5c0 4.3 3 7.8 7 9.5 4-1.7 7-5.2 7-9.5V6z" />
    <path d="m9 12 2.2 2.2L15.5 10" />
  </Svg>
);

export const PercentIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="M19 5 5 19" />
    <circle cx="7" cy="7" r="2.5" />
    <circle cx="17" cy="17" r="2.5" />
  </Svg>
);

export const PlugIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <path d="M9 3v5M15 3v5" />
    <path d="M6 8h12v3a6 6 0 0 1-12 0z" />
    <path d="M12 17v4" />
  </Svg>
);

export const MoreIcon = ({ size = 18 }: IconProps) => (
  <Svg size={size}>
    <circle cx="5" cy="12" r="0.9" />
    <circle cx="12" cy="12" r="0.9" />
    <circle cx="19" cy="12" r="0.9" />
  </Svg>
);
