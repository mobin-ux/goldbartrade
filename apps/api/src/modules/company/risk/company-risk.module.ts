import { Global, Module } from '@nestjs/common';
import { COMPANY_RISK_PORT } from '../../trading/oms/application/company-risk.port.js';
import { HedgingModule } from '../hedging/hedging.module.js';
import { CompanyRiskAdapter } from './company-risk.adapter.js';

/**
 * Binds `COMPANY_RISK_PORT` for the trading layer. Global so trading modules can inject the port
 * without importing a company module (brief §6.1 layering).
 */
@Global()
@Module({
  imports: [HedgingModule],
  providers: [CompanyRiskAdapter, { provide: COMPANY_RISK_PORT, useExisting: CompanyRiskAdapter }],
  exports: [COMPANY_RISK_PORT],
})
export class CompanyRiskModule {}
