import { t, type MessageKey } from '@sharghi/i18n';
import { HomeActionButton, Icons } from '@sharghi/ui';
import {
  createRootRoute,
  createRoute,
  createRouter,
  useNavigate,
  type RouterHistory,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { LoginPage, OtpPage } from './pages/auth.js';
import { BankAccountsPage, BankAddPage, NotificationsPage } from './pages/bank.js';
import { DepositPage, DepositResultPage } from './pages/deposit.js';
import { KycPage, PersonalInfoPage, ProfilePage, VerificationPage } from './pages/kyc.js';
import { TransactionsPage, WalletPage } from './pages/wallet.js';
import { WithdrawPage, WithdrawStatusPage } from './pages/withdraw.js';
import { Shell } from './Shell.js';

function Placeholder({ titleKey }: { titleKey: MessageKey }) {
  return (
    <section className="app__section">
      <h2 className="sg-t-title-lg">{t(titleKey)}</h2>
    </section>
  );
}

function Home() {
  const navigate = useNavigate();
  return (
    <section className="app__section app__stack">
      <h2 className="sg-t-title-lg">{t('nav.home')}</h2>
      <div className="app__row">
        <HomeActionButton icon={<Icons.ArrowDown />} label={t('wallet.deposit')} onPress={() => void navigate({ to: '/deposit' })} />
        <HomeActionButton icon={<Icons.ArrowUp />} label={t('wallet.withdraw')} onPress={() => void navigate({ to: '/withdraw' })} />
        <HomeActionButton icon={<Icons.Wallet />} label={t('wallet.title')} onPress={() => void navigate({ to: '/wallet' })} />
      </div>
    </section>
  );
}

const rootRoute = createRootRoute({ component: Shell });

const page = <P extends string>(path: P, component: () => ReactNode) =>
  createRoute({ getParentRoute: () => rootRoute, path, component });

const routeTree = rootRoute.addChildren([
  page('/', Home),
  page('/assets', WalletPage),
  page('/trade', () => <Placeholder titleKey="nav.trade" />),
  page('/transactions', TransactionsPage),
  page('/account', ProfilePage),
  page('/login', LoginPage),
  page('/otp', OtpPage),
  page('/kyc', KycPage),
  page('/wallet', WalletPage),
  page('/deposit', DepositPage),
  page('/deposit/$id', DepositResultPage),
  page('/withdraw', WithdrawPage),
  page('/withdrawals/$id', WithdrawStatusPage),
  page('/bank-accounts', BankAccountsPage),
  page('/bank-accounts/add', BankAddPage),
  page('/notifications', NotificationsPage),
  page('/profile', ProfilePage),
  page('/profile/personal', PersonalInfoPage),
  page('/verification', VerificationPage),
]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({ routeTree, ...(history ? { history } : {}) });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
