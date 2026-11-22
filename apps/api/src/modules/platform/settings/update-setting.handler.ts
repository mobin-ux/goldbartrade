import { updateSettingMoneyPayloadSchema } from '@sharghi/contracts';
import type { Db } from '../../../db/kysely.js';
import type { JsonValue } from '../../../db/types.js';
import type { ApprovalExecutionContext, ApprovalHandler } from '../approvals/domain/approval.types.js';
import { SettingNotFoundError, SettingValueError, type SettingsService } from './settings.service.js';
import { ApiException } from '../../../common/http.js';
import { ErrorCode } from '@sharghi/contracts';

/** UPDATE_SETTING_MONEY: inserts a new effective version of the setting when approved. */
export class UpdateSettingMoneyHandler implements ApprovalHandler {
  constructor(private readonly settings: SettingsService) {}

  validatePayload(payload: unknown): string | undefined {
    const parsed = updateSettingMoneyPayloadSchema.safeParse(payload);
    return parsed.success ? undefined : 'payload must be { key, value, effectiveFrom? }';
  }

  async execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    const payload = updateSettingMoneyPayloadSchema.parse(ctx.payload);
    try {
      const applied = await this.settings.applyApproved(trx, {
        key: payload.key,
        value: payload.value as JsonValue,
        effectiveFrom: payload.effectiveFrom ? new Date(payload.effectiveFrom) : undefined,
        approvalRequestId: ctx.requestId,
        createdBy: ctx.makerId,
      });
      return `setting ${applied.key} updated`;
    } catch (err) {
      if (err instanceof SettingNotFoundError || err instanceof SettingValueError) {
        throw new ApiException(409, ErrorCode.CONFLICT, err.message);
      }
      throw err;
    }
  }
}
