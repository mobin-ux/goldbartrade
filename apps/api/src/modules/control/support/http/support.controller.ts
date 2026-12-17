import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import {
  cannedReplyCreateSchema,
  cannedReplyUpdateSchema,
  staffSupportAssignSchema,
  staffSupportListQuerySchema,
  staffSupportReplySchema,
  supportCloseSchema,
  supportMessageCreateSchema,
  supportTicketCreateSchema,
} from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { idempotent, notFound, parseId } from '../../../platform/idempotency/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, CustomerPrincipal, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentCustomer, CurrentStaff, CustomerGuard, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { SupportService } from '../application/support.service.js';

/** Support.dc.html's company facts (phone, hours, FAQ answers, terms, privacy). Public: no account data. */
@Controller('v1/support/info')
export class SupportInfoController {
  constructor(@Inject(SupportService) private readonly support: SupportService) {}

  @Get()
  async info(): Promise<JsonValue> {
    return { content: await this.support.content() };
  }
}

/** The customer's tickets: open, read, write, close. */
@Controller('v1/support/tickets')
@UseGuards(CustomerGuard)
export class SupportTicketsController {
  constructor(
    @Inject(SupportService) private readonly support: SupportService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  async list(@CurrentCustomer() customer: CustomerPrincipal): Promise<JsonValue> {
    return (await this.support.listForCustomer(customer.id)) as unknown as JsonValue;
  }

  @Get(':id')
  async get(@CurrentCustomer() customer: CustomerPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const found = await this.support.getForCustomer(customer.id, parseId(rawId));
    if (!found) throw notFound('Ticket');
    return found as unknown as JsonValue;
  }

  @Post()
  async create(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentCustomer() customer: CustomerPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(supportTicketCreateSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/support/tickets', request: body },
      (trx) => this.support.create(trx, customer.id, body, meta),
    );
  }

  @Post(':id/messages')
  async message(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(supportMessageCreateSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/support/tickets/:id/messages', request: { id, ...body } },
      (trx) => this.support.addCustomerMessage(trx, customer.id, id, body.body, meta),
    );
  }

  @Post(':id/close')
  async close(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    parseBody(supportCloseSchema, raw ?? {});
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/support/tickets/:id/close', request: { id } },
      (trx) => this.support.closeByCustomer(trx, customer.id, id, meta),
    );
  }
}

/** AdminSupport.dc.html: the queue, a ticket's thread, reply, note, assign, close, ready replies. */
@Controller('v1/staff/support')
@UseGuards(StaffGuard)
export class StaffSupportController {
  constructor(
    @Inject(SupportService) private readonly support: SupportService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  private run(req: AuthedRequest, reply: FastifyReply, staff: StaffPrincipal, endpoint: string, request: unknown, handler: Parameters<typeof idempotent>[1]): Promise<JsonValue> {
    return idempotent({ idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint, request }, handler);
  }

  @Get('tickets')
  @RequirePermission('answer_tickets')
  async list(@CurrentStaff() staff: StaffPrincipal, @Query() raw: unknown): Promise<JsonValue> {
    return (await this.support.staffList(staff, parseBody(staffSupportListQuerySchema, raw))) as unknown as JsonValue;
  }

  @Get('tickets/:id')
  @RequirePermission('answer_tickets')
  async detail(@Param('id') rawId: string): Promise<JsonValue> {
    const found = await this.support.staffDetail(parseId(rawId));
    if (!found) throw notFound('Ticket');
    return found as unknown as JsonValue;
  }

  @Post('tickets/:id/reply')
  @RequirePermission('answer_tickets')
  async reply(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(staffSupportReplySchema, raw);
    const meta = getRequestMeta(req);
    return this.run(req, reply, staff, 'POST /v1/staff/support/tickets/:id/reply', { id, ...body }, (trx) => this.support.reply(trx, staff, id, body.body, meta));
  }

  @Post('tickets/:id/note')
  @RequirePermission('answer_tickets')
  async note(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(staffSupportReplySchema, raw);
    const meta = getRequestMeta(req);
    return this.run(req, reply, staff, 'POST /v1/staff/support/tickets/:id/note', { id, ...body }, (trx) => this.support.note(trx, staff, id, body.body, meta));
  }

  @Post('tickets/:id/assign')
  @RequirePermission('answer_tickets')
  async assign(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(staffSupportAssignSchema, raw);
    const meta = getRequestMeta(req);
    return this.run(req, reply, staff, 'POST /v1/staff/support/tickets/:id/assign', { id, ...body }, (trx) => this.support.assign(trx, staff, id, body.staffId, meta));
  }

  @Post('tickets/:id/close')
  @RequirePermission('answer_tickets')
  async close(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseId(rawId);
    parseBody(supportCloseSchema, raw ?? {});
    const meta = getRequestMeta(req);
    return this.run(req, reply, staff, 'POST /v1/staff/support/tickets/:id/close', { id }, (trx) => this.support.closeByStaff(trx, staff, id, meta));
  }

  @Get('replies')
  @RequirePermission('answer_tickets')
  async replies(): Promise<JsonValue> {
    return { replies: await this.support.cannedReplies() };
  }

  @Post('replies')
  @RequirePermission('answer_tickets')
  async createReply(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(cannedReplyCreateSchema, raw);
    const meta = getRequestMeta(req);
    return this.run(req, reply, staff, 'POST /v1/staff/support/replies', body, (trx) => this.support.createCanned(trx, staff, body, meta));
  }

  @Post('replies/:id')
  @RequirePermission('answer_tickets')
  async updateReply(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(cannedReplyUpdateSchema, raw);
    const meta = getRequestMeta(req);
    return this.run(req, reply, staff, 'POST /v1/staff/support/replies/:id', { id, ...body }, (trx) => this.support.updateCanned(trx, staff, id, body, meta));
  }
}
