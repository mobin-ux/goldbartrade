import { newIdempotencyKey } from '@sharghi/contracts';
import { t } from '@sharghi/i18n';
import { Button, IconButton, Icons } from '@sharghi/ui';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { staffApi } from './api.js';
import { HealthStrip } from './HealthStrip.js';
import { STAGING_TOOLS } from './pages/staging-sms.js';

export const NAV_GROUPS = [
  { id: 'dashboard', to: '/', label: t('admin.dashboard'), icon: <Icons.Home /> },
  { id: 'desk', to: '/desk', label: t('admin.desk'), icon: <Icons.Trade /> },
  { id: 'orders', to: '/orders', label: t('admin.orders'), icon: <Icons.List /> },
  { id: 'pricing', to: '/pricing', label: t('admin.pricing'), icon: <Icons.Wallet /> },
  { id: 'market', to: '/market', label: t('admin.market'), icon: <Icons.Bell /> },
  { id: 'hedging', to: '/hedging', label: t('admin.hedge'), icon: <Icons.Trade /> },
  { id: 'counterparties', to: '/counterparties', label: t('admin.counterparties'), icon: <Icons.User /> },
  { id: 'treasury', to: '/treasury', label: t('admin.treasury'), icon: <Icons.Wallet /> },
  { id: 'deposits', to: '/deposits', label: t('admin.deposits'), icon: <Icons.ArrowDown /> },
  { id: 'withdrawals', to: '/withdrawals', label: t('admin.withdrawals'), icon: <Icons.ArrowUp /> },
  { id: 'reconciliation', to: '/reconciliation', label: t('admin.reconcile'), icon: <Icons.Check /> },
  { id: 'finance', to: '/finance', label: t('admin.finance'), icon: <Icons.List /> },
  { id: 'reports', to: '/reports', label: t('admin.reports'), icon: <Icons.List /> },
  { id: 'customers', to: '/customers', label: t('admin.customers'), icon: <Icons.User /> },
  { id: 'kyc', to: '/kyc', label: t('admin.kyc'), icon: <Icons.Check /> },
  { id: 'settings', to: '/settings', label: t('admin.settings'), icon: <Icons.Bell /> },
] as const;

/** Staging builds (VITE_STAGING=1) also link the test SMS inbox; production builds never do. */
const NAV_ITEMS: ReadonlyArray<{ id: string; to: (typeof NAV_GROUPS)[number]['to'] | '/staging/sms'; label: string; icon: ReactNode }> = STAGING_TOOLS
  ? [...NAV_GROUPS, { id: 'staging-sms', to: '/staging/sms', label: t('admin.stagingSms'), icon: <Icons.Bell /> }]
  : NAV_GROUPS;

export function Shell() {
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();

  async function logout() {
    try {
      await staffApi('/v1/staff/auth/logout', { method: 'POST', body: {}, idempotencyKey: newIdempotencyKey() });
    } finally {
      void navigate({ to: '/login' });
    }
  }

  if (pathname === '/login') {
    return (
      <div className="sg-root admin admin--centered">
        <Outlet />
      </div>
    );
  }

  return (
    <div className="sg-root admin" data-sidebar-open={open}>
      <header className="admin__header">
        <IconButton
          className="admin__menu-button"
          aria-label={t('admin.dashboard')}
          icon={open ? <Icons.Close /> : <Icons.List />}
          onPress={() => setOpen((v) => !v)}
        />
        <span className="admin__brand sg-t-title">{t('app.name')}</span>
        <HealthStrip />
        <Button variant="ghost" size="sm" onPress={() => void logout()}>
          {t('admin.logout')}
        </Button>
      </header>

      <div className="admin__body">
        <nav className="admin__sidebar" aria-label={t('app.name')}>
          <ul className="admin__nav">
            {NAV_ITEMS.map((item) => {
              const active = item.to === '/' ? pathname === '/' : pathname.startsWith(item.to);
              return (
                <li key={item.id}>
                  <Link
                    to={item.to}
                    className="admin__nav-link sg-focusable sg-t-body-strong"
                    {...(active ? { 'aria-current': 'page' as const } : {})}
                    onClick={() => setOpen(false)}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        {open ? (
          <button
            type="button"
            className="admin__scrim"
            aria-label={t('admin.dashboard')}
            onClick={() => setOpen(false)}
          />
        ) : null}
        <main className="admin__main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
