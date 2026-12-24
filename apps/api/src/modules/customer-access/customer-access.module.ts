import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { LedgerModule } from '../money-core/ledger/ledger.module.js';
import { ApprovalHandlerRegistry } from '../platform/approvals/application/approval-handler.registry.js';
import { ApprovalsModule } from '../platform/approvals/approvals.module.js';
import { AuditModule } from '../platform/audit/audit.module.js';
import { IdempotencyModule } from '../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../platform/identity-access/identity.module.js';
import { OutboxModule } from '../platform/outbox/outbox.module.js';
import { SettingsModule } from '../platform/settings/settings.module.js';
import { CustomerContextLoader } from './common/customer-context.js';
import { PiiCipher } from './common/pii-cipher.js';
import { BankInstrumentService } from './kyc-aml/application/bank-instrument.service.js';
import { CustomerDirectoryService } from './kyc-aml/application/customer-directory.service.js';
import { StaffCustomersView } from './kyc-aml/application/staff-customers.view.js';
import { StaffKycView } from './kyc-aml/application/staff-kyc.view.js';
import { CustomerWatchService } from './kyc-aml/application/customer-watch.service.js';
import { KycService } from './kyc-aml/application/kyc.service.js';
import { KycController } from './kyc-aml/http/kyc.controller.js';
import { StaffCustomersController, StaffKycController } from './kyc-aml/http/staff-kyc.controller.js';
import { NotificationOutboxConsumer, NotificationService } from './notifications/notification.service.js';
import { NotificationsController } from './notifications/notifications.controller.js';
import { DepositService } from './payments/application/deposit.service.js';
import { StaffDepositsView } from './payments/application/staff-deposits.view.js';
import { StaffWithdrawalsView } from './payments/application/staff-withdrawals.view.js';
import { BankFileService } from './payments/application/bank-file.service.js';
import { BankLineService } from './payments/application/bank-line.service.js';
import { StatementImportService } from './payments/application/statement-import.service.js';
import { WithdrawalService } from './payments/application/withdrawal.service.js';
import { PreferencesController } from './preferences/preferences.controller.js';
import { PreferenceService } from './preferences/preference.service.js';
import { PriceAlertOutboxConsumer, PriceAlertService } from './price-alerts/price-alert.service.js';
import { PriceAlertsController } from './price-alerts/price-alerts.controller.js';
import { CustomerPaymentsController } from './payments/http/customer-payments.controller.js';
import { StaffDepositsController, StaffWithdrawalsController } from './payments/http/staff-payments.controller.js';
import { AdjustCustomerBalanceHandler, WalletAdjustmentService } from './wallet/wallet-adjustment.service.js';
import { WalletController } from './wallet/wallet.controller.js';
import { WalletService } from './wallet/wallet.service.js';

/** Layer 3 — customer access: KYC/AML, bank instruments, payments, wallet, notifications (Phase 2). */
@Module({
  imports: [IdentityModule, LedgerModule, ApprovalsModule, AuditModule, OutboxModule, SettingsModule, IdempotencyModule],
  controllers: [
    WalletController,
    CustomerPaymentsController,
    StaffDepositsController,
    StaffWithdrawalsController,
    KycController,
    StaffKycController,
    StaffCustomersController,
    NotificationsController,
    PriceAlertsController,
    PreferencesController,
  ],
  providers: [
    PiiCipher,
    CustomerContextLoader,
    WalletService,
    WalletAdjustmentService,
    KycService,
    BankInstrumentService,
    CustomerDirectoryService,
    StaffCustomersView,
    StaffKycView,
    CustomerWatchService,
    DepositService,
    StaffDepositsView,
    StaffWithdrawalsView,
    BankFileService,
    BankLineService,
    StatementImportService,
    WithdrawalService,
    NotificationService,
    NotificationOutboxConsumer,
    PriceAlertService,
    PriceAlertOutboxConsumer,
    PreferenceService,
  ],
  exports: [
    CustomerContextLoader,
    WalletService,
    DepositService,
    StatementImportService,
    WithdrawalService,
    KycService,
    CustomerWatchService,
    NotificationService,
    NotificationOutboxConsumer,
  ],
})
export class CustomerAccessModule implements OnModuleInit {
  constructor(
    @Inject(ApprovalHandlerRegistry) private readonly registry: ApprovalHandlerRegistry,
    @Inject(WalletAdjustmentService) private readonly adjustments: WalletAdjustmentService,
  ) {}

  onModuleInit(): void {
    this.registry.register('ADJUST_CUSTOMER_BALANCE', new AdjustCustomerBalanceHandler(this.adjustments));
  }
}
