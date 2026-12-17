import { newIdempotencyKey, type StaffShell } from '@sharghi/contracts';
import { fillMessage, formatToman, formatTehranJalali, t, toPersianDigits, type MessageKey } from '@sharghi/i18n';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { staffApi, useStaffQuery } from './api.js';
import * as I from './icons.js';
import { STAGING_TOOLS } from './pages/staging-sms.js';

type CountKey = keyof StaffShell['counts'];

interface NavItem {
  id: string;
  to: string;
  label: MessageKey;
  icon: ReactNode;
  /** Shell count shown as the badge; `danger` items use the red badge (desk queue). */
  count?: CountKey;
  danger?: boolean;
}

interface NavGroup {
  id: string;
  title?: MessageKey;
  items: NavItem[];
}

/** The side menu exactly as on every Admin* board: five titled groups under the dashboard. */
export const NAV_GROUPS: readonly NavGroup[] = [
  { id: 'main', items: [{ id: 'dashboard', to: '/', label: 'admin.nav.dashboard', icon: <I.DashboardIcon /> }] },
  {
    id: 'trading',
    title: 'admin.nav.group.trading',
    items: [
      { id: 'desk', to: '/desk', label: 'admin.nav.desk', icon: <I.DeskIcon />, count: 'desk', danger: true },
      { id: 'orders', to: '/orders', label: 'admin.nav.orders', icon: <I.OrdersIcon /> },
      { id: 'pricing', to: '/pricing', label: 'admin.nav.pricing', icon: <I.PricingIcon /> },
      { id: 'market', to: '/market', label: 'admin.nav.market', icon: <I.MarketIcon /> },
      { id: 'hedging', to: '/hedging', label: 'admin.nav.hedge', icon: <I.HedgeIcon /> },
      { id: 'counterparties', to: '/counterparties', label: 'admin.nav.counterparties', icon: <I.CounterpartiesIcon /> },
    ],
  },
  {
    id: 'money',
    title: 'admin.nav.group.money',
    items: [
      { id: 'treasury', to: '/treasury', label: 'admin.nav.treasury', icon: <I.TreasuryIcon /> },
      { id: 'deposits', to: '/deposits', label: 'admin.nav.deposits', icon: <I.DepositsIcon />, count: 'deposits' },
      { id: 'withdrawals', to: '/withdrawals', label: 'admin.nav.withdrawals', icon: <I.WithdrawalsIcon />, count: 'withdrawals' },
      { id: 'delivery', to: '/delivery', label: 'admin.nav.delivery', icon: <I.DeliveryIcon />, count: 'delivery' },
      { id: 'reconciliation', to: '/reconciliation', label: 'admin.nav.reconcile', icon: <I.ReconcileIcon /> },
    ],
  },
  {
    id: 'customers',
    title: 'admin.nav.group.customers',
    items: [
      { id: 'customers', to: '/customers', label: 'admin.nav.customers', icon: <I.CustomersIcon /> },
      { id: 'kyc', to: '/kyc', label: 'admin.nav.kyc', icon: <I.KycIcon />, count: 'kyc' },
      { id: 'support', to: '/support', label: 'admin.nav.support', icon: <I.SupportIcon />, count: 'support' },
    ],
  },
  {
    id: 'finance',
    title: 'admin.nav.group.finance',
    items: [
      { id: 'finance', to: '/finance', label: 'admin.nav.finance', icon: <I.FinanceIcon /> },
      { id: 'reports', to: '/reports', label: 'admin.nav.reports', icon: <I.ReportsIcon /> },
    ],
  },
  {
    id: 'system',
    title: 'admin.nav.group.system',
    items: [
      { id: 'approvals', to: '/approvals', label: 'admin.nav.approvals', icon: <I.ApprovalsIcon />, count: 'approvals' },
      { id: 'broadcast', to: '/broadcast', label: 'admin.nav.broadcast', icon: <I.BroadcastIcon /> },
      { id: 'settings', to: '/settings', label: 'admin.nav.settings', icon: <I.SettingsIcon /> },
      { id: 'staff', to: '/staff', label: 'admin.nav.staff', icon: <I.StaffIcon /> },
      { id: 'audit', to: '/audit', label: 'admin.nav.audit', icon: <I.AuditIcon /> },
      // staging builds (VITE_STAGING=1) also link the test SMS inbox; production builds never do
      ...(STAGING_TOOLS ? [{ id: 'staging-sms', to: '/staging/sms', label: 'admin.stagingSms' as const, icon: <I.BroadcastIcon /> }] : []),
    ],
  },
];

