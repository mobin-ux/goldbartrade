import { randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  STAFF_PENDING_TYPES,
  type ChangeStaffRolePayload,
  type CreateStaffPayload,
  type ResetStaff2faPayload,
  type StaffManagementView,
  type StaffSecurityChange,
} from '@sharghi/contracts';
import { sql } from 'kysely';
import * as OTPAuth from 'otpauth';
import { ApiException, errorBody, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import type { JsonValue } from '../../../../db/types.js';
import { ApprovalsService } from '../../approvals/application/approvals.service.js';
import type { ApprovalExecutionContext, StaffActor } from '../../approvals/domain/approval.types.js';
import { AuditService } from '../../audit/audit.service.js';
import type { HandlerResult } from '../../idempotency/idempotency.service.js';
import { SessionService } from '../../identity-access/application/session.service.js';
import { buildTotp } from '../../identity-access/application/staff-auth.service.js';
import { PasswordHasher } from '../../identity-access/infra/password-hasher.js';
import { decryptField, encryptField, IDENTITY_SECRETS, type IdentitySecrets } from '../../identity-access/infra/secrets.js';
import { SettingsService } from '../../settings/settings.service.js';

/** The role that must always keep at least one active member (OPEN UI-83). */
export const GENERAL_MANAGER_ROLE = 'GENERAL_MANAGER';

/** No look-alike characters (0/O, 1/l/I), so the password can be read out and typed. */
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const TEMP_PASSWORD_LENGTH = 16;

export function temporaryPassword(): string {
  let out = '';
  for (let i = 0; i < TEMP_PASSWORD_LENGTH; i += 1) out += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)];
  return out;
}

/** What the handoff ciphertext holds. */
interface HandoffSecret {
  password: string | null;
  totpSecret: string;
}

export interface RevealedHandoff {
  username: string;
  displayName: string;
  password: string | null;
  totpSecret: string;
  otpauthUri: string;
}

/** The board's permission order (AdminStaff "نقش‌ها و دسترسی‌ها"). */
const PERMISSION_ORDER = [
  'view_dashboard_reports',
  'decide_orders',
  'approve_out_of_tolerance',
  'approve_below_cash_floor',
  'submit_price_fee_changes',
  'second_approval_money_price',
  'approve_deposits',
  'pay_withdrawals',
  'trade_counterparties',
  'open_safe',
  'manage_block_customers',
  'kyc_review',
  'answer_tickets',
  'send_broadcasts',
  'settings_staff',
];

const refuse = <E = undefined>(status: number, code: ErrorCode, message: string): HandlerResult<E> => ({ status, body: errorBody(code, message) });

/**
 * AdminStaff (slice E2, P1-14). Adding a member, changing a role and resetting 2FA are maker-checker
 * requests; disabling and enabling apply at once. Every change is audited. Sign-in details made on
 * approval are encrypted for the approver alone and can be read once.
 */
