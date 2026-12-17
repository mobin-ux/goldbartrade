import { createHash, createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type PasscodeOffRequest, type PasscodeSetRequest, type SecurityView } from '@sharghi/contracts';
import { sql } from 'kysely';
import { errorBody, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import { SMS_PORT, type SmsPort } from '../../adapters/ports.js';
import { AuditService } from '../../audit/audit.service.js';
import type { HandlerResult } from '../../idempotency/idempotency.service.js';
import { SettingsService } from '../../settings/settings.service.js';
import { browserOf, systemOf } from '../domain/device.js';
import { generateOtpCode, hashOtp, otpMatches } from '../domain/otp.js';
import { PasswordHasher } from '../infra/password-hasher.js';
import { IDENTITY_SECRETS, type IdentitySecrets } from '../infra/secrets.js';
import { SessionService } from './session.service.js';

interface SecurityCustomer {
  id: string;
  mobileE164: string;
  sessionId: string;
}

const refuse = (status: number, code: ErrorCode, message: string): HandlerResult => ({ status, body: errorBody(code, message) });

/**
 * The four-digit app passcode (brief §14, P6-4) and the customer's sign-ins (Security.dc.html).
 *
 * The passcode is a re-entry lock checked here, never only on the phone. It is peppered with the
 * server's OTP key before Argon2id, so the database alone does not reveal it, and it only ever
 * reaches the idempotency store as an HMAC (`passcodeTag`). Setting, changing or turning it off
 * needs an SMS step-up code (P6-21). Wrong passcodes are counted per session; reaching
 * `security.passcode_max_attempts` signs that session out. Expected failures are returned, not
 * thrown, so the counters and audit rows commit.
 */
@Injectable()
export class CustomerSecurityService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(PasswordHasher) private readonly hasher: PasswordHasher,
    @Inject(SMS_PORT) private readonly sms: SmsPort,
    @Inject(IDENTITY_SECRETS) private readonly secrets: IdentitySecrets,
  ) {}

  /** Stands in for the passcode in the idempotency request hash (a plain SHA-256 of 4 digits is reversible). */
  passcodeTag(customerId: string, passcode: string): string {
    return createHmac('sha256', this.secrets.otpKey).update(`passcode-request:${customerId}:${passcode}`).digest('hex');
  }

  /** Argon2id over the peppered passcode; slow, so callers run it before the transaction. */
  hashPasscode(customerId: string, passcode: string): Promise<string> {
    return this.hasher.hash(this.pepper(customerId, passcode));
  }

  async view(customer: SecurityCustomer): Promise<SecurityView> {
    const [passcode, relockMinutes, maxAttempts, rows] = await Promise.all([
      this.db.selectFrom('customer_passcodes').select('changed_at').where('customer_id', '=', customer.id).executeTakeFirst(),
      this.settings.getInt('security.passcode_relock_minutes'),
      this.settings.getInt('security.passcode_max_attempts'),
      this.db
        .selectFrom('sessions')
        .select(['id', 'user_agent', 'created_at', 'last_seen_at'])
        .where('actor_type', '=', 'customer')
        .where('actor_id', '=', customer.id)
        .where('revoked_at', 'is', null)
        .where('expires_at', '>', sql<Date>`now()`)
        .orderBy('last_seen_at', 'desc')
        .limit(20)
        .execute(),
    ]);
    const devices = rows
      .map((r) => ({
        id: r.id,
        browser: browserOf(r.user_agent),
        system: systemOf(r.user_agent),
        signedInAt: r.created_at.toISOString(),
        lastSeenAt: r.last_seen_at.toISOString(),
        current: r.id === customer.sessionId,
      }))
      .sort((a, b) => Number(b.current) - Number(a.current));
    return {
      passcode: { enabled: passcode !== undefined, changedAt: passcode ? passcode.changed_at.toISOString() : null },
      relockMinutes,
      maxAttempts,
      devices,
    };
  }

  /** Step 1 of set / change / turn off: a one-time SMS code for this purpose only. */
  async requestStepUp(trx: Db, customer: SecurityCustomer, meta: RequestMeta): Promise<HandlerResult> {
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`stepup:${customer.id}`}, 0))`.execute(trx);
    const [ttl, cooldown] = await Promise.all([
      this.settings.getInt('security.otp_ttl_seconds', trx),
      this.settings.getInt('security.otp_resend_cooldown_seconds', trx),
    ]);
    const recent = await trx
      .selectFrom('customer_step_up_challenges')
      .select('id')
      .where('customer_id', '=', customer.id)
      .where('purpose', '=', 'PASSCODE')
      .where('created_at', '>', sql<Date>`now() - ${cooldown} * interval '1 second'`)
      .executeTakeFirst();
    if (recent) {
      return refuse(429, ErrorCode.RATE_LIMITED, 'Please wait before requesting another code');
    }
    await trx
      .updateTable('customer_step_up_challenges')
      .set({ consumed_at: sql<Date>`now()` })
      .where('customer_id', '=', customer.id)
      .where('purpose', '=', 'PASSCODE')
      .where('consumed_at', 'is', null)
      .execute();
    const code = generateOtpCode();
    const challenge = await trx
      .insertInto('customer_step_up_challenges')
      .values({
        customer_id: customer.id,
        purpose: 'PASSCODE',
        context_hash: this.stepUpContext(customer.id),
        code_hash: hashOtp(this.secrets.otpKey, `passcode:${customer.id}`, code),
        expires_at: sql<Date>`now() + ${ttl} * interval '1 second'`,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await this.audit.append(
      { actorType: 'customer', actorId: customer.id, action: 'customer.passcode_step_up_requested', entityType: 'step_up_challenge', entityId: challenge.id, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return {
      status: 200,
      body: { challengeId: challenge.id, expiresInSeconds: ttl, resendAfterSeconds: cooldown },
      after: async () => {
        await this.sms.sendOtp(customer.mobileE164, code);
      },
    };
  }

  /** Set or change the passcode. `hash` comes from `hashPasscode`, computed before the transaction. */
  async setPasscode(
    trx: Db,
    customer: SecurityCustomer,
    body: Pick<PasscodeSetRequest, 'challengeId' | 'code'>,
    hash: string,
    meta: RequestMeta,
  ): Promise<HandlerResult> {
    const denied = await this.consumeStepUp(trx, customer, body, meta);
    if (denied) return denied;
    const before = await trx
      .selectFrom('customer_passcodes')
      .select('customer_id')
      .where('customer_id', '=', customer.id)
      .forUpdate()
      .executeTakeFirst();
    const row = await trx
      .insertInto('customer_passcodes')
      .values({ customer_id: customer.id, passcode_hash: hash })
      .onConflict((oc) => oc.column('customer_id').doUpdateSet({ passcode_hash: hash, changed_at: sql<Date>`now()` }))
      .returning('changed_at')
      .executeTakeFirstOrThrow();
    // The device that just proved itself by SMS starts unlocked.
    await trx.updateTable('sessions').set({ locked_at: null, unlock_failures: 0 }).where('id', '=', customer.sessionId).execute();
    await this.audit.append(
      {
        actorType: 'customer',
        actorId: customer.id,
        action: before ? 'customer.passcode_changed' : 'customer.passcode_enabled',
        entityType: 'customer',
        entityId: customer.id,
        before: { enabled: before !== undefined },
        after: { enabled: true },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return { status: 200, body: { passcode: { enabled: true, changedAt: row.changed_at.toISOString() } } };
  }

  async turnOff(trx: Db, customer: SecurityCustomer, body: PasscodeOffRequest, meta: RequestMeta): Promise<HandlerResult> {
    const denied = await this.consumeStepUp(trx, customer, body, meta);
    if (denied) return denied;
    const removed = await trx.deleteFrom('customer_passcodes').where('customer_id', '=', customer.id).executeTakeFirst();
    if (Number(removed.numDeletedRows) > 0) {
      await this.audit.append(
        {
          actorType: 'customer',
          actorId: customer.id,
          action: 'customer.passcode_disabled',
          entityType: 'customer',
          entityId: customer.id,
          before: { enabled: true },
          after: { enabled: false },
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
        trx,
      );
    }
    return { status: 200, body: { passcode: { enabled: false, changedAt: null } } };
  }

  /** Open while locked. Wrong passcodes count per session; the last allowed one signs the session out. */
  async unlock(trx: Db, customer: SecurityCustomer, passcode: string, meta: RequestMeta): Promise<HandlerResult> {
    const session = await trx
      .selectFrom('sessions')
      .select(['id', 'unlock_failures'])
      .where('id', '=', customer.sessionId)
      .where('revoked_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (!session) {
      return refuse(401, ErrorCode.UNAUTHORIZED, 'Session expired');
    }
    const stored = await trx.selectFrom('customer_passcodes').select('passcode_hash').where('customer_id', '=', customer.id).executeTakeFirst();
    if (!stored) {
      // Turned off from another device meanwhile: nothing to check.
      await trx.updateTable('sessions').set({ locked_at: null, unlock_failures: 0 }).where('id', '=', session.id).execute();
      return { status: 200, body: { unlocked: true } };
    }
    if (await this.hasher.verify(stored.passcode_hash, this.pepper(customer.id, passcode))) {
      await trx.updateTable('sessions').set({ locked_at: null, unlock_failures: 0 }).where('id', '=', session.id).execute();
      await this.audit.append(
        { actorType: 'customer', actorId: customer.id, action: 'customer.passcode_unlocked', entityType: 'session', entityId: session.id, ip: meta.ip, userAgent: meta.userAgent },
        trx,
      );
      return { status: 200, body: { unlocked: true } };
    }
    const maxAttempts = await this.settings.getInt('security.passcode_max_attempts', trx);
    const failures = session.unlock_failures + 1;
    if (failures >= maxAttempts) {
      await trx.updateTable('sessions').set({ unlock_failures: failures }).where('id', '=', session.id).execute();
      await this.sessions.revoke(session.id, trx);
      await this.audit.append(
        { actorType: 'customer', actorId: customer.id, action: 'customer.passcode_lockout', entityType: 'session', entityId: session.id, after: { failures }, ip: meta.ip, userAgent: meta.userAgent },
        trx,
      );
      return refuse(401, ErrorCode.UNAUTHORIZED, 'Too many wrong passcodes; sign in again');
    }
    await trx.updateTable('sessions').set({ unlock_failures: failures }).where('id', '=', session.id).execute();
    await this.audit.append(
      { actorType: 'customer', actorId: customer.id, action: 'customer.passcode_failed', entityType: 'session', entityId: session.id, after: { failures }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return {
      status: 422,
      body: { ...errorBody(ErrorCode.PASSCODE_WRONG, 'Wrong passcode'), details: { attemptsLeft: maxAttempts - failures } },
    };
  }

  /** Sign out one other device (this device signs out with `/v1/auth/logout`). */
  async revokeDevice(trx: Db, customer: SecurityCustomer, sessionId: string, meta: RequestMeta): Promise<HandlerResult> {
    if (sessionId === customer.sessionId) {
      return refuse(422, ErrorCode.VALIDATION, 'Use sign-out for this device');
    }
    const res = await trx
      .updateTable('sessions')
      .set({ revoked_at: sql<Date>`now()` })
      .where('id', '=', sessionId)
      .where('actor_type', '=', 'customer')
      .where('actor_id', '=', customer.id)
      .where('revoked_at', 'is', null)
      .executeTakeFirst();
    if (Number(res.numUpdatedRows) === 0) {
      return refuse(404, ErrorCode.NOT_FOUND, 'Device not found');
    }
    await this.audit.append(
      { actorType: 'customer', actorId: customer.id, action: 'customer.device_signed_out', entityType: 'session', entityId: sessionId, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return { status: 200, body: { revoked: 1 } };
  }

  /** "خروج از دستگاه‌های دیگر": every live session but this one. */
  async revokeOthers(trx: Db, customer: SecurityCustomer, meta: RequestMeta): Promise<HandlerResult> {
    const res = await trx
      .updateTable('sessions')
      .set({ revoked_at: sql<Date>`now()` })
      .where('actor_type', '=', 'customer')
      .where('actor_id', '=', customer.id)
      .where('id', '<>', customer.sessionId)
      .where('revoked_at', 'is', null)
      .executeTakeFirst();
    const revoked = Number(res.numUpdatedRows);
    await this.audit.append(
      { actorType: 'customer', actorId: customer.id, action: 'customer.other_devices_signed_out', entityType: 'customer', entityId: customer.id, after: { revoked }, ip: meta.ip, userAgent: meta.userAgent },
      trx,
    );
    return { status: 200, body: { revoked } };
  }

  /**
   * Is this session waiting for the passcode? Locks it first when the passcode is on and the
   * session has been idle for `security.passcode_relock_minutes`.
   */
  async needsUnlock(customerId: string, session: { sessionId: string; lockedAt: Date | null; idleSeconds: number }): Promise<boolean> {
    const passcode = await this.db.selectFrom('customer_passcodes').select('customer_id').where('customer_id', '=', customerId).executeTakeFirst();
    if (!passcode) return false;
    if (session.lockedAt !== null) return true;
    const relockMinutes = await this.settings.getInt('security.passcode_relock_minutes');
    if (session.idleSeconds < relockMinutes * 60) return false;
    await this.sessions.lock(session.sessionId);
    return true;
  }

  private pepper(customerId: string, passcode: string): string {
    return createHmac('sha256', this.secrets.otpKey).update(`passcode:${customerId}:${passcode}`).digest('hex');
  }

  private stepUpContext(customerId: string): string {
    return createHash('sha256').update(`passcode:${customerId}`).digest('hex');
  }

  /** Checks and uses up the SMS step-up code. Returns a refusal (which commits) or null. */
  private async consumeStepUp(
    trx: Db,
    customer: SecurityCustomer,
    body: { challengeId: string; code: string },
    meta: RequestMeta,
  ): Promise<HandlerResult | null> {
    const maxAttempts = await this.settings.getInt('security.otp_max_attempts', trx);
    const challenge = await trx
      .selectFrom('customer_step_up_challenges')
      .select(['id', 'code_hash', 'context_hash', 'attempts', sql<boolean>`expires_at <= now()`.as('expired')])
      .where('id', '=', body.challengeId)
      .where('customer_id', '=', customer.id)
      .where('purpose', '=', 'PASSCODE')
      .where('consumed_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    const deny = async (status: number, code: ErrorCode, reason: string): Promise<HandlerResult> => {
      await this.audit.append(
        { actorType: 'customer', actorId: customer.id, action: 'customer.passcode_step_up_failed', entityType: 'step_up_challenge', entityId: body.challengeId, after: { reason }, ip: meta.ip, userAgent: meta.userAgent },
        trx,
      );
      return refuse(status, code, 'Confirmation code refused');
    };
    if (!challenge) return deny(401, ErrorCode.OTP_INVALID, 'no_challenge');
    if (challenge.expired) return deny(401, ErrorCode.OTP_EXPIRED, 'expired');
    if (challenge.attempts >= maxAttempts) return deny(429, ErrorCode.OTP_ATTEMPTS_EXCEEDED, 'attempts_exceeded');
    const contextOk = challenge.context_hash === this.stepUpContext(customer.id);
    if (!contextOk || !otpMatches(this.secrets.otpKey, `passcode:${customer.id}`, body.code, challenge.code_hash)) {
      await trx.updateTable('customer_step_up_challenges').set({ attempts: challenge.attempts + 1 }).where('id', '=', challenge.id).execute();
      return deny(401, ErrorCode.OTP_INVALID, contextOk ? 'mismatch' : 'context_mismatch');
    }
    await trx.updateTable('customer_step_up_challenges').set({ consumed_at: sql<Date>`now()` }).where('id', '=', challenge.id).execute();
    return null;
  }
}
