import { Body, Controller, Get, Header, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import {
  customerNoteSchema,
  customerStatusChangeSchema,
  customerTradeWatchSchema,
  ErrorCode,
  KYC_DOCUMENT_KINDS,
  KYC_REQUEST_STATES,
  kycDecisionSchema,
  STAFF_CUSTOMER_GROUPS,
  STAFF_CUSTOMER_SORTS,
  walletAdjustmentRequestSchema,
} from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import { CustomerAuthService } from '../../../platform/identity-access/application/customer-auth.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentStaff, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { idempotent, notFound, parseId } from '../../../platform/idempotency/http-helpers.js';
import { okResult, refusal } from '../../common/results.js';
import { WalletAdjustmentService } from '../../wallet/wallet-adjustment.service.js';
import { CustomerDirectoryService } from '../application/customer-directory.service.js';
import { CustomerWatchService } from '../application/customer-watch.service.js';
import { KycService } from '../application/kyc.service.js';
import { StaffCustomersView } from '../application/staff-customers.view.js';
import { StaffKycView } from '../application/staff-kyc.view.js';

const kycListQuery = z.object({ state: z.enum(KYC_REQUEST_STATES).optional() });
const customerListQuery = z.object({
  group: z.enum(STAFF_CUSTOMER_GROUPS).default('all'),
  level: z.enum(['L1', 'L2', 'L3']).optional(),
  sort: z.enum(STAFF_CUSTOMER_SORTS).default('activity'),
  q: z.string().max(64).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const DECISIONS = { approve: 'approve', reject: 'reject', 'request-correction': 'requestCorrection' } as const;

@Controller('v1/staff/kyc')
@UseGuards(StaffGuard)
export class StaffKycController {
  constructor(
    @Inject(KycService) private readonly kyc: KycService,
    @Inject(StaffKycView) private readonly view: StaffKycView,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('kyc_review')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(kycListQuery, raw);
    return this.view.queue(q.state ?? 'UNDER_REVIEW');
  }

  /** The review panel's birth date (decrypted; each reading is audited). */
  @Get(':id')
  @RequirePermission('kyc_review')
  async identity(@Req() req: AuthedRequest, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    return this.view.identity(parseId(rawId), staff.id, getRequestMeta(req));
  }

  /** A level 3 document (national ID card image or selfie video); each viewing is audited. */
  @Get(':id/documents/:kind')
  @RequirePermission('kyc_review')
  async document(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Param('kind') rawKind: string,
  ): Promise<Buffer> {
    const kind = parseBody(z.enum(KYC_DOCUMENT_KINDS), rawKind);
    const file = await this.view.document(parseId(rawId), kind, staff.id, getRequestMeta(req));
    void reply.header('Content-Type', file.contentType).header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
    return Buffer.from(file.bytes);
  }

  @Post(':id/:decision')
  @RequirePermission('kyc_review')
  async decide(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Param('decision') decision: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const event = DECISIONS[decision as keyof typeof DECISIONS];
    if (!event) throw notFound('Decision');
    const body = parseBody(kycDecisionSchema, raw ?? {});
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/kyc/${id}/${decision}`, request: { id, ...body } },
      (trx) => this.kyc.staffDecide(trx, { id: staff.id, permissions: staff.permissions }, id, event, body.reason, meta),
    );
  }
}

@Controller('v1/staff/customers')
@UseGuards(StaffGuard)
export class StaffCustomersController {
  constructor(
    @Inject(CustomerDirectoryService) private readonly directory: CustomerDirectoryService,
    @Inject(StaffCustomersView) private readonly view: StaffCustomersView,
    @Inject(CustomerAuthService) private readonly customers: CustomerAuthService,
    @Inject(CustomerWatchService) private readonly watch: CustomerWatchService,
    @Inject(WalletAdjustmentService) private readonly adjustments: WalletAdjustmentService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('view_dashboard_reports')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    const q = parseBody(customerListQuery, raw);
    return this.view.list(q);
  }

  @Get('export.csv')
  @RequirePermission('view_dashboard_reports')
  @Header('content-type', 'text/csv; charset=utf-8')
  @Header('content-disposition', 'attachment; filename="customers.csv"')
  async exportCsv(@Query() raw: unknown): Promise<string> {
    const q = parseBody(customerListQuery, raw);
    return this.view.exportCsv({ group: q.group, level: q.level, sort: q.sort, q: q.q });
  }

  @Get(':id')
  @RequirePermission('view_dashboard_reports')
  async detail(@Param('id') rawId: string): Promise<JsonValue> {
    const detail = await this.directory.detail(parseId(rawId));
    if (!detail) throw notFound('Customer');
    return detail;
  }

  @Post(':id/status')
  @RequirePermission('manage_block_customers')
  async setStatus(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(customerStatusChangeSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/customers/${id}/status`, request: { id, ...body } },
      async (trx) => {
        const changed = await this.customers.setStatus(trx, { customerId: id, status: body.status, staffId: staff.id, reason: body.reason }, meta);
        return changed ? okResult(200, { status: changed.after }) : refusal(404, ErrorCode.NOT_FOUND, 'Customer not found');
      },
    );
  }

  /** Trade watch list: a watched customer's orders always go to the desk. */
  @Post(':id/watch')
  @RequirePermission('manage_block_customers')
  async setWatch(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(customerTradeWatchSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/customers/${id}/watch`, request: { id, ...body } },
      async (trx) => {
        const ok = await this.watch.set(trx, { customerId: id, watched: body.watched, reason: body.reason ?? null, staffId: staff.id }, meta);
        return ok ? okResult(200, { watched: body.watched }) : refusal(404, ErrorCode.NOT_FOUND, 'Customer not found');
      },
    );
  }

  /** A manual change of the customer's balance (P6-65): a request, approved like any money change. */
  @Post(':id/wallet-adjustments')
  @RequirePermission('second_approval_money_price')
  async adjustWallet(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(walletAdjustmentRequestSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/customers/${id}/wallet-adjustments`, request: { id, ...body } },
      (trx) => this.adjustments.request(trx, { id: staff.id, permissions: staff.permissions }, id, body, meta),
    );
  }

  /** An internal note on the customer's file (support staff; append-only). */
  @Post(':id/notes')
  @RequirePermission('answer_tickets')
  async addNote(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(customerNoteSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/customers/${id}/notes`, request: { id, ...body } },
      (trx) => this.directory.addNote(trx, { customerId: id, staffId: staff.id, text: body.text }, meta),
    );
  }

  /** Signs the customer out of every device; the next request on any of them needs a new OTP. */
  @Post(':id/sessions/revoke')
  @RequirePermission('manage_block_customers')
  async revokeSessions(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: `POST /v1/staff/customers/${id}/sessions/revoke`, request: { id } },
      async (trx) =>
        (await this.customers.revokeAllSessions(trx, { customerId: id, staffId: staff.id }, meta)) ? okResult(200, { revoked: true }) : refusal(404, ErrorCode.NOT_FOUND, 'Customer not found'),
    );
  }
}
