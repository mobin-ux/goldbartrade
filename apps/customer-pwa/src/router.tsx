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
    <section className="app__section">
      <h2 className="sg-t-title-lg">{t(titleKey)}</h2>
    </section>
  );
}

const rootRoute = createRootRoute({ component: Shell });

const routeTree = rootRoute.addChildren([
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <Placeholder titleKey="nav.home" />,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/assets',
    component: () => <Placeholder titleKey="nav.assets" />,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/trade',
    component: () => <Placeholder titleKey="nav.trade" />,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/transactions',
    component: () => <Placeholder titleKey="nav.transactions" />,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/account',
    component: () => <Placeholder titleKey="nav.account" />,
  }),
]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({ routeTree, ...(history ? { history } : {}) });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
