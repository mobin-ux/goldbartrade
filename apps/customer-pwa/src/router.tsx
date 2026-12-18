import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { LoginPage, OtpPage } from './pages/auth.js';
import { BankAccountsPage, BankAddPage, NotificationsPage } from './pages/bank.js';
import { DeliveryDonePage, DeliveryPage } from './pages/delivery.js';
import { DepositPage, DepositResultPage } from './pages/deposit.js';
import { Home } from './pages/home.js';
import { NewsPage } from './pages/news.js';
import { PriceAlertPage, PriceDetailPage } from './pages/prices.js';
import { KycPage, PersonalInfoPage, ProfilePage, VerificationPage } from './pages/kyc.js';
import { PasscodePage, SecurityPage, SettingsPage } from './pages/security.js';
import { NewTicketPage, PrivacyPage, SupportPage, TermsPage, TicketPage, TicketsPage } from './pages/support.js';
import { BuyPage, SellPage, TradeSheetPage } from './pages/trade.js';
import { OrderDetailPage } from './pages/activity.js';
import { TransactionsPage, WalletPage } from './pages/wallet.js';
import { WithdrawPage, WithdrawStatusPage } from './pages/withdraw.js';
import { Shell } from './Shell.js';

const rootRoute = createRootRoute({ component: Shell });

const page = <P extends string>(path: P, component: () => ReactNode) =>
  createRoute({ getParentRoute: () => rootRoute, path, component });

const routeTree = rootRoute.addChildren([
  page('/', Home),
  page('/assets', WalletPage),
  page('/trade', TradeSheetPage),
  page('/buy/$instrument', BuyPage),
  page('/sell/$instrument', SellPage),
  page('/transactions', TransactionsPage),
  page('/orders/$id', OrderDetailPage),
  page('/account', ProfilePage),
  page('/login', LoginPage),
  page('/otp', OtpPage),
  page('/kyc', KycPage),
  page('/wallet', WalletPage),
  page('/deposit', DepositPage),
  page('/deposit/$id', DepositResultPage),
  page('/delivery', DeliveryPage),
  page('/delivery/$id', DeliveryDonePage),
  page('/withdraw', WithdrawPage),
  page('/withdrawals/$id', WithdrawStatusPage),
  page('/bank-accounts', BankAccountsPage),
  page('/bank-accounts/add', BankAddPage),
  page('/notifications', NotificationsPage),
  page('/news/$id', NewsPage),
  page('/profile', ProfilePage),
  page('/profile/personal', PersonalInfoPage),
  page('/verification', VerificationPage),
  page('/settings', SettingsPage),
  page('/security', SecurityPage),
  page('/passcode', PasscodePage),
  page('/support', SupportPage),
  page('/support/new', NewTicketPage),
  page('/support/tickets', TicketsPage),
  page('/support/tickets/$id', TicketPage),
  page('/support/terms', TermsPage),
  page('/support/privacy', PrivacyPage),
  page('/prices/$instrument', PriceDetailPage),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/price-alerts',
    component: PriceAlertPage,
    validateSearch: (search: Record<string, unknown>): { asset?: 'gold' | 'coin' } =>
      search.asset === 'gold' || search.asset === 'coin' ? { asset: search.asset } : {},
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
