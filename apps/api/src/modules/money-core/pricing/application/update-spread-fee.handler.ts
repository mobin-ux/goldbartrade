import { ErrorCode, updateSpreadFeePayloadSchema } from '@sharghi/contracts';
import { ApiException } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import type { ApprovalExecutionContext, ApprovalHandler } from '../../../platform/approvals/domain/approval.types.js';
import { SettingNotFoundError, SettingValueError, type SettingsService } from '../../../platform/settings/settings.service.js';
import type { PricingService } from './pricing.service.js';

const SETTING_KEYS = {
  buySpreadPpm: 'pricing.buy_spread_ppm',
  sellSpreadPpm: 'pricing.sell_spread_ppm',
  feePpm: 'fees.commission_ppm',
} as const;

/**
 * UPDATE_SPREAD_FEE: writes new effective versions of the spread / fee settings inside the
 * approving transaction, then (when `instrumentCode` is set) republishes that instrument from the
 * latest fresh tick or active manual price. No feed call happens here (no externals in a money tx).
 */
export class UpdateSpreadFeeHandler implements ApprovalHandler {
  constructor(
    private readonly settings: SettingsService,
    private readonly pricing: PricingService,
  ) {}

  validatePayload(payload: unknown): string | undefined {
    const parsed = updateSpreadFeePayloadSchema.safeParse(payload);
    return parsed.success
      ? undefined
      : 'payload must be { buySpreadPpm?, sellSpreadPpm?, feePpm?, instrumentCode? } with integer ppm strings below 1,000,000';
  }

  async execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    const payload = updateSpreadFeePayloadSchema.parse(ctx.payload);
    const changed: string[] = [];
    for (const field of ['buySpreadPpm', 'sellSpreadPpm', 'feePpm'] as const) {
      const value = payload[field];
      if (value === undefined) continue;
      try {
        // ppm strings are bounded below 1,000,000 by the schema, so Number() is exact
        await this.settings.applyApproved(trx, {
          key: SETTING_KEYS[field],
          value: Number(BigInt(value)),
          approvalRequestId: ctx.requestId,
          createdBy: ctx.makerId,
        });
      } catch (err) {
        if (err instanceof SettingNotFoundError || err instanceof SettingValueError) {
          throw new ApiException(409, ErrorCode.CONFLICT, err.message);
        }
        throw err;
      }
      changed.push(`${SETTING_KEYS[field]}=${value}`);
    }
    let outcome = `updated ${changed.join(', ')}`;
    if (payload.instrumentCode) {
      const published = await this.pricing.publishNow(trx, {
        instrument: payload.instrumentCode,
        actor: { type: 'staff', id: ctx.checkerId },
      });
      outcome += published.ok
        ? `; republished ${payload.instrumentCode} (buy ${published.value.customerBuyToman}, sell ${published.value.customerSellToman})`
        : `; ${payload.instrumentCode} not republished: ${published.message}`;
    }
    return outcome;
  }
}
