import { z } from 'zod';
import type { Db } from '../../../../db/kysely.js';
import type {
  ApprovalExecutionContext,
  ApprovalHandler,
} from '../../../platform/approvals/domain/approval.types.js';
import type { LedgerService } from './ledger.service.js';

const payloadSchema = z.object({ journalId: z.string().uuid() });

/**
 * REVERSE_JOURNAL: once a second approver approves, post a reversing journal linked to the original.
 * The approval request id doubles as the ledger idempotency key, so a request reverses at most once.
 */
export class ReverseJournalHandler implements ApprovalHandler {
  constructor(private readonly ledger: LedgerService) {}

  validatePayload(payload: unknown): string | undefined {
    return payloadSchema.safeParse(payload).success ? undefined : 'payload must be { journalId: uuid }';
  }

  async execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    const { journalId } = payloadSchema.parse(ctx.payload);
    const reversal = await this.ledger.reverseJournal(
      {
        idempotencyKey: ctx.requestId,
        journalId,
        actor: { type: 'staff', id: ctx.checkerId },
        causation: { type: 'approval_request', id: ctx.requestId },
      },
      trx,
    );
    return `reversal journal ${reversal.journalId}`;
  }
}
