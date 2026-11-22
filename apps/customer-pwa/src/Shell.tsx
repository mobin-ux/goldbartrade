import { t } from '@sharghi/i18n';
import { AppBar, BottomNav, IconButton, Icons, type BottomNavItem } from '@sharghi/ui';
import { Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { HealthAlert } from './HealthAlert.js';

export const NAV_TABS = [
  { id: 'home', to: '/', label: t('nav.home'), icon: <Icons.Home /> },
  { id: 'assets', to: '/assets', label: t('nav.assets'), icon: <Icons.Wallet /> },
  { id: 'trade', to: '/trade', label: t('nav.trade'), icon: <Icons.Trade /> },
  { id: 'transactions', to: '/transactions', label: t('nav.transactions'), icon: <Icons.List /> },
  { id: 'account', to: '/account', label: t('nav.account'), icon: <Icons.User /> },
] as const;

const items: readonly BottomNavItem[] = NAV_TABS.map(({ id, label, icon }) => ({
  id,
  label,
  icon,
}));

export function Shell() {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const active = NAV_TABS.find((tab) => (tab.to === '/' ? pathname === '/' : pathname.startsWith(tab.to)));
  const signedOut = pathname === '/login' || pathname === '/otp';

  return (
    <div className="sg-root app">
      <AppBar
        title={t('app.name')}
        {...(signedOut
          ? {}
          : {
              end: (
                <IconButton aria-label={t('notifications.title')} icon={<Icons.Bell />} onPress={() => void navigate({ to: '/notifications' })} />
              ),
            })}
      />
      <main className="app__main">
        <HealthAlert />
        <Outlet />
      </main>
      {signedOut ? null : <BottomNav
        items={items}
        selectedId={active?.id ?? 'home'}
        aria-label={t('app.name')}
        onSelect={(id) => {
          const tab = NAV_TABS.find((x) => x.id === id);
          if (tab) void navigate({ to: tab.to });
        }}
      />}
    </div>
  );
}
