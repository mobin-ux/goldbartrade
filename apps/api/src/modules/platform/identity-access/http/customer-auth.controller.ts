import { Body, Controller, Get, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import { otpRequestSchema, otpVerifySchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { clearSessionCookie, serializeSessionCookie } from '../../../../common/cookies.js';
import { getRequestMeta, parseBody, requireIdempotencyKey, sendIdempotent } from '../../../../common/http.js';
import { IdempotencyService } from '../../idempotency/idempotency.service.js';
import { CustomerAuthService } from '../application/customer-auth.service.js';
import { CUSTOMER_SESSION_COOKIE, type AuthedRequest, type CustomerPrincipal } from '../domain/principal.js';
import { CurrentCustomer, CustomerGuard, CustomerPublic, OpenWhileLocked } from './auth.guards.js';

@Controller('v1')
@UseGuards(CustomerGuard)
export class CustomerAuthController {
  constructor(
    @Inject(CustomerAuthService) private readonly auth: CustomerAuthService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Post('auth/otp/request')
  @CustomerPublic()
  async requestOtp(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @Body() raw: unknown) {
    const body = parseBody(otpRequestSchema, raw);
    const key = requireIdempotencyKey(req);
    const meta = getRequestMeta(req);
    const result = await this.idempotency.execute(
      { actor: { type: 'anonymous' }, key, endpoint: 'POST /v1/auth/otp/request', request: body },
      (trx) => this.auth.requestOtp(trx, { mobile: body.mobile, deviceId: body.deviceId }, meta),
    );
    return sendIdempotent(reply, result);
  }

  @Post('auth/otp/verify')
  @CustomerPublic()
  async verifyOtp(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @Body() raw: unknown) {
    const body = parseBody(otpVerifySchema, raw);
    const key = requireIdempotencyKey(req);
    const meta = getRequestMeta(req);
    const result = await this.idempotency.execute(
      { actor: { type: 'anonymous' }, key, endpoint: 'POST /v1/auth/otp/verify', request: body },
      (trx) => this.auth.verifyOtp(trx, { mobile: body.mobile, code: body.code, deviceId: body.deviceId }, meta),
    );
    if (result.extra) {
      const maxAge = (result.extra.session.expiresAt.getTime() - Date.now()) / 1000;
      void reply.header(
        'Set-Cookie',
        serializeSessionCookie(CUSTOMER_SESSION_COOKIE, result.extra.session.token, { maxAgeSeconds: maxAge }),
      );
    }
    return sendIdempotent(reply, result);
  }

  @Post('auth/logout')
  @OpenWhileLocked()
  async logout(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentCustomer() customer: CustomerPrincipal,
  ) {
    const key = requireIdempotencyKey(req);
    const meta = getRequestMeta(req);
    const result = await this.idempotency.execute(
      { actor: { type: 'customer', id: customer.id }, key, endpoint: 'POST /v1/auth/logout', request: {} },
      (trx) => this.auth.logout(trx, customer.id, customer.sessionId, meta),
    );
    void reply.header('Set-Cookie', clearSessionCookie(CUSTOMER_SESSION_COOKIE));
    return sendIdempotent(reply, result);
  }

  /** Minimal profile: the id only (no PII beyond what the session already proves). */
  @Get('me')
  me(@CurrentCustomer() customer: CustomerPrincipal): { customer: { id: string } } {
    return { customer: { id: customer.id } };
  }
}
