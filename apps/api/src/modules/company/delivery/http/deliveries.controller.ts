import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import {
  deliveryCancelSchema,
  deliveryCreateSchema,
  ErrorCode,
  staffDeliveryCancelSchema,
  staffDeliveryHandOverSchema,
  staffDeliveryListQuerySchema,
  staffDeliveryPrepareSchema,
  staffDeliveryRescheduleSchema,
  staffDeliveryResendSchema,
} from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { ApiException, getRequestMeta, parseBody } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { CustomerContextLoader } from '../../../customer-access/common/customer-context.js';
import { checkUpload } from '../../../customer-access/common/uploads.js';
import { idempotent, idempotentWithPrepare, notFound, parseId } from '../../../platform/idempotency/http-helpers.js';
import { IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, CustomerPrincipal, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import { CurrentCustomer, CurrentStaff, CustomerGuard, RequirePermission, StaffGuard } from '../../../platform/identity-access/http/auth.guards.js';
import { actorOf } from '../../inventory/http/idempotent-staff.js';
import { DeliveryService } from '../application/delivery.service.js';

/** Delivery.dc.html / DeliveryDone.dc.html: book, read and cancel a delivery. */
@Controller('v1/deliveries')
@UseGuards(CustomerGuard)
export class DeliveriesController {
  constructor(
    @Inject(DeliveryService) private readonly deliveries: DeliveryService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(CustomerContextLoader) private readonly customers: CustomerContextLoader,
  ) {}

  @Get('options')
  async options(@CurrentCustomer() customer: CustomerPrincipal): Promise<JsonValue> {
    return { options: await this.deliveries.options(customer.id) } as unknown as JsonValue;
  }

  @Get()
  async list(@CurrentCustomer() customer: CustomerPrincipal): Promise<JsonValue> {
    return { deliveries: await this.deliveries.listForCustomer(customer.id) };
  }

  @Get(':id')
  async get(@CurrentCustomer() customer: CustomerPrincipal, @Param('id') rawId: string): Promise<JsonValue> {
    const found = await this.deliveries.getForCustomer(customer.id, parseId(rawId));
    if (!found) throw notFound('Delivery');
    return found as unknown as JsonValue;
  }

  @Post()
  async create(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() principal: CustomerPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(deliveryCreateSchema, raw);
    const customer = await this.customers.load(principal);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/deliveries', request: body },
      (trx) => this.deliveries.create(trx, customer, body, meta),
    );
  }

  @Post(':id/cancel')
  async cancel(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() principal: CustomerPrincipal,
    @Param('id') rawId: string,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    parseBody(deliveryCancelSchema, raw ?? {});
    const customer = await this.customers.load(principal);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/deliveries/:id/cancel', request: { id } },
      (trx) => this.deliveries.cancelByCustomer(trx, customer, id, meta),
    );
  }
}

/** AdminDelivery.dc.html: the queue, set-aside, code, reschedule, cancel and the counter hand-over. */
@Controller('v1/staff/deliveries')
@UseGuards(StaffGuard)
export class StaffDeliveriesController {
  constructor(
    @Inject(DeliveryService) private readonly deliveries: DeliveryService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  private run(req: AuthedRequest, reply: FastifyReply, staff: StaffPrincipal, endpoint: string, request: unknown, handler: Parameters<typeof idempotent>[1]): Promise<JsonValue> {
    return idempotent({ idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint, request }, handler);
  }

  @Get()
  @RequirePermission('view_dashboard_reports')
  async list(@Query() raw: unknown): Promise<JsonValue> {
    return (await this.deliveries.staffList(parseBody(staffDeliveryListQuerySchema, raw))) as unknown as JsonValue;
  }

  @Get(':id')
  @RequirePermission('view_dashboard_reports')
  async detail(@Param('id') rawId: string): Promise<JsonValue> {
    const found = await this.deliveries.staffDetail(parseId(rawId));
    if (!found) throw notFound('Delivery');
    return found as unknown as JsonValue;
  }

  /** The signed hand-over receipt (viewing is audited). */
  @Get(':id/receipt')
  @RequirePermission('open_safe')
  async receipt(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id') rawId: string,
  ): Promise<Buffer> {
    const file = await this.deliveries.receipt(parseId(rawId), staff.id, getRequestMeta(req));
    void reply.header('Content-Type', file.contentType).header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
    return Buffer.from(file.bytes);
  }

  @Post(':id/prepare')
  @RequirePermission('open_safe')
  async prepare(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(staffDeliveryPrepareSchema, raw);
    const meta = getRequestMeta(req);
    return this.run(req, reply, staff, 'POST /v1/staff/deliveries/:id/prepare', { id, ...body }, (trx) => this.deliveries.prepare(trx, actorOf(staff), id, body, meta));
  }

  @Post(':id/resend-code')
  @RequirePermission('open_safe')
  async resend(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseId(rawId);
    parseBody(staffDeliveryResendSchema, raw ?? {});
    const meta = getRequestMeta(req);
    return this.run(req, reply, staff, 'POST /v1/staff/deliveries/:id/resend-code', { id }, (trx) => this.deliveries.resendCode(trx, actorOf(staff), id, meta));
  }

  @Post(':id/reschedule')
  @RequirePermission('open_safe')
  async reschedule(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(staffDeliveryRescheduleSchema, raw);
    const meta = getRequestMeta(req);
    return this.run(req, reply, staff, 'POST /v1/staff/deliveries/:id/reschedule', { id, ...body }, (trx) => this.deliveries.reschedule(trx, actorOf(staff), id, body.slotStart, meta));
  }

  @Post(':id/cancel')
  @RequirePermission('open_safe')
  async cancel(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(staffDeliveryCancelSchema, raw);
    const meta = getRequestMeta(req);
    return this.run(req, reply, staff, 'POST /v1/staff/deliveries/:id/cancel', { id, ...body }, (trx) => this.deliveries.cancelByStaff(trx, actorOf(staff), id, body.reason, meta));
  }

  @Post(':id/hand-over')
  @RequirePermission('open_safe')
  async handOver(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @CurrentStaff() staff: StaffPrincipal, @Param('id') rawId: string, @Body() raw: unknown): Promise<JsonValue> {
    const id = parseId(rawId);
    const body = parseBody(staffDeliveryHandOverSchema, raw);
    const meta = getRequestMeta(req);
    return idempotentWithPrepare(
      { idempotency: this.idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint: 'POST /v1/staff/deliveries/:id/hand-over', request: { id, ...body } },
      async () => {
        const upload = checkUpload(body.receipt.dataBase64, body.receipt.contentType, ['image/jpeg', 'image/png']);
        if (!upload) throw new ApiException(400, ErrorCode.UPLOAD_REJECTED, 'Receipt image rejected (type or size)');
        return this.deliveries.storeReceipt(id, upload);
      },
      (trx, receiptKey) => this.deliveries.handOver(trx, actorOf(staff), id, body, receiptKey, meta),
    );
  }
}
