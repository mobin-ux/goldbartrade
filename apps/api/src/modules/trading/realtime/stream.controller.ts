import { Controller, Get, Inject, Req, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { CustomerPrincipal } from '../../platform/identity-access/domain/principal.js';
import { CurrentCustomer, CustomerGuard, StaffAuthenticated, StaffGuard } from '../../platform/identity-access/http/auth.guards.js';
import { EventBus } from './event-bus.js';
import { openEventStream } from './sse.js';

/** Customer SSE: published prices for everyone, order status for the session customer only. */
@Controller('v1/stream')
@UseGuards(CustomerGuard)
export class CustomerStreamController {
  constructor(@Inject(EventBus) private readonly bus: EventBus) {}

  @Get()
  stream(@Req() req: FastifyRequest, @Res() reply: FastifyReply, @CurrentCustomer() customer: CustomerPrincipal): void {
    openEventStream(req, reply, this.bus, (e) => e.audience.kind === 'all' || (e.audience.kind === 'customer' && e.audience.customerId === customer.id));
  }
}

/** Staff SSE: prices and desk-queue changes (order ids and transition names only). */
@Controller('v1/staff/stream')
@UseGuards(StaffGuard)
export class StaffStreamController {
  constructor(@Inject(EventBus) private readonly bus: EventBus) {}

  @Get()
  @StaffAuthenticated()
  stream(@Req() req: FastifyRequest, @Res() reply: FastifyReply): void {
    openEventStream(req, reply, this.bus, (e) => e.audience.kind === 'all' || e.audience.kind === 'staff');
  }
}
