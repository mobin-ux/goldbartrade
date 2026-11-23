import { suspendCounterpartyPayloadSchema, updateCounterpartyCreditPayloadSchema } from '@sharghi/contracts';
import type { Db } from '../../../../db/kysely.js';
import type { ApprovalExecutionContext, ApprovalHandler } from '../../../platform/approvals/domain/approval.types.js';
import type { CounterpartyService } from './counterparty.service.js';

/** SUSPEND_COUNTERPARTY (P4-8): suspend or reactivate once a second person approves. */
export class SuspendCounterpartyHandler implements ApprovalHandler {
  constructor(private readonly counterparties: CounterpartyService) {}

  validatePayload(payload: unknown): string | undefined {
    return suspendCounterpartyPayloadSchema.safeParse(payload).success ? undefined : 'payload must be { counterpartyId, suspend, reason }';
  }

  execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    return this.counterparties.applySuspension(trx, ctx, suspendCounterpartyPayloadSchema.parse(ctx.payload));
  }
}

/** UPDATE_COUNTERPARTY_CREDIT (P4-8): new credit limit once a second person approves. */
export class UpdateCounterpartyCreditHandler implements ApprovalHandler {
  constructor(private readonly counterparties: CounterpartyService) {}

  validatePayload(payload: unknown): string | undefined {
    return updateCounterpartyCreditPayloadSchema.safeParse(payload).success ? undefined : 'payload must be { counterpartyId, creditLimitIrr, reason }';
  }

  execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    return this.counterparties.applyCredit(trx, ctx, updateCounterpartyCreditPayloadSchema.parse(ctx.payload));
  }
}
