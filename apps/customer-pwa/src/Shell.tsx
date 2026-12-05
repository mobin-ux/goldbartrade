import { t } from '@sharghi/i18n';
import {
  BottomNav,
  HomeIcon,
  ReceiptIcon,
  TradeIcon,
  UserIcon,
  WalletIcon,
  type BottomNavItem,
} from '@sharghi/ui';
import { Outlet, useNavigate, useRouterState } from '@tanstack/react-router';

export const NAV_TABS = [
  { id: 'home', to: '/', label: t('nav.home'), icon: <HomeIcon size={22} /> },
  { id: 'assets', to: '/assets', label: t('nav.assets'), icon: <WalletIcon size={22} /> },
  { id: 'trade', to: '/trade', label: t('nav.trade'), icon: <TradeIcon size={22} /> },
  {
    id: 'transactions',
    to: '/transactions',
    label: t('nav.transactions'),
    icon: <ReceiptIcon size={22} />,
  },
  { id: 'account', to: '/account', label: t('nav.account'), icon: <UserIcon size={22} /> },
] as const;

const items: readonly BottomNavItem[] = NAV_TABS.map(({ id, label, icon }) => ({
  id,
  label,
  icon,
}));

/** The 480px app column. Each screen draws its own header; the bottom nav is on the five tabs only. */
export function Shell() {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const active = NAV_TABS.find((tab) => tab.to === pathname);

  return (
    <div className="sg-root app" data-app="1">
      <Outlet />
      {active ? (
        <BottomNav
          items={items}
          selectedId={active.id}
          aria-label={t('nav.main')}
          onSelect={(id) => {
            const tab = NAV_TABS.find((x) => x.id === id);
            if (tab) void navigate({ to: tab.to });
          }}
        />
      ) : null}
    </div>
  );
}
