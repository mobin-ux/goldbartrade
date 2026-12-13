import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode } from '@sharghi/contracts';
import { parseCookies } from '../../../../common/cookies.js';
import { adminOrigins, assertCsrfSafe, customerOrigins } from '../../../../common/csrf.js';
import { ApiException } from '../../../../common/http.js';
import { CustomerAuthService } from '../application/customer-auth.service.js';
import { SessionService } from '../application/session.service.js';
import { StaffAuthService, userAgentBinding } from '../application/staff-auth.service.js';
import {
  CUSTOMER_SESSION_COOKIE,
  STAFF_SESSION_COOKIE,
  type AuthedRequest,
  type CustomerPrincipal,
  type StaffPrincipal,
} from '../domain/principal.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { Db } from '../../../../db/kysely.js';

const STAFF_PUBLIC = 'staff:public';
const STAFF_AUTHENTICATED = 'staff:authenticated';
const STAFF_PERMISSION = 'staff:permission';
const CUSTOMER_PUBLIC = 'customer:public';
const STAFF_OPEN_DURING_PASSWORD_CHANGE = 'staff:password-change-open';

/** Staff endpoint needing no session (login only). */
export const StaffPublic = (): MethodDecorator => SetMetadata(STAFF_PUBLIC, true);
/** Any signed-in staff member (e.g. /me, logout). */
export const StaffAuthenticated = (): MethodDecorator => SetMetadata(STAFF_AUTHENTICATED, true);
/** Signed-in staff member holding this permission. */
export const RequirePermission = (permission: string): MethodDecorator => SetMetadata(STAFF_PERMISSION, permission);
/** Open to a member who signed in with a temporary password (me, logout, the change itself). */
export const OpenDuringPasswordChange = (): MethodDecorator => SetMetadata(STAFF_OPEN_DURING_PASSWORD_CHANGE, true);
export const CustomerPublic = (): MethodDecorator => SetMetadata(CUSTOMER_PUBLIC, true);

export const CurrentStaff = createParamDecorator((_data: unknown, ctx: ExecutionContext): StaffPrincipal => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  if (!req.staff) {
    throw new ApiException(401, ErrorCode.UNAUTHORIZED, 'Not signed in');
  }
  return req.staff;
});

export const CurrentCustomer = createParamDecorator((_data: unknown, ctx: ExecutionContext): CustomerPrincipal => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  if (!req.customer) {
    throw new ApiException(401, ErrorCode.UNAUTHORIZED, 'Not signed in');
  }
  return req.customer;
});

/**
 * Deny-by-default guard for every staff endpoint: a handler with no `@StaffPublic`,
 * `@StaffAuthenticated` or `@RequirePermission` is refused. Also enforces CSRF headers, the
 * application-level IP allow-list and the permission itself.
 */
@Injectable()
export class StaffGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(StaffAuthService) private readonly staffAuth: StaffAuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    assertCsrfSafe(req, adminOrigins());

    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(STAFF_PUBLIC, targets);
    const authenticated = this.reflector.getAllAndOverride<boolean | undefined>(STAFF_AUTHENTICATED, targets);
    const permission = this.reflector.getAllAndOverride<string | undefined>(STAFF_PERMISSION, targets);

    if (!isPublic && !authenticated && !permission) {
      throw new ApiException(403, ErrorCode.FORBIDDEN, 'Endpoint has no access policy (deny by default)');
    }
    if (isPublic) {
      return true;
    }

    const token = parseCookies(req.headers.cookie)[STAFF_SESSION_COOKIE];
    if (!token) {
      throw new ApiException(401, ErrorCode.UNAUTHORIZED, 'Not signed in');
    }
    const ua = req.headers['user-agent'];
    const session = await this.sessions.authenticate(
      token,
      'staff',
      userAgentBinding(typeof ua === 'string' ? ua.slice(0, 512) : null),
    );
    if (!session) {
      throw new ApiException(401, ErrorCode.UNAUTHORIZED, 'Session expired');
    }
    if (!(await this.staffAuth.isIpAllowed(req.ip ?? null))) {
      throw new ApiException(403, ErrorCode.IP_NOT_ALLOWED, 'IP address not allowed');
    }
    const principal = await this.staffAuth.loadPrincipal(session.actorId, session.sessionId);
    if (!principal) {
      throw new ApiException(401, ErrorCode.UNAUTHORIZED, 'Account is not active');
    }
    if (
      principal.mustChangePassword &&
      !this.reflector.getAllAndOverride<boolean | undefined>(STAFF_OPEN_DURING_PASSWORD_CHANGE, targets)
    ) {
      throw new ApiException(403, ErrorCode.PASSWORD_CHANGE_REQUIRED, 'Change the temporary password first');
    }
    if (permission && !principal.permissions.has(permission)) {
      throw new ApiException(403, ErrorCode.FORBIDDEN, 'Missing permission');
    }
    req.staff = principal;
    return true;
  }
}

/** Customer endpoints require a session unless marked `@CustomerPublic`. */
@Injectable()
export class CustomerGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(CustomerAuthService) private readonly customers: CustomerAuthService,
    @Inject(KYSELY) private readonly db: Db,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    assertCsrfSafe(req, customerOrigins());

    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(CUSTOMER_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }
    const token = parseCookies(req.headers.cookie)[CUSTOMER_SESSION_COOKIE];
    if (!token) {
      throw new ApiException(401, ErrorCode.UNAUTHORIZED, 'Not signed in');
    }
    const deviceHeader = req.headers['x-device-id'];
    const session = await this.sessions.authenticate(
      token,
      'customer',
      typeof deviceHeader === 'string' ? deviceHeader : null,
    );
    if (!session) {
      throw new ApiException(401, ErrorCode.UNAUTHORIZED, 'Session expired');
    }
    const customer = await this.customers.findCustomer(session.actorId, this.db);
    if (!customer) {
      throw new ApiException(401, ErrorCode.UNAUTHORIZED, 'Account is not active');
    }
    req.customer = { id: customer.id, mobileE164: customer.mobileE164, sessionId: session.sessionId };
    return true;
  }
}
