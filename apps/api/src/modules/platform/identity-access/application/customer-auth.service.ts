import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode } from '@sharghi/contracts';
import { sql } from 'kysely';
import { errorBody, type RequestMeta } from '../../../../common/http.js';
import type { Db } from '../../../../db/kysely.js';
import { LOGIN_SMS_PORT, type SmsPort } from '../../adapters/ports.js';
import { AuditService } from '../../audit/audit.service.js';
import { OutboxService } from '../../outbox/outbox.service.js';
import type { HandlerResult } from '../../idempotency/idempotency.service.js';
import { SettingsService } from '../../settings/settings.service.js';
import { browserOf, systemOf } from '../domain/device.js';
import { generateOtpCode, hashOtp, otpMatches } from '../domain/otp.js';
import { IDENTITY_SECRETS, type IdentitySecrets } from '../infra/secrets.js';
import { SessionService, type CreatedSession } from './session.service.js';

export interface CustomerSessionExtra {
  customerId: string;
  session: CreatedSession;
}

/** Short, non-reversible tag for audit rows (a mobile number is PII and must not be logged). */
export function mobileTag(mobileE164: string): string {
  return createHash('sha256').update(mobileE164).digest('hex').slice(0, 16);
}

/**
 * Customer sign-in by mobile number + six-digit SMS code (brief §14). Expected failures are
 * returned as results (not thrown) so attempt counters and audit rows commit.
 */
