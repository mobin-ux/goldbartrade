import { ErrorCode, hedgeDiscrepancySettlePayloadSchema } from '@sharghi/contracts';
import { ApiException } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import type { ApprovalExecutionContext, ApprovalHandler } from '../../../platform/approvals/domain/approval.types.js';
import type { HedgeService } from './hedge.service.js';

/** P4-9: Rial settle of an assay/weight discrepancy on a hedge gold leg. */
export class HedgeDiscrepancySettleHandler implements ApprovalHandler {
  constructor(private readonly hedges: HedgeService) {}

  validatePayload(payload: unknown): string | undefined {
    const parsed = hedgeDiscrepancySettlePayloadSchema.safeParse(payload);
    return parsed.success ? undefined : parsed.error.issues.map((i) => i.message).join('; ');
  }

  async execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    const body = hedgeDiscrepancySettlePayloadSchema.parse(ctx.payload);
    const result = await this.hedges.settleDiscrepancy(
      trx,
      {
        id: ctx.checkerId,
        roleCode: 'APPROVAL_CHECKER',
        permissions: new Set(['trade_counterparties', 'second_approval_money_price', 'open_safe']),
      },
      body.tradeId,
      { ip: null, userAgent: null },
      { approvalRequestId: ctx.requestId },
    );
    if (result.status >= 400) {
      const bodyJson = result.body as { code?: string; message?: string };
      throw new ApiException(result.status, (bodyJson.code as ErrorCode | undefined) ?? ErrorCode.CONFLICT, bodyJson.message ?? 'settle failed');
    }
    return `hedge discrepancy settled for ${body.tradeId}`;
  }
}
