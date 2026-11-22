import { t, type MessageKey } from '@sharghi/i18n';
import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
} from '@tanstack/react-router';
import { Shell } from './Shell.js';

function Placeholder({ titleKey }: { titleKey: MessageKey }) {
  return (
    <section>
      <h1 className="sg-t-title-lg admin__page-title">{t(titleKey)}</h1>
    </section>
  );
}

const rootRoute = createRootRoute({ component: Shell });

function page(path: '/' | '/desk' | '/orders' | '/pricing' | '/customers' | '/settings', key: MessageKey) {
  return createRoute({
    getParentRoute: () => rootRoute,
    path,
    component: () => <Placeholder titleKey={key} />,
  });
}

const routeTree = rootRoute.addChildren([
  page('/', 'admin.dashboard'),
  page('/desk', 'admin.desk'),
  page('/orders', 'admin.orders'),
  page('/pricing', 'admin.pricing'),
  page('/customers', 'admin.customers'),
  page('/settings', 'admin.settings'),
]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({ routeTree, ...(history ? { history } : {}) });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
