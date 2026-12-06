import { Module } from '@nestjs/common';
import { HedgingModule } from '../../company/hedging/hedging.module.js';
import { LedgerModule } from '../../money-core/ledger/ledger.module.js';
import { PricingModule } from '../../money-core/pricing/pricing.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { MarketCalendarModule } from '../../trading/market-calendar/market-calendar.module.js';
import { AccountingReportingModule } from '../accounting-reporting/accounting-reporting.module.js';
import { DashboardService } from './application/dashboard.service.js';
import { StaffDashboardController } from './http/staff-dashboard.controller.js';

/** Layer 6 control: the complete AdminDashboard read model (P5-33). It only reads. */
@Module({
  imports: [LedgerModule, PricingModule, MarketCalendarModule, HedgingModule, AccountingReportingModule, IdentityModule],
  controllers: [StaffDashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
