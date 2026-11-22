import { t, type MessageKey } from '@sharghi/i18n';
import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { CustomerDetailPage, CustomersPage } from './pages/customers.js';
import { DepositsPage } from './pages/deposits.js';
import { KycReviewPage } from './pages/kyc.js';
import { StaffLoginPage } from './pages/login.js';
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
  page('/', () => <Placeholder titleKey="admin.dashboard" />),
  page('/desk', () => <Placeholder titleKey="admin.desk" />),
  page('/orders', () => <Placeholder titleKey="admin.orders" />),
  page('/pricing', () => <Placeholder titleKey="admin.pricing" />),
  page('/settings', () => <Placeholder titleKey="admin.settings" />),
  page('/login', StaffLoginPage),
  page('/deposits', DepositsPage),
  page('/withdrawals', WithdrawalsPage),
  page('/kyc', KycReviewPage),
  page('/customers', CustomersPage),
  page('/customers/$id', CustomerDetailPage),
]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({ routeTree, ...(history ? { history } : {}) });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
