import { Body, Controller, Get, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import { customerPreferencesUpdateSchema, type CustomerPreferences } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { getRequestMeta, parseBody } from '../../../common/http.js';
import type { JsonValue } from '../../../db/types.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { idempotent } from '../../platform/idempotency/http-helpers.js';
import type { AuthedRequest, CustomerPrincipal } from '../../platform/identity-access/domain/principal.js';
import { CurrentCustomer, CustomerGuard } from '../../platform/identity-access/http/auth.guards.js';
import { PreferenceService } from './preference.service.js';

@Controller('v1/preferences')
@UseGuards(CustomerGuard)
export class PreferencesController {
  constructor(
    @Inject(PreferenceService) private readonly preferences: PreferenceService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  async get(@CurrentCustomer() customer: CustomerPrincipal): Promise<{ preferences: CustomerPreferences }> {
    return { preferences: await this.preferences.get(customer.id) };
  }

  @Post()
  async update(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(customerPreferencesUpdateSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/preferences', request: body },
      (trx) => this.preferences.update(trx, customer.id, body, meta),
    );
  }
}