@Injectable()
export class StaffAdminService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(PasswordHasher) private readonly hasher: PasswordHasher,
    @Inject(IDENTITY_SECRETS) private readonly secrets: IdentitySecrets,
  ) {}

  // ---------------------------------------------------------------------------
  // Reading
  // ---------------------------------------------------------------------------

  async view(viewerId: string, db: Db = this.db): Promise<StaffManagementView> {
    const [members, lastSeen, pending, roles, rolePerms, permissions, security, handoffs] = await Promise.all([
      db
        .selectFrom('staff_users as u')
        .innerJoin('roles as r', 'r.id', 'u.role_id')
        .select([
          'u.id',
          'u.username',
          'u.display_name',
          'u.status',
          'u.totp_enabled',
          'u.must_change_password',
          'u.locked_until',
          'r.code as role_code',
          'r.name_fa as role_name',
          sql<boolean>`u.locked_until IS NOT NULL AND u.locked_until > now()`.as('locked'),
        ])
        .orderBy('r.id')
        .orderBy('u.created_at')
        .execute(),
      db
        .selectFrom('sessions')
        .select(['actor_id', sql<Date>`max(last_seen_at)`.as('last_seen')])
        .where('actor_type', '=', 'staff')
        .groupBy('actor_id')
        .execute(),
      db
        .selectFrom('approval_requests')
        .select(['id', 'type', 'payload_json', 'created_at'])
        .where('state', '=', 'PENDING')
        .where('type', 'in', ['CREATE_STAFF', ...STAFF_PENDING_TYPES])
        .orderBy('created_at')
        .execute(),
      db.selectFrom('roles').select(['id', 'code', 'name_fa']).orderBy('id').execute(),
      db.selectFrom('role_permissions').select(['role_id', 'permission_code']).execute(),
      db.selectFrom('permissions').select('code').execute(),
      this.security(db),
      this.openHandoffs(viewerId, db),
    ]);
    const seen = new Map(lastSeen.map((s) => [s.actor_id, s.last_seen]));
    const pendingFor = new Map<string, StaffManagementView['members'][number]['pending']>();
    const pendingNew: StaffManagementView['pendingNew'] = [];
    for (const p of pending) {
      const payload = asObject(p.payload_json);
      if (p.type === 'CREATE_STAFF') {
        pendingNew.push({
          approvalId: p.id,
          username: String(payload['username'] ?? ''),
          displayName: String(payload['displayName'] ?? ''),
          roleCode: String(payload['roleCode'] ?? ''),
          createdAt: p.created_at.toISOString(),
        });
        continue;
      }
      const staffId = payload['staffId'];
      if (typeof staffId !== 'string') continue;
      const list = pendingFor.get(staffId) ?? [];
      list.push({ approvalId: p.id, type: p.type as (typeof STAFF_PENDING_TYPES)[number] });
      pendingFor.set(staffId, list);
    }
    const known = new Set(permissions.map((p) => p.code));
    const order = [...PERMISSION_ORDER.filter((c) => known.has(c)), ...[...known].filter((c) => !PERMISSION_ORDER.includes(c)).sort()];
    return {
      viewerId,
      members: members.map((m) => ({
        id: m.id,
        username: m.username,
        displayName: m.display_name,
        roleCode: m.role_code,
        roleName: m.role_name,
        status: m.status,
        totpEnabled: m.totp_enabled,
        mustChangePassword: m.must_change_password,
        lockedUntil: m.locked && m.locked_until ? m.locked_until.toISOString() : null,
        lastSeenAt: seen.get(m.id)?.toISOString() ?? null,
        pending: pendingFor.get(m.id) ?? [],
      })),
      pendingNew,
      roles: roles.map((r) => ({
        code: r.code,
        name: r.name_fa,
        permissions: order.filter((c) => rolePerms.some((rp) => rp.role_id === r.id && rp.permission_code === c)),
      })),
      permissions: order,
      security,
      handoffs,
    };
  }

  async security(db: Db = this.db): Promise<StaffManagementView['security']> {
    const [ip, idle, attempts] = await Promise.all([
      this.settings.getBool('security.staff_ip_allowlist_enforced', db),
      this.settings.getInt('security.staff_idle_logout_minutes', db),
      this.settings.getInt('security.staff_lockout_failed_attempts', db),
    ]);
    return { totpRequired: true, ipAllowlistEnforced: ip, idleLogoutMinutes: idle, lockoutAttempts: attempts };
  }

  /** Unread, unexpired sign-in details this member approved. */
  async openHandoffs(viewerId: string, db: Db = this.db): Promise<StaffManagementView['handoffs']> {
    const rows = await db
      .selectFrom('staff_credential_handoffs as h')
      .innerJoin('staff_users as u', 'u.id', 'h.staff_id')
      .select(['h.id', 'h.staff_id', 'h.kind', 'h.expires_at', 'u.username', 'u.display_name'])
      .where('h.issued_to', '=', viewerId)
      .where('h.revealed_at', 'is', null)
      .where('h.secret_enc', 'is not', null)
      .where(sql<boolean>`h.expires_at > now()`)
      .orderBy('h.created_at', 'desc')
      .execute();
    return rows.map((r) => ({
      id: r.id,
      staffId: r.staff_id,
      username: r.username,
      displayName: r.display_name,
      kind: r.kind,
      expiresAt: r.expires_at.toISOString(),
    }));
  }

  // ---------------------------------------------------------------------------
  // Requests (maker side)
  // ---------------------------------------------------------------------------

  async requestCreate(trx: Db, maker: StaffActor, body: CreateStaffPayload, meta: RequestMeta): Promise<HandlerResult> {
    await this.lockStaffChanges(trx);
    if (!(await this.roleId(trx, body.roleCode))) return refuse(400, ErrorCode.VALIDATION, 'Unknown role');
    if (await this.usernameTaken(trx, body.username)) {
      return refuse(409, ErrorCode.CONFLICT, 'This username is already used or waiting for approval');
    }
    return this.submit(trx, maker, 'CREATE_STAFF', body, meta);
  }

  async requestRoleChange(trx: Db, maker: StaffActor, staffId: string, roleCode: string, meta: RequestMeta): Promise<HandlerResult> {
    await this.lockStaffChanges(trx);
    const target = await this.target(trx, staffId);
    if (!target) return refuse(404, ErrorCode.NOT_FOUND, 'Staff member not found');
    if (target.id === maker.id) return refuse(403, ErrorCode.FORBIDDEN, 'You cannot change your own account');
    if (!(await this.roleId(trx, roleCode))) return refuse(400, ErrorCode.VALIDATION, 'Unknown role');
    if (target.role_code === roleCode) return refuse(422, ErrorCode.VALIDATION, 'The member already has this role');
    if (await this.hasPending(trx, 'CHANGE_STAFF_ROLE', staffId)) {
      return refuse(409, ErrorCode.CONFLICT, 'A role change for this member is already waiting for approval');
    }
    if (await this.wouldRemoveLastManager(trx, target)) {
      return refuse(409, ErrorCode.LAST_GENERAL_MANAGER, 'This would leave no active general manager');
    }
    const payload: ChangeStaffRolePayload = { staffId, roleCode };
    return this.submit(trx, maker, 'CHANGE_STAFF_ROLE', payload, meta);
  }

  async requestReset2fa(trx: Db, maker: StaffActor, staffId: string, newPassword: boolean, meta: RequestMeta): Promise<HandlerResult> {
    await this.lockStaffChanges(trx);
    const target = await this.target(trx, staffId);
    if (!target) return refuse(404, ErrorCode.NOT_FOUND, 'Staff member not found');
    if (target.id === maker.id) return refuse(403, ErrorCode.FORBIDDEN, 'You cannot change your own account');
    if (await this.hasPending(trx, 'RESET_STAFF_2FA', staffId)) {
      return refuse(409, ErrorCode.CONFLICT, 'A 2FA reset for this member is already waiting for approval');
    }
    const payload: ResetStaff2faPayload = { staffId, newPassword };
    return this.submit(trx, maker, 'RESET_STAFF_2FA', payload, meta);
  }

  // ---------------------------------------------------------------------------
  // Direct changes
  // ---------------------------------------------------------------------------

  /** Takes effect at once: the member's sessions end and sign-in is refused. */
  async disable(trx: Db, actor: StaffActor, staffId: string, meta: RequestMeta): Promise<HandlerResult> {
    await this.lockStaffChanges(trx);
    const target = await this.target(trx, staffId);
    if (!target) return refuse(404, ErrorCode.NOT_FOUND, 'Staff member not found');
    if (target.id === actor.id) return refuse(403, ErrorCode.FORBIDDEN, 'You cannot change your own account');
    if (target.status !== 'ACTIVE') return refuse(409, ErrorCode.ILLEGAL_STATE, 'The member is already disabled');
    if (await this.wouldRemoveLastManager(trx, target)) {
      return refuse(409, ErrorCode.LAST_GENERAL_MANAGER, 'This would leave no active general manager');
    }
    await trx.updateTable('staff_users').set({ status: 'DISABLED' }).where('id', '=', staffId).execute();
    await this.sessions.revokeAllFor('staff', staffId, trx);
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: actor.id,
        action: 'staff.disabled',
        entityType: 'staff_user',
        entityId: staffId,
        before: { status: 'ACTIVE' },
        after: { status: 'DISABLED', username: target.username },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return { status: 200, body: { staffId, status: 'DISABLED' } };
  }

  async enable(trx: Db, actor: StaffActor, staffId: string, meta: RequestMeta): Promise<HandlerResult> {
    await this.lockStaffChanges(trx);
    const target = await this.target(trx, staffId);
    if (!target) return refuse(404, ErrorCode.NOT_FOUND, 'Staff member not found');
    if (target.id === actor.id) return refuse(403, ErrorCode.FORBIDDEN, 'You cannot change your own account');
    if (target.status !== 'DISABLED') return refuse(409, ErrorCode.ILLEGAL_STATE, 'The member is already active');
    await trx
      .updateTable('staff_users')
      .set({ status: 'ACTIVE', failed_login_count: 0, locked_until: null })
      .where('id', '=', staffId)
      .execute();
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: actor.id,
        action: 'staff.enabled',
        entityType: 'staff_user',
        entityId: staffId,
        before: { status: 'DISABLED' },
        after: { status: 'ACTIVE', username: target.username },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return { status: 200, body: { staffId, status: 'ACTIVE' } };
  }

  /** Sign-in security (non-money settings, applied at once and audited by the settings service). */
  async changeSecurity(trx: Db, actor: StaffActor, body: StaffSecurityChange, meta: RequestMeta): Promise<HandlerResult> {
    const current = await this.security(trx);
    const changes: Array<[string, JsonValue]> = [];
    if (body.idleLogoutMinutes !== undefined && body.idleLogoutMinutes !== current.idleLogoutMinutes) {
      changes.push(['security.staff_idle_logout_minutes', body.idleLogoutMinutes]);
    }
    if (body.lockoutAttempts !== undefined && body.lockoutAttempts !== current.lockoutAttempts) {
      changes.push(['security.staff_lockout_failed_attempts', body.lockoutAttempts]);
    }
    if (body.ipAllowlistEnforced !== undefined && body.ipAllowlistEnforced !== current.ipAllowlistEnforced) {
      // turning the allow-list on from outside it would lock this member (and maybe everyone) out
      if (body.ipAllowlistEnforced && !(await this.ipOnAllowlist(trx, meta.ip))) {
        return refuse(409, ErrorCode.IP_NOT_ALLOWED, 'Your own address is not on the allow-list');
      }
      changes.push(['security.staff_ip_allowlist_enforced', body.ipAllowlistEnforced]);
    }
    if (changes.length === 0) return refuse(422, ErrorCode.VALIDATION, 'No setting changed');
    for (const [key, value] of changes) {
      await this.settings.setNonMoney({ key, value, actorStaffId: actor.id }, trx);
    }
    return { status: 200, body: { security: await this.security(trx) } };
  }

  /**
   * Reads sign-in details once. The details travel only in `extra` (never stored with the
   * idempotency key); a replay of the same request answers `{ revealed: true }` without them.
   */
  async reveal(trx: Db, viewer: StaffActor, handoffId: string, meta: RequestMeta): Promise<HandlerResult<RevealedHandoff>> {
    const row = await trx
      .selectFrom('staff_credential_handoffs as h')
      .innerJoin('staff_users as u', 'u.id', 'h.staff_id')
      .select([
        'h.id',
        'h.staff_id',
        'h.kind',
        'h.secret_enc',
        'h.revealed_at',
        'u.username',
        'u.display_name',
        sql<boolean>`h.expires_at <= now()`.as('expired'),
      ])
      .where('h.id', '=', handoffId)
      .where('h.issued_to', '=', viewer.id)
      .forUpdate('h')
      .executeTakeFirst();
    // someone else's handoff looks the same as a missing one
    if (!row) return refuse<RevealedHandoff>(404, ErrorCode.NOT_FOUND, 'Not found');
    if (row.revealed_at || !row.secret_enc) {
      return refuse<RevealedHandoff>(409, ErrorCode.CONFLICT, 'These sign-in details were already shown');
    }
    if (row.expired) return refuse<RevealedHandoff>(410, ErrorCode.DEADLINE_PASSED, 'These sign-in details expired');
    const secret = JSON.parse(decryptField(this.secrets.fieldKey, row.secret_enc)) as HandoffSecret;
    await trx
      .updateTable('staff_credential_handoffs')
      .set({ revealed_at: sql<Date>`now()`, secret_enc: null })
      .where('id', '=', row.id)
      .execute();
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: viewer.id,
        action: 'staff.handoff_read',
        entityType: 'staff_user',
        entityId: row.staff_id,
        after: { kind: row.kind, username: row.username },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return {
      status: 200,
      body: { revealed: true },
      extra: {
        username: row.username,
        displayName: row.display_name,
        password: secret.password,
        totpSecret: secret.totpSecret,
        otpauthUri: buildTotp(secret.totpSecret, row.username).toString(),
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Approved commands (checker side, inside the approving transaction)
  // ---------------------------------------------------------------------------

  async applyCreate(trx: Db, ctx: ApprovalExecutionContext, payload: CreateStaffPayload): Promise<string> {
    await this.lockStaffChanges(trx);
    const roleId = await this.roleId(trx, payload.roleCode);
    if (!roleId) throw new ApiException(422, ErrorCode.VALIDATION, 'The role no longer exists');
    const existing = await trx.selectFrom('staff_users').select('id').where('username', '=', payload.username).executeTakeFirst();
    if (existing) throw new ApiException(409, ErrorCode.CONFLICT, 'This username is already used');
    const password = temporaryPassword();
    const totpSecret = new OTPAuth.Secret({ size: 20 }).base32;
    const row = await trx
      .insertInto('staff_users')
      .values({
        username: payload.username,
        password_hash: await this.hasher.hash(password),
        display_name: payload.displayName,
        role_id: roleId,
        totp_secret_enc: encryptField(this.secrets.fieldKey, totpSecret),
        totp_enabled: true,
        must_change_password: true,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await this.issueHandoff(trx, ctx, row.id, 'NEW_STAFF', { password, totpSecret });
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: ctx.checkerId,
        action: 'staff.created',
        entityType: 'staff_user',
        entityId: row.id,
        after: { username: payload.username, role: payload.roleCode, approvalId: ctx.requestId, makerId: ctx.makerId },
      },
      trx,
    );
    return `staff ${payload.username} created`;
  }

  async applyRoleChange(trx: Db, ctx: ApprovalExecutionContext, payload: ChangeStaffRolePayload): Promise<string> {
    await this.lockStaffChanges(trx);
    const target = await this.target(trx, payload.staffId);
    if (!target) throw new ApiException(404, ErrorCode.NOT_FOUND, 'Staff member not found');
    const roleId = await this.roleId(trx, payload.roleCode);
    if (!roleId) throw new ApiException(422, ErrorCode.VALIDATION, 'The role no longer exists');
    if (target.role_code === payload.roleCode) return `staff ${target.username} already has role ${payload.roleCode}`;
    if (await this.wouldRemoveLastManager(trx, target)) {
      throw new ApiException(409, ErrorCode.LAST_GENERAL_MANAGER, 'This would leave no active general manager');
    }
    await trx.updateTable('staff_users').set({ role_id: roleId }).where('id', '=', target.id).execute();
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: ctx.checkerId,
        action: 'staff.role_changed',
        entityType: 'staff_user',
        entityId: target.id,
        before: { role: target.role_code },
        after: { role: payload.roleCode, username: target.username, approvalId: ctx.requestId, makerId: ctx.makerId },
      },
      trx,
    );
    return `staff ${target.username} role ${target.role_code} -> ${payload.roleCode}`;
  }

  async applyReset2fa(trx: Db, ctx: ApprovalExecutionContext, payload: ResetStaff2faPayload): Promise<string> {
    await this.lockStaffChanges(trx);
    const target = await this.target(trx, payload.staffId);
    if (!target) throw new ApiException(404, ErrorCode.NOT_FOUND, 'Staff member not found');
    const totpSecret = new OTPAuth.Secret({ size: 20 }).base32;
    const password = payload.newPassword ? temporaryPassword() : null;
    await trx
      .updateTable('staff_users')
      .set({
        totp_secret_enc: encryptField(this.secrets.fieldKey, totpSecret),
        totp_enabled: true,
        failed_login_count: 0,
        locked_until: null,
        ...(password ? { password_hash: await this.hasher.hash(password), must_change_password: true } : {}),
      })
      .where('id', '=', target.id)
      .execute();
    // the old authenticator must stop working everywhere at once
    await this.sessions.revokeAllFor('staff', target.id, trx);
    await this.issueHandoff(trx, ctx, target.id, 'RESET_2FA', { password, totpSecret });
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: ctx.checkerId,
        action: 'staff.2fa_reset',
        entityType: 'staff_user',
        entityId: target.id,
        after: { username: target.username, newPassword: payload.newPassword, approvalId: ctx.requestId, makerId: ctx.makerId },
      },
      trx,
    );
    return `staff ${target.username} 2FA reset`;
  }

  // ---------------------------------------------------------------------------

  private async submit(trx: Db, maker: StaffActor, type: string, payload: JsonValue, meta: RequestMeta): Promise<HandlerResult> {
    const r = await this.approvals.request(trx, maker, { type, payload }, meta);
    if (!r.ok) return refuse(r.status, r.code, r.message);
    return { status: 202, body: { approval: { id: r.value.id, type, state: r.value.state } } };
  }

  private async issueHandoff(
    trx: Db,
    ctx: ApprovalExecutionContext,
    staffId: string,
    kind: 'NEW_STAFF' | 'RESET_2FA',
    secret: HandoffSecret,
  ): Promise<void> {
    const hours = await this.settings.getInt('security.staff_credential_handoff_hours', trx);
    // an older unread handoff for the same member can no longer be read
    await trx
      .updateTable('staff_credential_handoffs')
      .set({ secret_enc: null })
      .where('staff_id', '=', staffId)
      .where('revealed_at', 'is', null)
      .execute();
    await trx
      .insertInto('staff_credential_handoffs')
      .values({
        staff_id: staffId,
        issued_to: ctx.checkerId,
        approval_request_id: ctx.requestId,
        kind,
        secret_enc: encryptField(this.secrets.fieldKey, JSON.stringify(secret)),
        expires_at: sql<Date>`now() + ${hours} * interval '1 hour'`,
      })
      .execute();
  }

  /** One staff change at a time, so two requests never both pass the same checks. */
  private async lockStaffChanges(trx: Db): Promise<void> {
    await sql`SELECT pg_advisory_xact_lock(hashtext('admin.staff'))`.execute(trx);
  }

  private async target(trx: Db, staffId: string) {
    return trx
      .selectFrom('staff_users as u')
      .innerJoin('roles as r', 'r.id', 'u.role_id')
      .select(['u.id', 'u.username', 'u.status', 'r.code as role_code'])
      .where('u.id', '=', staffId)
      .executeTakeFirst();
  }

  private async roleId(trx: Db, code: string): Promise<number | undefined> {
    return (await trx.selectFrom('roles').select('id').where('code', '=', code).executeTakeFirst())?.id;
  }

  private async usernameTaken(trx: Db, username: string): Promise<boolean> {
    const user = await trx.selectFrom('staff_users').select('id').where('username', '=', username).executeTakeFirst();
    if (user) return true;
    const pending = await trx
      .selectFrom('approval_requests')
      .select('id')
      .where('type', '=', 'CREATE_STAFF')
      .where('state', '=', 'PENDING')
      .where(sql<string>`payload_json->>'username'`, '=', username)
      .executeTakeFirst();
    return pending !== undefined;
  }

  private async hasPending(trx: Db, type: string, staffId: string): Promise<boolean> {
    const row = await trx
      .selectFrom('approval_requests')
      .select('id')
      .where('type', '=', type)
      .where('state', '=', 'PENDING')
      .where(sql<string>`payload_json->>'staffId'`, '=', staffId)
      .executeTakeFirst();
    return row !== undefined;
  }

  /** True when the member is the only active general manager (disabling or moving them). */
  private async wouldRemoveLastManager(trx: Db, target: { id: string; status: string; role_code: string }): Promise<boolean> {
    if (target.role_code !== GENERAL_MANAGER_ROLE || target.status !== 'ACTIVE') return false;
    const others = await trx
      .selectFrom('staff_users as u')
      .innerJoin('roles as r', 'r.id', 'u.role_id')
      .select(sql<string>`count(*)`.as('n'))
      .where('r.code', '=', GENERAL_MANAGER_ROLE)
      .where('u.status', '=', 'ACTIVE')
      .where('u.id', '!=', target.id)
      .executeTakeFirstOrThrow();
    return Number(others.n) === 0;
  }

  private async ipOnAllowlist(trx: Db, ip: string | null): Promise<boolean> {
    if (!ip) return false;
    const row = await trx
      .selectFrom('staff_ip_allowlist')
      .select('id')
      .where('enabled', '=', true)
      .where(sql<boolean>`${ip}::inet <<= cidr`)
      .limit(1)
      .executeTakeFirst();
    return row !== undefined;
  }
}

function asObject(v: JsonValue): Record<string, JsonValue> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? v : {};
}
