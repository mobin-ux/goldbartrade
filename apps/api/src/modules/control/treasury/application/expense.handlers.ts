import { capitalMovementPayloadSchema, expensePayloadSchema } from '@sharghi/contracts';
import type { ZodType } from 'zod';
import type { Db } from '../../../../db/kysely.js';
import type { ApprovalExecutionContext, ApprovalHandler } from '../../../platform/approvals/domain/approval.types.js';
import type { ExpenseService } from './expense.service.js';

function issues(schema: ZodType, payload: unknown): string | undefined {
  const parsed = schema.safeParse(payload);
  return parsed.success ? undefined : parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
}

/** RECORD_EXPENSE (P5-10): the expense posts once a second person approves it. */
export class RecordExpenseHandler implements ApprovalHandler {
  constructor(private readonly expenses: ExpenseService) {}

  validatePayload(payload: unknown): string | undefined {
    return issues(expensePayloadSchema, payload);
  }

  execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    return this.expenses.applyExpense(trx, ctx, expensePayloadSchema.parse(ctx.payload));
  }
}

/** CAPITAL_MOVEMENT (P5-10, P5-17): injection or withdrawal once a second person approves it. */
export class CapitalMovementHandler implements ApprovalHandler {
  constructor(private readonly expenses: ExpenseService) {}

  validatePayload(payload: unknown): string | undefined {
    return issues(capitalMovementPayloadSchema, payload);
  }

  execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    return this.expenses.applyCapital(trx, ctx, capitalMovementPayloadSchema.parse(ctx.payload));
  }
}
