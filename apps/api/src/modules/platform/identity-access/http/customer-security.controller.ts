import { Body, Controller, Get, Inject, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { passcodeOffRequestSchema, passcodeSetRequestSchema, passcodeUnlockRequestSchema, type SecurityView } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { clearSessionCookie } from '../../../../common/cookies.js';
import { getRequestMeta, parseBody, requireIdempotencyKey, sendIdempotent } from '../../../../common/http.js';
import type { JsonValue } from '../../../../db/types.js';
import { IdempotencyService } from '../../idempotency/idempotency.service.js';
import { idempotent, idempotentWithPrepare, parseId } from '../../idempotency/http-helpers.js';
import { CustomerSecurityService } from '../application/customer-security.service.js';
import { CUSTOMER_SESSION_COOKIE, type AuthedRequest, type CustomerPrincipal } from '../domain/principal.js';
import { CurrentCustomer, CustomerGuard, OpenWhileLocked } from './auth.guards.js';

/** Security.dc.html and Passcode.dc.html: the app passcode and the customer's signed-in devices. */
@Controller('v1/security')
@UseGuards(CustomerGuard)
export class CustomerSecurityController {
  constructor(
    @Inject(CustomerSecurityService) private readonly security: CustomerSecurityService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  view(@CurrentCustomer() customer: CustomerPrincipal): Promise<SecurityView> {
    return this.security.view(customer);
  }

  /** SMS step-up code before the passcode is set, changed or turned off. */
  @Post('passcode/otp')
  async passcodeOtp(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
  ): Promise<JsonValue> {
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/security/passcode/otp', request: {} },
      (trx) => this.security.requestStepUp(trx, customer, meta),
    );
  }

  @Post('passcode')
  async setPasscode(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(passcodeSetRequestSchema, raw);
    const meta = getRequestMeta(req);
    const request = { challengeId: body.challengeId, code: body.code, passcodeTag: this.security.passcodeTag(customer.id, body.passcode) };
    return idempotentWithPrepare(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/security/passcode', request },
      () => this.security.hashPasscode(customer.id, body.passcode),
      (trx, hash) => this.security.setPasscode(trx, customer, body, hash, meta),
    );
  }

  @Post('passcode/off')
  async turnOff(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(passcodeOffRequestSchema, raw);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/security/passcode/off', request: body },
      (trx) => this.security.turnOff(trx, customer, body, meta),
    );
  }

  /** The lock screen. Too many wrong passcodes sign this device out and clear its cookie. */
  @Post('unlock')
  @OpenWhileLocked()
  async unlock(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Body() raw: unknown,
  ): Promise<JsonValue> {
    const body = parseBody(passcodeUnlockRequestSchema, raw);
    const key = requireIdempotencyKey(req);
    const meta = getRequestMeta(req);
    const result = await this.idempotency.execute(
      {
        actor: { type: 'customer', id: customer.id },
        key,
        endpoint: 'POST /v1/security/unlock',
        request: { passcodeTag: this.security.passcodeTag(customer.id, body.passcode) },
      },
      (trx) => this.security.unlock(trx, customer, body.passcode, meta),
    );
    if (result.status === 401) {
      void reply.header('Set-Cookie', clearSessionCookie(CUSTOMER_SESSION_COOKIE));
    }
    return sendIdempotent(reply, result);
  }

  @Post('devices/sign-out-others')
  async signOutOthers(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
  ): Promise<JsonValue> {
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/security/devices/sign-out-others', request: {} },
      (trx) => this.security.revokeOthers(trx, customer, meta),
    );
  }

  @Post('devices/:id/sign-out')
  async signOutDevice(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
    @Param('id') rawId: string,
  ): Promise<JsonValue> {
    const id = parseId(rawId);
    const meta = getRequestMeta(req);
    return idempotent(
      { idempotency: this.idempotency, req, reply, actor: { type: 'customer', id: customer.id }, endpoint: 'POST /v1/security/devices/:id/sign-out', request: { id } },
      (trx) => this.security.revokeDevice(trx, customer, id, meta),
    );
  }
}
