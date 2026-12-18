import { Body, Controller, Get, Inject, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { broadcastActionSchema, broadcastCreateSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { idempotent, notFound, parseId } from '../../../platform/idempotency/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, CustomerPrincipal, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentCustomer, CurrentStaff, CustomerGuard, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { BroadcastService } from '../application/broadcast.service.js';

/** What staff sent this customer: the home banner and the full text of a message. */
@Controller('v1/broadcasts')
@UseGuards(CustomerGuard)
export class CustomerBroadcastsController {
  constructor(
    @Inject(BroadcastService) private readonly broadcasts: BroadcastService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get('banner')
  async banner(@CurrentCustomer() customer: CustomerPrincipal): Promise<JsonValue> {
    return { banner: await this.broadcasts.banner(customer.id) };
  }

  @Get(':id')
  async get(@CurrentCustomer() customer: CustomerPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const found = await this.broadcasts.getForCustomer(customer.id, parseId(rawId));
    if (!found) throw notFound('Message');
    return { broadcast: found };
  }

  @Post(':id/open')
  async open(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    parseBody(broadcastActionSchema, raw ?? {});
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/broadcasts/:id/open', request: { id } },
      (trx) => this.broadcasts.open(trx, customer.id, id),
    );
  }

  @Post(':id/dismiss')
  async dismiss(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    parseBody(broadcastActionSchema, raw ?? {});
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/broadcasts/:id/dismiss', request: { id } },
      (trx) => this.broadcasts.dismiss(trx, customer.id, id),
    );
  }
}

/** AdminBroadcast.dc.html: the groups and their sizes, past messages, send or schedule, cancel. */
@Controller('v1/staff/broadcasts')
@UseGuards(StaffGuard)
export class StaffBroadcastsController {
  constructor(
    @Inject(BroadcastService) private readonly broadcasts: BroadcastService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('send_broadcasts')
  async list(): Promise<JsonValue> {
    return (await this.broadcasts.staffList()) as unknown as JsonValue;
  }

  @Post()
  @RequirePermission('send_broadcasts')
  async create(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Body() raw: unknown): Promise<JsonValue> {
    const body = parseBody(broadcastCreateSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/broadcasts', request: body },
      (trx) => this.broadcasts.create(trx, staff, body, meta),
    );
  }

  @Post(':id/cancel')
  @RequirePermission('send_broadcasts')
  async cancel(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    parseBody(broadcastActionSchema, raw ?? {});
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/broadcasts/:id/cancel', request: { id } },
      (trx) => this.broadcasts.cancel(trx, staff, id, meta),
    );
  }
}
