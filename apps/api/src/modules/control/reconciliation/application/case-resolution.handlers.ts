import { carryForwardPayloadSchema, closeBusinessDayPayloadSchema, correctingJournalPayloadSchema } from '@sharghi/contracts';
import type { ZodType } from 'zod';
import type { Db } from '../../../../db/kysely.js';
import type { ApprovalExecutionContext, ApprovalHandler } from '../../../platform/approvals/domain/approval.types.js';
import type { CaseResolutionService } from './case-resolution.service.js';

function issues(schema: ZodType, payload: unknown): string | undefined {
  const parsed = schema.safeParse(payload);
  return parsed.success ? undefined : parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
}

/** CORRECTING_JOURNAL (P5-8, P5-25): the template's lines post once a second person approves. */
export class CorrectingJournalHandler implements ApprovalHandler {
  constructor(private readonly cases: CaseResolutionService) {}

  validatePayload(payload: unknown): string | undefined {
    return issues(correctingJournalPayloadSchema, payload);
  }

  execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    return this.cases.applyCorrection(trx, ctx, correctingJournalPayloadSchema.parse(ctx.payload));
  }
}

/** CARRY_FORWARD_CASE (P5-22): a bank timing item gets its expected date. */
export class CarryForwardCaseHandler implements ApprovalHandler {
  constructor(private readonly cases: CaseResolutionService) {}

  validatePayload(payload: unknown): string | undefined {
    return issues(carryForwardPayloadSchema, payload);
  }

  execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    return this.cases.applyCarryForward(trx, ctx, carryForwardPayloadSchema.parse(ctx.payload));
  }
}

/** CLOSE_BUSINESS_DAY (P5-7, P5-23): the day closes once a second person approves and nothing blocks. */
export class CloseBusinessDayHandler implements ApprovalHandler {
  constructor(private readonly cases: CaseResolutionService) {}

  validatePayload(payload: unknown): string | undefined {
    return issues(closeBusinessDayPayloadSchema, payload);
  }

  execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    return this.cases.applyClose(trx, ctx, closeBusinessDayPayloadSchema.parse(ctx.payload));
  }
}
