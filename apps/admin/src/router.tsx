import { t, type MessageKey } from '@sharghi/i18n';
import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { CounterpartiesPage } from './pages/counterparties.js';
import { CustomerDetailPage, CustomersPage } from './pages/customers.js';
import { HedgePage } from './pages/hedge.js';
import { DashboardPage } from './pages/dashboard.js';
import { DepositsPage } from './pages/deposits.js';
import { DeskPage } from './pages/desk.js';
import { KycReviewPage } from './pages/kyc.js';
import { StaffLoginPage } from './pages/login.js';
import { MarketPage } from './pages/market.js';
import { OrderDetailPage, OrdersPage } from './pages/orders.js';
import { PricingPage } from './pages/pricing.js';
import { FinancePage } from './pages/finance.js';
import { ReconcilePage } from './pages/reconcile.js';
import { ReportsPage } from './pages/reports.js';
import { StagingSmsPage } from './pages/staging-sms.js';
import { TreasuryPage } from './pages/treasury.js';
import { WithdrawalsPage } from './pages/withdrawals.js';
import { Shell } from './Shell.js';

function Placeholder({ titleKey }: { titleKey: MessageKey }) {
  return (
    <section>
      <h1 className="sg-t-title-lg admin__page-title">{t(titleKey)}</h1>
    </section>
  );
}

const rootRoute = createRootRoute({ component: Shell });

const page = <P extends string>(path: P, component: () => ReactNode) =>
  createRoute({ getParentRoute: () => rootRoute, path, component });

const routeTree = rootRoute.addChildren([
  page('/', DashboardPage),
  page('/desk', DeskPage),
  page('/orders', OrdersPage),
  page('/orders/$id', OrderDetailPage),
  page('/pricing', PricingPage),
  page('/market', MarketPage),
  page('/treasury', TreasuryPage),
  page('/hedging', HedgePage),
  page('/counterparties', CounterpartiesPage),
  page('/reconciliation', ReconcilePage),
  page('/finance', FinancePage),
  page('/reports', ReportsPage),
  page('/settings', () => <Placeholder titleKey="admin.settings" />),
  page('/login', StaffLoginPage),
  page('/deposits', DepositsPage),
  page('/withdrawals', WithdrawalsPage),
  page('/kyc', KycReviewPage),
  page('/customers', CustomersPage),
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
