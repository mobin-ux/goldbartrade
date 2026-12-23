import { updateSpreadFeePayloadSchema } from '@sharghi/contracts';
import type { Db } from '../../../../db/kysely.js';
import type { JsonValue } from '../../../../db/types.js';
import type { ApprovalExecutionContext, ApprovalHandler } from '../../../platform/approvals/domain/approval.types.js';
import type { SettingsService } from '../../../platform/settings/settings.service.js';
import { settingFailure } from '../../../platform/settings/update-setting.handler.js';
import { INSTRUMENTS, SPREAD_FEE_KEYS, instrumentKey, type PricingService } from './pricing.service.js';

/**
 * UPDATE_SPREAD_FEE: writes new effective versions of the spread / fee settings inside the
 * approving transaction, then (when `instrumentCode` is set) republishes that instrument from the
 * latest fresh tick or active manual price. No feed call happens here (no externals in a money tx).
 *
 * `scope` set: only that instrument's keys change. No scope: the shared key and every
 * instrument's own key change together (the behaviour before per-instrument keys, UI-21).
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
      : 'payload must be { buySpreadPpm?, sellSpreadPpm?, feePpm?, instrumentCode?, scope? } with integer ppm strings below 1,000,000';
  }

  async checkSubmit(trx: Db, raw: JsonValue): Promise<void> {
    const payload = updateSpreadFeePayloadSchema.parse(raw);
    try {
      for (const field of ['buySpreadPpm', 'sellSpreadPpm', 'feePpm'] as const) {
        const value = payload[field];
        if (value !== undefined) await this.settings.checkLimit(trx, SPREAD_FEE_KEYS[field], Number(BigInt(value)));
      }
    } catch (err) {
      throw settingFailure(err);
    }
  }

  async execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    const payload = updateSpreadFeePayloadSchema.parse(ctx.payload);
    const changed: string[] = [];
    for (const field of ['buySpreadPpm', 'sellSpreadPpm', 'feePpm'] as const) {
      const value = payload[field];
      if (value === undefined) continue;
      const base = SPREAD_FEE_KEYS[field];
      const keys = payload.scope ? [instrumentKey(base, payload.scope)] : [base, ...INSTRUMENTS.map((i) => instrumentKey(base, i))];
      for (const key of keys) {
        try {
          // ppm strings are bounded below 1,000,000 by the schema, so Number() is exact
          await this.settings.applyApproved(trx, {
            key,
            value: Number(BigInt(value)),
            approvalRequestId: ctx.requestId,
            createdBy: ctx.makerId,
          });
        } catch (err) {
          throw settingFailure(err);
        }
        changed.push(`${key}=${value}`);
      }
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
