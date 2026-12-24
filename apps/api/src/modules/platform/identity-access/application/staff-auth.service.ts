import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type StaffPasswordChange } from '@sharghi/contracts';
import { sql } from 'kysely';
import * as OTPAuth from 'otpauth';
import { errorBody, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import { AuditService } from '../../audit/audit.service.js';
import type { HandlerResult } from '../../idempotency/idempotency.service.js';
import { SettingsService } from '../../settings/settings.service.js';
import type { StaffPrincipal } from '../domain/principal.js';
import { PasswordHasher } from '../infra/password-hasher.js';
import { decryptField, IDENTITY_SECRETS, type IdentitySecrets } from '../infra/secrets.js';
import { SessionService, type CreatedSession } from './session.service.js';

export const TOTP_ISSUER = 'Sharghi Gold';

export interface StaffSessionExtra {
  staffId: string;
  session: CreatedSession;
}

export function userAgentBinding(userAgent: string | null): string | null {
  return userAgent ? createHash('sha256').update(userAgent).digest('hex').slice(0, 32) : null;
}

export function buildTotp(base32Secret: string, label: string): OTPAuth.TOTP {
  return new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(base32Secret),
  });
}

/**
 * Staff sign-in: username + password (Argon2id) + mandatory TOTP, IP allow-list, lockout after N
 * failures, and an audit event for every success and failure. Wrong username, wrong password and
 * wrong TOTP are indistinguishable to the caller.
 */
