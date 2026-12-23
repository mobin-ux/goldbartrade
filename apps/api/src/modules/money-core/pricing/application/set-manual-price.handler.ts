import { setManualPricePayloadSchema } from '@sharghi/contracts';
import type { Db } from '../../../../db/kysely.js';
import type { JsonValue } from '../../../../db/types.js';
import type { ApprovalExecutionContext, ApprovalHandler } from '../../../platform/approvals/domain/approval.types.js';
import type { PricingService } from './pricing.service.js';

/** SET_MANUAL_PRICE: activates an approved manual mid and publishes from the MANUAL source. */
export class SetManualPriceHandler implements ApprovalHandler {
  constructor(private readonly pricing: PricingService) {}

  validatePayload(payload: unknown): string | undefined {
    const parsed = setManualPricePayloadSchema.safeParse(payload);
    return parsed.success ? undefined : 'payload must be { instrumentCode, midToman, effectiveUntil }';
  }

  /** A wrong digit is refused while the maker still has the form open; `execute` compares again. */
  async checkSubmit(trx: Db, raw: JsonValue): Promise<void> {
    const payload = setManualPricePayloadSchema.parse(raw);
    await this.pricing.assertMidAllowed(trx, payload.instrumentCode, BigInt(payload.midToman));
  }

  async execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    const payload = setManualPricePayloadSchema.parse(ctx.payload);
    const published = await this.pricing.activateManualPrice(trx, {
      instrument: payload.instrumentCode,
      midToman: BigInt(payload.midToman),
      effectiveUntil: new Date(payload.effectiveUntil),
      makerId: ctx.makerId,
      checkerId: ctx.checkerId,
      approvalRequestId: ctx.requestId,
    });
    return `manual price ${payload.instrumentCode} mid ${payload.midToman} published (buy ${published.customerBuyToman}, sell ${published.customerSellToman})`;
  }
}
