import type { FastifyRequest } from 'fastify';

export const CUSTOMER_SESSION_COOKIE = 'sg_customer_session';
export const STAFF_SESSION_COOKIE = 'sg_staff_session';

export interface StaffPrincipal {
  id: string;
  username: string;
  displayName: string;
  roleCode: string;
  permissions: ReadonlySet<string>;
  sessionId: string;
  /** Signed in with a temporary password: only the password change is open. */
  mustChangePassword: boolean;
}

export interface CustomerPrincipal {
  id: string;
  mobileE164: string;
  sessionId: string;
}

export interface AuthedRequest extends FastifyRequest {
  staff?: StaffPrincipal;
  customer?: CustomerPrincipal;
}
