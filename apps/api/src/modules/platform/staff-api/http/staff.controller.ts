import { Body, Controller, Get, Inject, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import {
  createStaffPayloadSchema,
  staffReset2faSchema,
  staffRoleChangeSchema,
  staffSecurityChangeSchema,
} from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody, requireIdempotencyKey, sendIdempotent } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import type { AuthedRequest, StaffPrincipal } from '../../identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffAuthenticated, StaffGuard } from '../../identity-access/http/auth.guards.js';
import { idempotent, parseId } from '../../idempotency/http-helpers.js';
import { IdempotencyService } from '../../idempotency/idempotency.service.js';
import { StaffAdminService } from '../application/staff-admin.service.js';

/**
 * AdminStaff (slice E2). Reading and changing staff needs `settings_staff`; adding, role changes and
 * 2FA resets become second approvals. Sign-in details are read by the approver, whoever that is.
 */
@Controller('v1/staff/staff')
@UseGuards(StaffGuard)
export class StaffController {
  constructor(
    @Inject(StaffAdminService) private readonly staffAdmin: StaffAdminService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('settings_staff')
  async list(@CurrentStaff() staff: StaffPrincipal): Promise<{ staff: JsonValue }> {
    return { staff: (await this.staffAdmin.view(staff.id)) as unknown as JsonValue };
  }

  @Post()
  @RequirePermission('settings_staff')
  async create(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(createStaffPayloadSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/staff', request: body },
      (trx) => this.staffAdmin.requestCreate(trx, staff, body, meta),
    );
  }

  @Post('security')
  @RequirePermission('settings_staff')
  async security(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(staffSecurityChangeSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/staff/security', request: body },
      (trx) => this.staffAdmin.changeSecurity(trx, staff, body, meta),
    );
  }

  /** Sign-in details the caller approved and has not read (any staff member who can approve). */
  @Get('handoffs')
  @StaffAuthenticated()
  async handoffs(@CurrentStaff() staff: StaffPrincipal): Promise<{ handoffs: JsonValue }> {
    return { handoffs: (await this.staffAdmin.openHandoffs(staff.id)) as unknown as JsonValue };
  }

  /** Reads them once. The details are sent only on the first execution, never stored. */
  @Post('handoffs/:id/reveal')
  @StaffAuthenticated()
  async reveal(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    const key = requireIdempotencyKey(req);
    const meta = getRequestMeta(req);
    const result = await this.idempotency.execute(
      { actor: { type: 'staff', id: staff.id }, key, endpoint: 'POST /v1/staff/staff/handoffs/:id/reveal', request: { id } },
      (trx) => this.staffAdmin.reveal(trx, staff, id, meta),
    );
    void reply.header('Cache-Control', 'no-store');
    const body = sendIdempotent(reply, result);
    return result.extra ? { revealed: true, details: { ...result.extra } } : body;
  }

  @Post(':id/role')
  @RequirePermission('settings_staff')
  async role(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(staffRoleChangeSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/staff/:id/role', request: { id, ...body } },
      (trx) => this.staffAdmin.requestRoleChange(trx, staff, id, body.roleCode, meta),
    );
  }

  @Post(':id/reset-2fa')
  @RequirePermission('settings_staff')
  async reset2fa(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(staffReset2faSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/staff/:id/reset-2fa', request: { id, ...body } },
      (trx) => this.staffAdmin.requestReset2fa(trx, staff, id, body.newPassword, meta),
    );
  }

  @Post(':id/disable')
  @RequirePermission('settings_staff')
  async disable(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/staff/:id/disable', request: { id } },
      (trx) => this.staffAdmin.disable(trx, staff, id, meta),
    );
  }

  @Post(':id/enable')
  @RequirePermission('settings_staff')
  async enable(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/staff/:id/enable', request: { id } },
      (trx) => this.staffAdmin.enable(trx, staff, id, meta),
    );
  }
}
