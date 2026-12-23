import { t } from '@sharghi/i18n';
import {
  BottomNav,
  HomeIcon,
  ReceiptIcon,
  TradeIcon,
  UserIcon,
  WalletIcon,
  WarningIcon,
  type BottomNavItem,
} from '@sharghi/ui';
import { Outlet, useNavigate, useRouter, useRouterState } from '@tanstack/react-router';
import { useSyncExternalStore } from 'react';
import { passcodeLock } from './api.js';
import { entryState, withEntry } from './nav.js';
import { useOnline } from './online.js';
import { LockScreen } from './pages/lock.js';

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

/** Sign-in screens never sit behind the passcode lock. */
const OPEN_PATHS = new Set(['/login', '/otp']);

/** Shown over every screen while the phone has no connection; screen readers hear it when it appears. */
function OfflineStrip({ online }: { online: boolean }) {
  return (
    <div role="status" className={online ? undefined : 'app__offline'}>
      {online ? null : (
        <>
          <WarningIcon size={16} />
          <span>{t('common.offline')}</span>
        </>
      )}
    </div>
  );
}

/**
 * The 480px app column. Each screen draws its own header; the bottom nav is on the five tabs only.
 * While the server says this session waits for the passcode, the lock screen replaces the screen.
 */
export function Shell() {
  const navigate = useNavigate();
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const online = useOnline();
  const root = online ? 'sg-root app' : 'sg-root app app--offline';
  const locked = useSyncExternalStore(passcodeLock.subscribe, passcodeLock.isLocked);
  if (locked && !OPEN_PATHS.has(pathname)) {
    return (
      <div className={root} data-app="1">
        <OfflineStrip online={online} />
        <LockScreen />
      </div>
    );
  }
  /**
   * "Back" from any tab leads home, however many tabs were visited (as Android apps do): one tab takes
   * the place of another, and home is the entry under them. The open tab scrolls to its top.
   */
  function openTab(id: string) {
    const tab = NAV_TABS.find((x) => x.id === id);
    if (!tab) return;
    if (tab.to === pathname) {
      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
      return;
    }
    const overHome = pathname === '/' || entryState(router.history.location).overHome === true;
    if (tab.to === '/trade') void navigate({ to: tab.to });
    else if (tab.to !== '/') void navigate({ to: tab.to, replace: pathname !== '/', ...(overHome ? { state: withEntry({ overHome }) } : {}) });
    else if (overHome) router.history.back();
    else void navigate({ to: '/', replace: true });
  }

  const active = NAV_TABS.find((tab) => tab.to === pathname);

  return (
    <div className={root} data-app="1">
      <OfflineStrip online={online} />
      <Outlet />
      {active ? (
        <BottomNav
          items={items}
          selectedId={active.id}
          aria-label={t('nav.main')}
          onSelect={openTab}
        />
      ) : null}
    </div>
  );
}