@Injectable()
export class StaffAuthService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(PasswordHasher) private readonly hasher: PasswordHasher,
    @Inject(IDENTITY_SECRETS) private readonly secrets: IdentitySecrets,
  ) {}

  /** What the sign-in page tells staff before they sign in (no account data). */
  async loginPolicy(): Promise<{ lockoutAttempts: number; ipAllowlistEnforced: boolean }> {
    return {
      lockoutAttempts: await this.settings.getInt('security.staff_lockout_failed_attempts'),
      ipAllowlistEnforced: await this.settings.getBool('security.staff_ip_allowlist_enforced'),
    };
  }

  /** Application-level IP allow-list (the reverse proxy enforces it too). Empty list denies all. */
  async isIpAllowed(ip: string | null, trx?: Db): Promise<boolean> {
    const enforced = await this.settings.getBool('security.staff_ip_allowlist_enforced', trx);
    if (!enforced) {
      return true;
    }
    if (!ip) {
      return false;
    }
    const row = await (trx ?? this.db)
      .selectFrom('staff_ip_allowlist')
      .select('id')
      .where('enabled', '=', true)
      .where(sql<boolean>`${ip}::inet <<= cidr`)
      .limit(1)
      .executeTakeFirst();
    return row !== undefined;
  }

  async login(
    trx: Db,
    input: { username: string; password: string; totp: string },
    meta: RequestMeta,
  ): Promise<HandlerResult<StaffSessionExtra>> {
    const username = input.username.trim().toLowerCase();
    const refuse = async (
      status: number,
      code: ErrorCode,
      reason: string,
      staffId?: string,
    ): Promise<HandlerResult<StaffSessionExtra>> => {
      await this.audit.append(
        {
          actorType: staffId ? 'staff' : 'anonymous',
          actorId: staffId,
          action: 'staff.login.failed',
          entityType: 'staff_user',
          entityId: staffId ?? null,
          after: { reason, username },
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
        trx,
      );
      return { status, body: errorBody(code, 'Sign-in refused') };
    };

    if (!(await this.isIpAllowed(meta.ip, trx))) {
      return refuse(403, ErrorCode.IP_NOT_ALLOWED, 'ip_not_allowed');
    }

    const user = await trx
      .selectFrom('staff_users')
      .selectAll()
      .where('username', '=', username)
      .forUpdate()
      .executeTakeFirst();
    if (!user || user.status !== 'ACTIVE') {
      await this.hasher.dummyVerify(input.password);
      return refuse(401, ErrorCode.INVALID_CREDENTIALS, user ? 'disabled' : 'unknown_user');
    }

    const locked = await trx
      .selectFrom('staff_users')
      .select(sql<boolean>`locked_until IS NOT NULL AND locked_until > now()`.as('locked'))
      .where('id', '=', user.id)
      .executeTakeFirstOrThrow();
    if (locked.locked) {
      return refuse(423, ErrorCode.ACCOUNT_LOCKED, 'locked', user.id);
    }

    const passwordOk = await this.hasher.verify(user.password_hash, input.password);
    let totpOk = false;
    if (passwordOk && user.totp_enabled && user.totp_secret_enc) {
      const secret = decryptField(this.secrets.fieldKey, user.totp_secret_enc);
      totpOk = buildTotp(secret, user.username).validate({ token: input.totp, window: 1 }) !== null;
    }
    if (passwordOk && !user.totp_enabled) {
      // Second factor is mandatory (brief §13): no session without an enrolled TOTP.
      return refuse(403, ErrorCode.MFA_NOT_ENROLLED, 'mfa_not_enrolled', user.id);
    }

    if (!passwordOk || !totpOk) {
      const [maxFailures, lockMinutes] = await Promise.all([
        this.settings.getInt('security.staff_lockout_failed_attempts', trx),
        this.settings.getInt('security.staff_lockout_minutes', trx),
      ]);
      const failures = user.failed_login_count + 1;
      if (failures >= maxFailures) {
        await trx
          .updateTable('staff_users')
          .set({
            failed_login_count: 0,
            locked_until: sql<Date>`now() + ${lockMinutes} * interval '1 minute'`,
          })
          .where('id', '=', user.id)
          .execute();
        await this.audit.append(
          {
            actorType: 'staff',
            actorId: user.id,
            action: 'staff.locked',
            entityType: 'staff_user',
            entityId: user.id,
            after: { lockMinutes },
            ip: meta.ip,
            userAgent: meta.userAgent,
          },
          trx,
        );
      } else {
        await trx.updateTable('staff_users').set({ failed_login_count: failures }).where('id', '=', user.id).execute();
      }
      return refuse(401, ErrorCode.INVALID_CREDENTIALS, passwordOk ? 'bad_totp' : 'bad_password', user.id);
    }

    await trx
      .updateTable('staff_users')
      .set({ failed_login_count: 0, locked_until: null })
      .where('id', '=', user.id)
      .execute();
    const maxHours = await this.settings.getInt('security.staff_session_max_hours', trx);
    const session = await this.sessions.create(trx, {
      actorType: 'staff',
      actorId: user.id,
      ttlSeconds: maxHours * 3600,
      ip: meta.ip,
      userAgent: meta.userAgent,
      deviceBinding: userAgentBinding(meta.userAgent),
    });
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: user.id,
        action: 'staff.login',
        entityType: 'session',
        entityId: session.id,
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    const principal = await this.loadPrincipal(user.id, session.id, trx);
    return {
      status: 200,
      body: principal ? staffBody(principal) : { ok: true },
      extra: { staffId: user.id, session },
    };
  }

  async logout(trx: Db, staff: StaffPrincipal, meta: RequestMeta): Promise<HandlerResult> {
    await this.sessions.revoke(staff.sessionId, trx);
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: 'staff.logout',
        entityType: 'session',
        entityId: staff.sessionId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return { status: 200, body: { ok: true } };
  }

  /** Active staff member with role and permissions (read fresh each request: revocation is immediate). */
  async loadPrincipal(staffId: string, sessionId: string, trx?: Db): Promise<StaffPrincipal | undefined> {
    const db = trx ?? this.db;
    const user = await db
      .selectFrom('staff_users as u')
      .innerJoin('roles as r', 'r.id', 'u.role_id')
      .select(['u.id', 'u.username', 'u.display_name', 'u.must_change_password', 'r.id as role_id', 'r.code as role_code'])
      .where('u.id', '=', staffId)
      .where('u.status', '=', 'ACTIVE')
      .executeTakeFirst();
    if (!user) {
      return undefined;
    }
    const perms = await db
      .selectFrom('role_permissions')
      .select('permission_code')
      .where('role_id', '=', user.role_id)
      .execute();
    return {
      id: user.id,
      username: user.username,
      displayName: user.display_name,
      roleCode: user.role_code,
      permissions: new Set(perms.map((p) => p.permission_code)),
      sessionId,
      mustChangePassword: user.must_change_password,
    };
  }

  /**
   * The signed-in member's authenticator code, asked again before an action that a stolen session must
   * not reach. A wrong code counts towards the same lockout as sign-in; a locked account is refused
   * here too, so the code cannot be guessed. Null when the code is right.
   */
  async checkTotp(trx: Db, staff: Pick<StaffPrincipal, 'id'>, totp: string, purpose: string, meta: RequestMeta): Promise<HandlerResult | null> {
    const user = await trx
      .selectFrom('staff_users')
      .select(['id', 'username', 'totp_enabled', 'totp_secret_enc', 'failed_login_count', sql<boolean>`locked_until IS NOT NULL AND locked_until > now()`.as('locked')])
      .where('id', '=', staff.id)
      .where('status', '=', 'ACTIVE')
      .forUpdate()
      .executeTakeFirstOrThrow();
    if (user.locked) {
      return { status: 423, body: errorBody(ErrorCode.ACCOUNT_LOCKED, 'Too many wrong codes; try again later') };
    }
    if (user.totp_enabled && user.totp_secret_enc !== null) {
      const secret = decryptField(this.secrets.fieldKey, user.totp_secret_enc);
      if (buildTotp(secret, user.username).validate({ token: totp, window: 1 }) !== null) {
        if (user.failed_login_count > 0) await trx.updateTable('staff_users').set({ failed_login_count: 0 }).where('id', '=', user.id).execute();
        return null;
      }
    }
    const [maxFailures, lockMinutes] = await Promise.all([
      this.settings.getInt('security.staff_lockout_failed_attempts', trx),
      this.settings.getInt('security.staff_lockout_minutes', trx),
    ]);
    const failures = user.failed_login_count + 1;
    const lock = failures >= maxFailures;
    await trx
      .updateTable('staff_users')
      .set(lock ? { failed_login_count: 0, locked_until: sql<Date>`now() + ${lockMinutes} * interval '1 minute'` } : { failed_login_count: failures })
      .where('id', '=', user.id)
      .execute();
    await this.audit.append(
      { actorType: 'staff', actorId: user.id, action: 'staff.code_refused', entityType: 'staff_user', entityId: user.id, after: { purpose, locked: lock }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return { status: 403, body: errorBody(ErrorCode.OTP_INVALID, 'The authenticator code is wrong') };
  }

  /**
   * Own password change (required after a temporary password). The other sessions of the member
   * end; this one stays. The request is never stored with the idempotency key.
   */
  async changePassword(trx: Db, staff: StaffPrincipal, input: StaffPasswordChange, meta: RequestMeta): Promise<HandlerResult> {
    const user = await trx
      .selectFrom('staff_users')
      .select(['id', 'password_hash'])
      .where('id', '=', staff.id)
      .where('status', '=', 'ACTIVE')
      .forUpdate()
      .executeTakeFirst();
    if (!user) {
      return { status: 401, body: errorBody(ErrorCode.UNAUTHORIZED, 'Account is not active') };
    }
    if (!(await this.hasher.verify(user.password_hash, input.currentPassword))) {
      await this.audit.append(
        {
          actorType: 'staff',
          actorId: staff.id,
          action: 'staff.password_change_failed',
          entityType: 'staff_user',
          entityId: staff.id,
          after: { reason: 'bad_password' },
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
        trx,
      );
      return { status: 401, body: errorBody(ErrorCode.INVALID_CREDENTIALS, 'The current password is wrong') };
    }
    if (input.newPassword === input.currentPassword) {
      return { status: 422, body: errorBody(ErrorCode.VALIDATION, 'The new password must differ from the current one') };
    }
    await trx
      .updateTable('staff_users')
      .set({ password_hash: await this.hasher.hash(input.newPassword), must_change_password: false })
      .where('id', '=', staff.id)
      .execute();
    await trx
      .updateTable('sessions')
      .set({ revoked_at: sql<Date>`now()` })
      .where('actor_type', '=', 'staff')
      .where('actor_id', '=', staff.id)
      .where('id', '!=', staff.sessionId)
      .where('revoked_at', 'is', null)
      .execute();
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: staff.id,
        action: 'staff.password_changed',
        entityType: 'staff_user',
        entityId: staff.id,
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return { status: 200, body: { ok: true } };
  }
}

export function staffBody(p: StaffPrincipal): {
  staff: { id: string; username: string; displayName: string; role: string; permissions: string[]; mustChangePassword: boolean };
} {
  return {
    staff: {
      id: p.id,
      username: p.username,
      displayName: p.displayName,
      role: p.roleCode,
      permissions: [...p.permissions].sort(),
      mustChangePassword: p.mustChangePassword,
    },
  };
}
