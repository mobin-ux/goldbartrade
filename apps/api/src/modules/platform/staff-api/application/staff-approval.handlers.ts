import { changeStaffRolePayloadSchema, createStaffPayloadSchema, resetStaff2faPayloadSchema } from '@sharghi/contracts';
import type { Db } from '../../../../db/kysely.js';
import type { ApprovalExecutionContext, ApprovalHandler } from '../../approvals/domain/approval.types.js';
import type { StaffAdminService } from './staff-admin.service.js';

/** CREATE_STAFF (P1-14): the member is created, with sign-in details for the approver to read once. */
export class CreateStaffHandler implements ApprovalHandler {
  constructor(private readonly staff: StaffAdminService) {}

  validatePayload(payload: unknown): string | undefined {
    return createStaffPayloadSchema.safeParse(payload).success ? undefined : 'payload must be { username, displayName, roleCode } (never a password)';
  }

  execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    return this.staff.applyCreate(trx, ctx, createStaffPayloadSchema.parse(ctx.payload));
  }
}

/** CHANGE_STAFF_ROLE (P1-14): the new role applies at once (permissions are read on every request). */
export class ChangeStaffRoleHandler implements ApprovalHandler {
  constructor(private readonly staff: StaffAdminService) {}

  validatePayload(payload: unknown): string | undefined {
    return changeStaffRolePayloadSchema.safeParse(payload).success ? undefined : 'payload must be { staffId, roleCode }';
  }

  execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    return this.staff.applyRoleChange(trx, ctx, changeStaffRolePayloadSchema.parse(ctx.payload));
  }
}

/** RESET_STAFF_2FA: a new authenticator secret (and a temporary password when asked); sessions end. */
export class ResetStaff2faHandler implements ApprovalHandler {
  constructor(private readonly staff: StaffAdminService) {}

  validatePayload(payload: unknown): string | undefined {
    return resetStaff2faPayloadSchema.safeParse(payload).success ? undefined : 'payload must be { staffId, newPassword }';
  }

  execute(trx: Db, ctx: ApprovalExecutionContext): Promise<string> {
    return this.staff.applyReset2fa(trx, ctx, resetStaff2faPayloadSchema.parse(ctx.payload));
  }
}
