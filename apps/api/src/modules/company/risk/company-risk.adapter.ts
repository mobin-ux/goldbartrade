import { Inject, Injectable } from '@nestjs/common';
import type { ExposureBreachReason } from '@sharghi/contracts';
import type { Db } from '../../../db/kysely.js';
import type { CompanyRiskPort } from '../../trading/oms/application/company-risk.port.js';
import { HedgeService } from '../hedging/application/hedge.service.js';
import { hasOpenCountDiff } from '../inventory/application/count-flag.js';

/** Company-layer implementation of the trading layer's `CompanyRiskPort`. */
@Injectable()
export class CompanyRiskAdapter implements CompanyRiskPort {
  constructor(@Inject(HedgeService) private readonly hedging: HedgeService) {}

  hasOpenCountDiff(db: Db): Promise<boolean> {
    return hasOpenCountDiff(db);
  }

  async exposureStatus(db: Db): Promise<{ breached: boolean; breachReasons: ExposureBreachReason[] }> {
    const overview = await this.hedging.overview(db);
    return { breached: overview.breached, breachReasons: overview.breachReasons };
  }
}
