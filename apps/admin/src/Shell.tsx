import { t } from '@sharghi/i18n';
import { IconButton, Icons } from '@sharghi/ui';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import { useState } from 'react';
import { HealthStrip } from './HealthStrip.js';

export const NAV_GROUPS = [
  { id: 'dashboard', to: '/', label: t('admin.dashboard'), icon: <Icons.Home /> },
  { id: 'desk', to: '/desk', label: t('admin.desk'), icon: <Icons.Trade /> },
  { id: 'orders', to: '/orders', label: t('admin.orders'), icon: <Icons.List /> },
  { id: 'pricing', to: '/pricing', label: t('admin.pricing'), icon: <Icons.Wallet /> },
  { id: 'customers', to: '/customers', label: t('admin.customers'), icon: <Icons.User /> },
  { id: 'settings', to: '/settings', label: t('admin.settings'), icon: <Icons.Bell /> },
] as const;

export function Shell() {
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });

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
      </header>

      <div className="admin__body">
        <nav className="admin__sidebar" aria-label={t('app.name')}>
          <ul className="admin__nav">
            {NAV_GROUPS.map((item) => {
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
