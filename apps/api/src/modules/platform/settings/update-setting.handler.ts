import { updateSettingMoneyPayloadSchema } from '@sharghi/contracts';
import type { Db } from '../../../db/kysely.js';
import type { JsonValue } from '../../../db/types.js';
import { TWO_PERSON_SETTING } from '../approvals/application/two-person.js';
import type { ApprovalExecutionContext, ApprovalHandler } from '../approvals/domain/approval.types.js';
import { SettingLimitError, SettingNotFoundError, SettingValueError, type SettingsService } from './settings.service.js';
import { ApiException } from '../../../common/http.js';
import { ErrorCode } from '@sharghi/contracts';

/** A refused setting change as the API error staff see; anything else is thrown as it is. */
export function settingFailure(err: unknown): unknown {
  if (err instanceof SettingLimitError) return new ApiException(422, ErrorCode.SPREAD_FEE_TOO_LARGE, err.message, { limitPpm: err.limitPpm });
  if (err instanceof SettingNotFoundError || err instanceof SettingValueError) return new ApiException(409, ErrorCode.CONFLICT, err.message);
  return err;
}

/** UPDATE_SETTING_MONEY: inserts a new effective version of the setting when approved. */
export class UpdateSettingMoneyHandler implements ApprovalHandler {
  constructor(private readonly settings: SettingsService) {}

  validatePayload(payload: unknown): string | undefined {
    const parsed = updateSettingMoneyPayloadSchema.safeParse(payload);
    if (!parsed.success) return 'payload must be { key, value, effectiveFrom? }';
    // the rule that judges requests is not itself changed by one (P1-15)
    return parsed.data.key === TWO_PERSON_SETTING ? `${TWO_PERSON_SETTING} is changed by the general manager only` : undefined;
  }

  async checkSubmit(trx: Db, raw: JsonValue): Promise<void> {
    const payload = updateSettingMoneyPayloadSchema.parse(raw);
    try {
      await this.settings.checkLimit(trx, payload.key, payload.value);
    } catch (err) {
      throw settingFailure(err);
    }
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
      throw settingFailure(err);
    }
  }
}
