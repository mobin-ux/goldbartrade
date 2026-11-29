import { Controller, Get, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import type { JsonValue } from '../../../db/types.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, CustomerPrincipal } from '../../platform/identity-access/domain/principal.js';
import { CurrentCustomer, CustomerGuard } from '../../platform/identity-access/http/auth.guards.js';
import { idempotent } from '../../platform/idempotency/http-helpers.js';
import { NotificationService } from './notification.service.js';

@Controller('v1/notifications')
@UseGuards(CustomerGuard)
export class NotificationsController {
  constructor(
    @Inject(NotificationService) private readonly notifications: NotificationService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  async list(@CurrentCustomer() customer: CustomerPrincipal): Promise<JsonValue> {
    return this.notifications.list(customer.id);
  }

  @Post('read-all')
  async readAll(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
  ): Promise<JsonValue> {
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/notifications/read-all', request: {} },
      (trx) => this.notifications.readAll(trx, customer.id),
    );
  }
}
