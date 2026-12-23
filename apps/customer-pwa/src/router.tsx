import { t } from '@sharghi/i18n';
import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Navigate,
  type RouteComponent,
  type RouterHistory,
} from '@tanstack/react-router';
import { motionBetween, screenMotion } from './nav.js';
import { CloseHeader, ErrorState, Screen } from './pages/common.js';
import { Home } from './pages/home.js';
import { Shell } from './Shell.js';

/*
 * Home comes with the app; every other screen is its own file. `preloadScreens` fetches them once the
 * first screen is up, so opening one never waits for the network.
 */
const auth = () => import('./pages/auth.js');
const bank = () => import('./pages/bank.js');
const delivery = () => import('./pages/delivery.js');
const deposit = () => import('./pages/deposit.js');
const news = () => import('./pages/news.js');
const prices = () => import('./pages/prices.js');
const kyc = () => import('./pages/kyc.js');
const security = () => import('./pages/security.js');
const support = () => import('./pages/support.js');
const trade = () => import('./pages/trade.js');
const activity = () => import('./pages/activity.js');
const wallet = () => import('./pages/wallet.js');
const withdraw = () => import('./pages/withdraw.js');

export function preloadScreens(): void {
  // A failed fetch is retried when the screen is opened.
  for (const load of [auth, bank, delivery, deposit, news, prices, kyc, security, support, trade, activity, wallet, withdraw]) void load().catch(() => undefined);
}

const rootRoute = createRootRoute({ component: Shell });

const page = <P extends string>(path: P, component: RouteComponent) =>
  createRoute({ getParentRoute: () => rootRoute, path, component });

const routeTree = rootRoute.addChildren([
  page('/', Home),
  page('/assets', lazyRouteComponent(wallet, 'WalletPage')),
  page('/trade', lazyRouteComponent(trade, 'TradeSheetPage')),
  page('/buy/$instrument', lazyRouteComponent(trade, 'BuyPage')),
  page('/sell/$instrument', lazyRouteComponent(trade, 'SellPage')),
  page('/transactions', lazyRouteComponent(wallet, 'TransactionsPage')),
  page('/orders/$id', lazyRouteComponent(activity, 'OrderDetailPage')),
  page('/account', lazyRouteComponent(kyc, 'ProfilePage')),
  page('/login', lazyRouteComponent(auth, 'LoginPage')),
  page('/otp', lazyRouteComponent(auth, 'OtpPage')),
  page('/kyc', lazyRouteComponent(kyc, 'KycPage')),
  page('/wallet', lazyRouteComponent(wallet, 'WalletPage')),
  page('/deposit', lazyRouteComponent(deposit, 'DepositPage')),
  page('/deposit/$id', lazyRouteComponent(deposit, 'DepositResultPage')),
  page('/delivery', lazyRouteComponent(delivery, 'DeliveryPage')),
  page('/delivery/$id', lazyRouteComponent(delivery, 'DeliveryDonePage')),
  page('/withdraw', lazyRouteComponent(withdraw, 'WithdrawPage')),
  page('/withdrawals/$id', lazyRouteComponent(withdraw, 'WithdrawStatusPage')),
  page('/bank-accounts', lazyRouteComponent(bank, 'BankAccountsPage')),
  page('/bank-accounts/add', lazyRouteComponent(bank, 'BankAddPage')),
  page('/notifications', lazyRouteComponent(bank, 'NotificationsPage')),
  page('/news/$id', lazyRouteComponent(news, 'NewsPage')),
  page('/profile', lazyRouteComponent(kyc, 'ProfilePage')),
  page('/profile/personal', lazyRouteComponent(kyc, 'PersonalInfoPage')),
  page('/verification', lazyRouteComponent(kyc, 'VerificationPage')),
  page('/settings', lazyRouteComponent(security, 'SettingsPage')),
  page('/security', lazyRouteComponent(security, 'SecurityPage')),
  page('/passcode', lazyRouteComponent(security, 'PasscodePage')),
  page('/support', lazyRouteComponent(support, 'SupportPage')),
  page('/support/new', lazyRouteComponent(support, 'NewTicketPage')),
  page('/support/tickets', lazyRouteComponent(support, 'TicketsPage')),
  page('/support/tickets/$id', lazyRouteComponent(support, 'TicketPage')),
  page('/support/terms', lazyRouteComponent(support, 'TermsPage')),
  page('/support/privacy', lazyRouteComponent(support, 'PrivacyPage')),
  page('/prices/$instrument', lazyRouteComponent(prices, 'PriceDetailPage')),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/price-alerts',
    component: lazyRouteComponent(prices, 'PriceAlertPage'),
    validateSearch: (search: Record<string, unknown>): { asset?: 'gold' | 'coin' } =>
      search.asset === 'gold' || search.asset === 'coin' ? { asset: search.asset } : {},
  }),
]);

/** A screen that failed to load or draw: say so in the app's own words, with a way out. */
function CrashScreen() {
  return (
    <Screen header={<CloseHeader title={t('app.name')} />}>
      <ErrorState onRetry={() => window.location.reload()} />
    </Screen>
  );
}

/** An address the app does not have (an old link): home is the only useful place to go. */
function MissingScreen() {
  return <Navigate to="/" replace />;
}

export function createAppRouter(history?: RouterHistory) {
  // Back returns to where the list was; a new screen always opens at its top.
  const router = createRouter({ routeTree, scrollRestoration: true, defaultErrorComponent: CrashScreen, defaultNotFoundComponent: MissingScreen, ...(history ? { history } : {}) });
  router.subscribe('onBeforeNavigate', (e) => screenMotion.next(motionBetween(e.fromLocation, e.toLocation)));
  return router;
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