@Injectable()
export class CustomerAuthService {
  constructor(
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(LOGIN_SMS_PORT) private readonly sms: SmsPort,
    @Inject(IDENTITY_SECRETS) private readonly secrets: IdentitySecrets,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  async requestOtp(
    trx: Db,
    input: { mobile: string; deviceId: string | undefined },
    meta: RequestMeta,
  ): Promise<HandlerResult> {
    await this.lockMobile(trx, input.mobile);

    const [ttl, cooldown, perMobile, perIp] = await Promise.all([
      this.settings.getInt('security.otp_ttl_seconds', trx),
      this.settings.getInt('security.otp_resend_cooldown_seconds', trx),
      this.settings.getInt('security.otp_max_requests_per_hour_per_mobile', trx),
      this.settings.getInt('security.otp_max_requests_per_hour_per_ip', trx),
    ]);

    const recent = await trx
      .selectFrom('customer_otp_challenges')
      .select([
        sql<boolean>`bool_or(created_at > now() - ${cooldown} * interval '1 second')`.as('in_cooldown'),
        sql<bigint>`count(*)`.as('hour_count'),
      ])
      .where('mobile_e164', '=', input.mobile)
      .where('created_at', '>', sql<Date>`now() - interval '1 hour'`)
      .executeTakeFirstOrThrow();
    let ipCount = 0n;
    if (meta.ip) {
      const row = await trx
        .selectFrom('customer_otp_challenges')
        .select(sql<bigint>`count(*)`.as('n'))
        .where('ip', '=', meta.ip)
        .where('created_at', '>', sql<Date>`now() - interval '1 hour'`)
        .executeTakeFirstOrThrow();
      ipCount = row.n;
    }
    if (recent.in_cooldown === true || recent.hour_count >= BigInt(perMobile) || ipCount >= BigInt(perIp)) {
      return { status: 429, body: errorBody(ErrorCode.RATE_LIMITED, 'Too many code requests') };
    }

    const code = generateOtpCode();
    await trx
      .updateTable('customer_otp_challenges')
      .set({ consumed_at: sql<Date>`now()` })
      .where('mobile_e164', '=', input.mobile)
      .where('consumed_at', 'is', null)
      .execute();
    await trx
      .insertInto('customer_otp_challenges')
      .values({
        mobile_e164: input.mobile,
        code_hash: hashOtp(this.secrets.otpKey, input.mobile, code),
        expires_at: sql<Date>`now() + ${ttl} * interval '1 second'`,
        ip: meta.ip,
        device_id: input.deviceId ?? null,
      })
      .execute();
    await this.audit.append(
      {
        actorType: 'anonymous',
        action: 'customer.otp.requested',
        entityType: 'customer_mobile',
        entityId: mobileTag(input.mobile),
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );

    return {
      status: 200,
      body: { ok: true, expiresInSeconds: ttl, resendAfterSeconds: cooldown },
      // SMS is sent only after the challenge is committed, and never on an idempotent replay.
      after: async () => {
        await this.sms.sendOtp(input.mobile, code);
      },
    };
  }

  async verifyOtp(
    trx: Db,
    input: { mobile: string; code: string; deviceId: string | undefined },
    meta: RequestMeta,
  ): Promise<HandlerResult<CustomerSessionExtra>> {
    await this.lockMobile(trx, input.mobile);
    const tag = mobileTag(input.mobile);
    const [maxAttempts, sessionHours] = await Promise.all([
      this.settings.getInt('security.otp_max_attempts', trx),
      this.settings.getInt('security.customer_session_ttl_hours', trx),
    ]);

    const challenge = await trx
      .selectFrom('customer_otp_challenges')
      .select(['id', 'code_hash', 'attempts', sql<boolean>`expires_at <= now()`.as('expired')])
      .where('mobile_e164', '=', input.mobile)
      .where('consumed_at', 'is', null)
      .orderBy('created_at', 'desc')
      .limit(1)
      .forUpdate()
      .executeTakeFirst();

    const refuse = async (
      status: number,
      code: ErrorCode,
      reason: string,
    ): Promise<HandlerResult<CustomerSessionExtra>> => {
      await this.audit.append(
        {
          actorType: 'anonymous',
          action: 'customer.login.failed',
          entityType: 'customer_mobile',
          entityId: tag,
          after: { reason },
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
        trx,
      );
      return { status, body: errorBody(code, 'Sign-in refused') };
    };

    if (!challenge) {
      return refuse(401, ErrorCode.OTP_INVALID, 'no_challenge');
    }
    if (challenge.expired) {
      return refuse(401, ErrorCode.OTP_EXPIRED, 'expired');
    }
    if (challenge.attempts >= maxAttempts) {
      return refuse(429, ErrorCode.OTP_ATTEMPTS_EXCEEDED, 'attempts_exceeded');
    }
    if (!otpMatches(this.secrets.otpKey, input.mobile, input.code, challenge.code_hash)) {
      await trx
        .updateTable('customer_otp_challenges')
        .set({ attempts: challenge.attempts + 1 })
        .where('id', '=', challenge.id)
        .execute();
      return refuse(401, ErrorCode.OTP_INVALID, 'mismatch');
    }

    await trx
      .updateTable('customer_otp_challenges')
      .set({ consumed_at: sql<Date>`now()` })
      .where('id', '=', challenge.id)
      .execute();

    const customer = await trx
      .insertInto('customers')
      .values({ mobile_e164: input.mobile })
      .onConflict((oc) => oc.column('mobile_e164').doUpdateSet({ mobile_e164: input.mobile }))
      .returning(['id', 'status'])
      .executeTakeFirstOrThrow();
    if (customer.status === 'BLOCKED') {
      return refuse(403, ErrorCode.FORBIDDEN, 'customer_blocked');
    }

    const newDevice = await this.isNewDevice(trx, customer.id, input.deviceId ?? null, meta.userAgent);
    const session = await this.sessions.create(trx, {
      actorType: 'customer',
      actorId: customer.id,
      ttlSeconds: sessionHours * 3600,
      ip: meta.ip,
      userAgent: meta.userAgent,
      deviceBinding: input.deviceId ?? null,
    });
    await this.audit.append(
      {
        actorType: 'customer',
        actorId: customer.id,
        action: 'customer.login',
        entityType: 'session',
        entityId: session.id,
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    if (newDevice) {
      // Notifications.dc.html "ورود از دستگاه جدید": browser and system words only, never the IP.
      await this.outbox.enqueue(
        {
          type: 'customer.new_device',
          aggregateType: 'session',
          aggregateId: session.id,
          payload: { customerId: customer.id, browser: browserOf(meta.userAgent), system: systemOf(meta.userAgent) },
        },
        trx,
      );
    }
    return {
      status: 200,
      body: { customer: { id: customer.id } },
      extra: { customerId: customer.id, session },
    };
  }

  async logout(trx: Db, customerId: string, sessionId: string, meta: RequestMeta): Promise<HandlerResult> {
    await this.sessions.revoke(sessionId, trx);
    await this.audit.append(
      {
        actorType: 'customer',
        actorId: customerId,
        action: 'customer.logout',
        entityType: 'session',
        entityId: sessionId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return { status: 200, body: { ok: true } };
  }

  async findCustomer(customerId: string, trx: Db): Promise<{ id: string; mobileE164: string } | undefined> {
    const row = await trx
      .selectFrom('customers')
      .select(['id', 'mobile_e164'])
      .where('id', '=', customerId)
      .where('status', '<>', 'BLOCKED')
      .executeTakeFirst();
    return row && { id: row.id, mobileE164: row.mobile_e164 };
  }

  async findCustomerWithStatus(
    customerId: string,
    trx: Db,
  ): Promise<{ id: string; mobileE164: string; status: 'ACTIVE' | 'RESTRICTED' | 'BLOCKED' } | undefined> {
    const row = await trx
      .selectFrom('customers')
      .select(['id', 'mobile_e164', 'status'])
      .where('id', '=', customerId)
      .executeTakeFirst();
    return row && { id: row.id, mobileE164: row.mobile_e164, status: row.status };
  }

  /** Staff restrict / block / reactivate. Blocking also revokes every session of the customer. */
  async setStatus(
    trx: Db,
    input: { customerId: string; status: 'ACTIVE' | 'RESTRICTED' | 'BLOCKED'; staffId: string; reason: string },
    meta: RequestMeta,
  ): Promise<{ before: string; after: string } | undefined> {
    const current = await trx
      .selectFrom('customers')
      .select('status')
      .where('id', '=', input.customerId)
      .forUpdate()
      .executeTakeFirst();
    if (!current) {
      return undefined;
    }
    await trx.updateTable('customers').set({ status: input.status }).where('id', '=', input.customerId).execute();
    if (input.status === 'BLOCKED') {
      await this.sessions.revokeAllFor('customer', input.customerId, trx);
    }
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: input.staffId,
        action: 'customer.status_changed',
        entityType: 'customer',
        entityId: input.customerId,
        before: { status: current.status },
        after: { status: input.status, reason: input.reason },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return { before: current.status, after: input.status };
  }

  /** Staff signs a customer out of every device (AdminCustomer "خروج از همه دستگاه‌ها"). False when the customer does not exist. */
  async revokeAllSessions(trx: Db, input: { customerId: string; staffId: string }, meta: RequestMeta): Promise<boolean> {
    const customer = await trx.selectFrom('customers').select('id').where('id', '=', input.customerId).forUpdate().executeTakeFirst();
    if (!customer) {
      return false;
    }
    await this.sessions.revokeAllFor('customer', input.customerId, trx);
    await this.audit.append(
      {
        actorType: 'staff',
        actorId: input.staffId,
        action: 'customer.sessions_revoked',
        entityType: 'customer',
        entityId: input.customerId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      trx,
    );
    return true;
  }

  /**
   * A sign-in from a device this customer has not used before: there was an earlier sign-in, and
   * none from this device id (or, without one, from this browser string). The first sign-in ever
   * is not "new".
   */
  private async isNewDevice(trx: Db, customerId: string, deviceId: string | null, userAgent: string | null): Promise<boolean> {
    const earlier = await trx
      .selectFrom('sessions')
      // No earlier sign-in gives NULL (not new); otherwise true when one came from this device.
      .select(
        sql<boolean | null>`bool_or(${deviceId !== null ? sql`device_binding = ${deviceId}` : sql`user_agent IS NOT DISTINCT FROM ${userAgent}`})`.as('same'),
      )
      .where('actor_type', '=', 'customer')
      .where('actor_id', '=', customerId)
      .executeTakeFirst();
    return earlier?.same === false;
  }

  /** Serialise OTP operations per mobile number so counters and cooldowns are exact. */
  private async lockMobile(trx: Db, mobile: string): Promise<void> {
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`otp:${mobile}`}, 0))`.execute(trx);
  }
}
