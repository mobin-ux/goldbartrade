import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { CounterpartiesPage } from './pages/counterparties.js';
import { CustomerDetailPage } from './pages/customer.js';
import { CustomersPage } from './pages/customers.js';
import { HedgePage } from './pages/hedge.js';
import { DashboardPage } from './pages/dashboard.js';
import { DepositsPage } from './pages/deposits.js';
import { DeskPage } from './pages/desk.js';
import { KycReviewPage } from './pages/kyc.js';
import { StaffLoginPage } from './pages/login.js';
import { MarketPage } from './pages/market.js';
import { OrderDetailPage, OrdersPage } from './pages/orders.js';
import { ApprovalsPage } from './pages/approvals.js';
import { AuditPage } from './pages/audit.js';
import { PasswordChangePage } from './pages/password.js';
import { SettingsPage } from './pages/settings.js';
import { StaffPage } from './pages/staff.js';
import { SupportPage } from './pages/support.js';
import { SoonPage } from './pages/common.js';
import { DeliveryPage } from './pages/delivery.js';
import { PricingPage } from './pages/pricing.js';
import { FinancePage } from './pages/finance.js';
import { ReconcilePage } from './pages/reconcile.js';
import { ReportsPage } from './pages/reports.js';
import { StagingSmsPage } from './pages/staging-sms.js';
import { TreasuryPage } from './pages/treasury.js';
import { WithdrawalsPage } from './pages/withdrawals.js';
import { Shell } from './Shell.js';

const rootRoute = createRootRoute({ component: Shell });

const page = <P extends string>(path: P, component: () => ReactNode) =>
  createRoute({ getParentRoute: () => rootRoute, path, component });

/**
 * `?q=` carries the top-bar search into the customers and orders lists; `?customerId=` comes from the
 * customer file into support (only that customer's tickets).
 */
const withQuery = <P extends string>(path: P, component: () => ReactNode) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path,
    component,
    validateSearch: (search: Record<string, unknown>): { q?: string; customerId?: string } => ({
      ...(typeof search.q === 'string' && search.q.trim() ? { q: search.q.trim() } : {}),
      ...(typeof search.customerId === 'string' && /^[0-9a-f-]{36}$/i.test(search.customerId) ? { customerId: search.customerId } : {}),
    }),
  });

const routeTree = rootRoute.addChildren([
  page('/', DashboardPage),
  page('/desk', DeskPage),
  withQuery('/orders', OrdersPage),
  page('/orders/$id', OrderDetailPage),
  page('/pricing', PricingPage),
  page('/market', MarketPage),
  page('/treasury', TreasuryPage),
  page('/hedging', HedgePage),
  page('/counterparties', CounterpartiesPage),
  page('/reconciliation', ReconcilePage),
  page('/finance', FinancePage),
  page('/reports', ReportsPage),
  page('/approvals', ApprovalsPage),
  page('/audit', AuditPage),
  // boards of later admin slices: the menu links them, the page says they are coming
  page('/delivery', DeliveryPage),
  withQuery('/support', SupportPage),
  page('/broadcast', () => <SoonPage titleKey="admin.nav.broadcast" />),
  page('/settings', SettingsPage),
  page('/staff', StaffPage),
  page('/login', StaffLoginPage),
  page('/password', PasswordChangePage),
  page('/deposits', DepositsPage),
  page('/withdrawals', WithdrawalsPage),
  page('/kyc', KycReviewPage),
  withQuery('/customers', CustomersPage),
  page('/customers/$id', CustomerDetailPage),
  // staging only: the API answers 404 elsewhere and the page says so
  page('/staging/sms', StagingSmsPage),
]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({ routeTree, ...(history ? { history } : {}) });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
