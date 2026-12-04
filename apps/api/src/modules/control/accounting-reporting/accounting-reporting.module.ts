import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module.js';
import { IdempotencyModule } from '../../platform/idempotency/idempotency.module.js';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { FinanceService } from './application/finance.service.js';
import { ReportRunsService } from './application/report-runs.service.js';
import { ReportsService } from './application/reports.service.js';
import { StaffFinanceController } from './http/staff-finance.controller.js';
import { StaffReportsController } from './http/staff-reports.controller.js';

/**
 * Layer 6 control: the finance read model (slice 5a) with the WAC replay (slice 5b), the report
 * analytics (slice 6a) and report files with their nightly job (slice 6b).
 */
@Module({
  imports: [AuditModule, IdentityModule, IdempotencyModule],
  controllers: [StaffFinanceController, StaffReportsController],
  providers: [FinanceService, ReportsService, ReportRunsService],
  exports: [FinanceService, ReportRunsService],
})
export class AccountingReportingModule {}