const isActive = (to: string, pathname: string): boolean => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`));

/** A mobile number goes to customers; anything else (order or tracking code) to orders. */
export function searchTarget(raw: string): { to: '/customers' | '/orders'; q: string } | null {
  const q = raw.trim();
  if (!q) return null;
  const digits = q.replace(/[\s-]/g, '').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
  return /^(\+98|0098|0)?9\d{9}$/.test(digits) ? { to: '/customers', q: digits } : { to: '/orders', q };
}

function initials(name: string): string {
  return [...name.trim()].slice(0, 2).join('');
}

function SideMenu({ shell, pathname, onLogout }: { shell: StaffShell | undefined; pathname: string; onLogout: () => void }) {
  return (
    <aside className="adm-side" aria-label={t('admin.nav.aria')}>
      <Link to="/" className="adm-brand" aria-label={t('admin.brand.aria')}>
        <span className="adm-brand__full">
          <span className="adm-brand__name">
            <span>{t('admin.brand.first')}</span>
            <span className="adm-brand__gold">{t('admin.brand.second')}</span>
          </span>
          <span className="adm-brand__tag">{t('admin.brand.tag')}</span>
        </span>
        <span className="adm-brand__short" aria-hidden="true">
          <span>{t('admin.brand.first')}</span>
          <span className="adm-brand__gold">{t('admin.brand.second')}</span>
        </span>
      </Link>
      <nav className="adm-nav" aria-label={t('admin.nav.aria')}>
        {NAV_GROUPS.map((group) => (
          <div key={group.id} className="adm-nav__group">
            {group.title ? <span className="adm-nav__title">{t(group.title)}</span> : null}
            {group.items.map((item) => {
              const count = item.count && shell ? shell.counts[item.count] : 0;
              const label = t(item.label);
              return (
                <Link
                  key={item.id}
                  to={item.to}
                  className="adm-nav__item"
                  aria-label={label}
                  title={label}
                  {...(isActive(item.to, pathname) ? { 'aria-current': 'page' as const } : {})}
                >
                  {item.icon}
                  <span className="adm-nav__label">{label}</span>
                  {count > 0 ? (
                    <span className={`adm-nav__count${item.danger ? ' adm-nav__count--danger' : ''}`}>{toPersianDigits(count)}</span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="adm-side__foot">
        <button type="button" className="adm-nav__item adm-nav__item--foot" aria-label={t('admin.nav.logoutAria')} title={t('admin.nav.logoutAria')} onClick={onLogout}>
          <I.LogoutIcon />
          <span className="adm-nav__label">{t('admin.nav.logout')}</span>
        </button>
      </div>
    </aside>
  );
}

function PriceTicker({ shell }: { shell: StaffShell }) {
  const labels: Record<string, MessageKey> = { GOLD_750: 'admin.top.gold', EMAMI_COIN: 'admin.top.coin' };
  return (
    <div className="adm-ticker" aria-label={t('admin.top.prices')}>
      {shell.prices.map((p) => (
        <span key={p.instrument} className={`adm-ticker__item${p.instrument === 'EMAMI_COIN' ? ' adm-ticker__item--xxl' : ''}`}>
          <span className="adm-ticker__name">{t(labels[p.instrument] ?? 'admin.top.gold')}</span>
          <span className="adm-ticker__pair">
            <span className="adm-ticker__side">{t('admin.top.buy')}</span>
            <span className="adm-ticker__value">{formatToman(BigInt(p.customerBuyToman))}</span>
          </span>
          <span className="adm-ticker__pair">
            <span className="adm-ticker__side">{t('admin.top.sell')}</span>
            <span className="adm-ticker__value">{formatToman(BigInt(p.customerSellToman))}</span>
          </span>
        </span>
      ))}
    </div>
  );
}

function MarketPill({ market }: { market: StaffShell['market'] }) {
  const time = (iso: string) => formatTehranJalali(new Date(iso), 'HH:mm');
  const note = market.open
    ? market.closesAt
      ? fillMessage(t('admin.top.until'), { time: time(market.closesAt) })
      : null
    : market.nextOpenAt
      ? fillMessage(t('admin.top.reopens'), { time: time(market.nextOpenAt) })
      : null;
  return (
    <span className="adm-market">
      <span className={`adm-market__dot${market.open ? '' : ' adm-market__dot--closed'}`} />
      <span className="adm-market__label">{market.open ? t('admin.top.open') : t('admin.top.closed')}</span>
      {note ? <span className="adm-market__note">{note}</span> : null}
    </span>
  );
}

function TopBar({ shell }: { shell: StaffShell | undefined }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const approvals = shell?.counts.approvals ?? 0;
  return (
    <header className="adm-top">
      <form
        role="search"
        className="adm-search"
        onSubmit={(e) => {
          e.preventDefault();
          const target = searchTarget(q);
          if (target) void navigate({ to: target.to, search: { q: target.q } });
        }}
      >
        <I.SearchIcon />
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('admin.top.search')} aria-label={t('admin.top.searchAria')} />
        <kbd className="adm-search__kbd" dir="ltr">
          Ctrl K
        </kbd>
      </form>
      <div className="adm-top__spacer" />
      {shell ? <PriceTicker shell={shell} /> : null}
      {shell ? <MarketPill market={shell.market} /> : null}
      <div className="adm-top__actions">
        <Link to="/approvals" className="adm-icon-btn" aria-label={fillMessage(t('admin.top.bellAria'), { n: toPersianDigits(approvals) })}>
          <I.BellIcon />
          {approvals > 0 ? <span className="adm-icon-btn__dot" /> : null}
        </Link>
        {shell ? (
          <span
            className="adm-me"
            role="img"
            aria-label={fillMessage(t('admin.top.accountAria'), { name: shell.staff.displayName, role: shell.staff.roleNameFa })}
          >
            <span className="adm-me__avatar" aria-hidden="true">
              {initials(shell.staff.displayName)}
            </span>
            <span className="adm-me__text" aria-hidden="true">
              <span className="adm-me__name">{shell.staff.displayName}</span>
              <span className="adm-me__role">{shell.staff.roleNameFa}</span>
            </span>
          </span>
        ) : null}
      </div>
    </header>
  );
}

function SignedInShell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const shell = useStaffQuery<{ shell: StaffShell }>(['staff-shell'], '/v1/staff/dashboard/shell', { refetchIntervalMs: 30_000 });

  async function logout() {
    try {
      await staffApi('/v1/staff/auth/logout', { method: 'POST', body: {}, idempotencyKey: newIdempotencyKey() });
    } finally {
      void navigate({ to: '/login' });
    }
  }

  return (
    <div className="sg-root adm">
      <SideMenu shell={shell.data?.shell} pathname={pathname} onLogout={() => void logout()} />
      <div className="adm-content">
        <TopBar shell={shell.data?.shell} />
        <main className="adm-main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export function Shell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  if (pathname === '/login' || pathname === '/password') {
    return (
      <div className="sg-root admin admin--centered">
        <Outlet />
      </div>
    );
  }
  return <SignedInShell />;
}
