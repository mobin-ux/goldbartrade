import { treasuryTransferPayloadSchema } from '@sharghi/contracts';
import type { Db } from '../../../../db/kysely.js';
import type { ApprovalExecutionContext, ApprovalHandler } from '../../../platform/approvals/domain/approval.types.js';
import type { TreasuryService } from './treasury.service.js';

/** TREASURY_TRANSFER (P5-1): a second person approves; the sweep limit is checked again here. */
export class TreasuryTransferHandler implements ApprovalHandler {
  constructor(private readonly treasury: TreasuryService) {}

  validatePayload(payload: unknown): string | undefined {
    const parsed = treasuryTransferPayloadSchema.safeParse(payload);
    return parsed.success ? undefined : parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  }

  execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    return this.treasury.applyApproved(trx, ctx, treasuryTransferPayloadSchema.parse(ctx.payload));
  }
}
