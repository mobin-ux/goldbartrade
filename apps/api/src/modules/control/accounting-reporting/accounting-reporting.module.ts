import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { FinanceService } from './application/finance.service.js';
import { ReportsService } from './application/reports.service.js';
import { StaffFinanceController } from './http/staff-finance.controller.js';
import { StaffReportsController } from './http/staff-reports.controller.js';

/** Layer 6 control: the finance read model (slice 5a) with the WAC replay (slice 5b), and the report analytics (slice 6a). */
@Module({
  imports: [AuditModule, IdentityModule],
  controllers: [StaffFinanceController, StaffReportsController],
  providers: [FinanceService, ReportsService],
  exports: [FinanceService],
})
export class AccountingReportingModule {}
