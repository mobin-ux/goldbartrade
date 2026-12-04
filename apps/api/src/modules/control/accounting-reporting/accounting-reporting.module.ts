import { Module } from '@nestjs/common';
import { IdentityModule } from '../../platform/identity-access/identity.module.js';
import { FinanceService } from './application/finance.service.js';
import { StaffFinanceController } from './http/staff-finance.controller.js';

/** Layer 6 control: the finance read model (slice 5a) with the WAC replay (slice 5b); reports follow. */
@Module({
  imports: [IdentityModule],
  controllers: [StaffFinanceController],
  providers: [FinanceService],
  exports: [FinanceService],
})
export class AccountingReportingModule {}
