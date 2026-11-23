import { Inject, Injectable } from '@nestjs/common';
import type { Db } from '../../../../db/kysely.js';
import { SUPERVISORY_PORT, type SupervisoryPort, type SupervisoryTradeReport } from '../../../platform/adapters/ports.js';
import { SettingsService } from '../../../platform/settings/settings.service.js';

/**
 * Outcome of the pre-settlement supervisory check (P3-8):
 * - `OK`: the supervisory system confirmed the trade;
 * - `UNKNOWN`: it answered UNKNOWN, failed or timed out;
 * - `NOT_CHECKED`: reporting is off (or the order was not open when checked).
 * Settlement only proceeds without `OK` while `trading.supervisory_enabled` is false.
 */
export type SupervisoryVerdict = 'OK' | 'UNKNOWN' | 'NOT_CHECKED';

function timeoutMs(): number {
  const raw = Number(process.env['SUPERVISORY_TIMEOUT_MS'] ?? '3000');
  return Number.isSafeInteger(raw) && raw > 0 ? raw : 3_000;
}

/**
 * Compliance gateway to the supervisory adapter. `check` calls the adapter and therefore must run
 * BEFORE the money transaction (never inside it); the verdict is then handed to
 * `OrderService.completeTrade`, which parks the order in MANUAL_REVIEW unless it is `OK`.
 */
@Injectable()
export class SupervisoryGateway {
  constructor(
    @Inject(SUPERVISORY_PORT) private readonly port: SupervisoryPort,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  enabled(db?: Db): Promise<boolean> {
    return this.settings.getBool('trading.supervisory_enabled', db);
  }

  async check(report: SupervisoryTradeReport): Promise<SupervisoryVerdict> {
    if (!(await this.enabled())) return 'NOT_CHECKED';
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        this.port.checkTrade(report),
        new Promise<'UNKNOWN'>((resolve) => {
          timer = setTimeout(() => resolve('UNKNOWN'), timeoutMs());
        }),
      ]);
    } catch {
      return 'UNKNOWN';
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
