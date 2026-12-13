import { Body, Controller, Get, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import { staffLoginSchema, staffPasswordChangeSchema } from '@sharghi/contracts';
import type { FastifyReply } from 'fastify';
import { clearSessionCookie, serializeSessionCookie } from '../../../../common/cookies.js';
import { getRequestMeta, parseBody, requireIdempotencyKey, sendIdempotent } from '../../../../common/http.js';
import { IdempotencyService } from '../../idempotency/idempotency.service.js';
import { StaffAuthService, staffBody } from '../application/staff-auth.service.js';
import { STAFF_SESSION_COOKIE, type AuthedRequest, type StaffPrincipal } from '../domain/principal.js';
import { CurrentStaff, OpenDuringPasswordChange, StaffAuthenticated, StaffGuard, StaffPublic } from './auth.guards.js';

@Controller('v1/staff')
@UseGuards(StaffGuard)
export class StaffAuthController {
  constructor(
    @Inject(StaffAuthService) private readonly auth: StaffAuthService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Post('auth/login')
  @StaffPublic()
  async login(@Req() req: AuthedRequest, @Res({ passthrough: true }) reply: FastifyReply, @Body() raw: unknown) {
    const body = parseBody(staffLoginSchema, raw);
    const key = requireIdempotencyKey(req);
    const meta = getRequestMeta(req);
    const result = await this.idempotency.execute(
      { actor: { type: 'anonymous' }, key, endpoint: 'POST /v1/staff/auth/login', request: { username: body.username } },
      (trx) => this.auth.login(trx, body, meta),
    );
    if (result.extra) {
      const maxAge = (result.extra.session.expiresAt.getTime() - Date.now()) / 1000;
      void reply.header(
        'Set-Cookie',
        serializeSessionCookie(STAFF_SESSION_COOKIE, result.extra.session.token, { maxAgeSeconds: maxAge }),
      );
    }
    return sendIdempotent(reply, result);
  }

  @Get('auth/policy')
  @StaffPublic()
  policy(): Promise<{ lockoutAttempts: number; ipAllowlistEnforced: boolean }> {
    return this.auth.loginPolicy();
  }

  @Post('auth/logout')
  @StaffAuthenticated()
  @OpenDuringPasswordChange()
  async logout(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
  ) {
    const key = requireIdempotencyKey(req);
    const meta = getRequestMeta(req);
    const result = await this.idempotency.execute(
      { actor: { type: 'staff', id: staff.id }, key, endpoint: 'POST /v1/staff/auth/logout', request: {} },
      (trx) => this.auth.logout(trx, staff, meta),
    );
    void reply.header('Set-Cookie', clearSessionCookie(STAFF_SESSION_COOKIE));
    return sendIdempotent(reply, result);
  }

  /** The signed-in member. The admin pages read it as `auth/me`; `me` stays for older callers. */
  /** Own password change. Only a fingerprint-free `{}` is kept with the idempotency key. */
  @Post('auth/password')
  @StaffAuthenticated()
  @OpenDuringPasswordChange()
  async changePassword(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @CurrentStaff() staff: StaffPrincipal,
    @Body() raw: unknown,
  ) {
    const body = parseBody(staffPasswordChangeSchema, raw);
    const key = requireIdempotencyKey(req);
    const meta = getRequestMeta(req);
    const result = await this.idempotency.execute(
      { actor: { type: 'staff', id: staff.id }, key, endpoint: 'POST /v1/staff/auth/password', request: {} },
      (trx) => this.auth.changePassword(trx, staff, body, meta),
    );
    return sendIdempotent(reply, result);
  }

  @Get(['me', 'auth/me'])
  @StaffAuthenticated()
  @OpenDuringPasswordChange()
  me(@CurrentStaff() staff: StaffPrincipal): ReturnType<typeof staffBody> {
    return staffBody(staff);
  }
}
