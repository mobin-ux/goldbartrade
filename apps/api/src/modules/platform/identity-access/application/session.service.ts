import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { Db } from '../../../../db/kysely.js';
import { KYSELY } from '../../../../db/tokens.js';
import { SettingsService } from '../../settings/settings.service.js';

export interface CreatedSession {
  id: string;
  /** Opaque bearer token; only its SHA-256 is stored. Goes into an HttpOnly cookie, never JSON. */
  token: string;
  expiresAt: Date;
}

export interface SessionInfo {
  sessionId: string;
  actorId: string;
  /** Set while a customer session waits for the passcode (032). */
  lockedAt: Date | null;
  /** Whole seconds since the previous request on this session (database clock). */
  idleSeconds: number;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Opaque server-side sessions with device binding, rotation and (staff) idle expiry. */
@Injectable()
export class SessionService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  async create(
    trx: Db,
    input: {
      actorType: 'customer' | 'staff';
      actorId: string;
      ttlSeconds: number;
      ip: string | null;
      userAgent: string | null;
      deviceBinding: string | null;
      rotatedFrom?: string | undefined;
    },
  ): Promise<CreatedSession> {
    const token = randomBytes(32).toString('base64url');
    const row = await trx
      .insertInto('sessions')
      .values({
        actor_type: input.actorType,
        actor_id: input.actorId,
        token_hash: hashToken(token),
        device_binding: input.deviceBinding,
        ip: input.ip,
        user_agent: input.userAgent,
        expires_at: sql<Date>`now() + ${input.ttlSeconds} * interval '1 second'`,
        rotated_from: input.rotatedFrom ?? null,
      })
      .returning(['id', 'expires_at'])
      .executeTakeFirstOrThrow();
    return { id: row.id, token, expiresAt: row.expires_at };
  }

  /**
   * Resolve a cookie token to a live session, or undefined. Deadlines use the database clock.
   * Staff sessions also expire after `security.staff_idle_logout_minutes` of inactivity.
   */
  async authenticate(
    token: string,
    actorType: 'customer' | 'staff',
    deviceBinding: string | null,
  ): Promise<SessionInfo | undefined> {
    const row = await this.db
      .selectFrom('sessions')
      .select([
        'id',
        'actor_id',
        'device_binding',
        'locked_at',
        sql<number>`floor(extract(epoch from now() - last_seen_at))::int`.as('idle_seconds'),
      ])
      .where('token_hash', '=', hashToken(token))
      .where('actor_type', '=', actorType)
      .where('revoked_at', 'is', null)
      .where('expires_at', '>', sql<Date>`now()`)
      .executeTakeFirst();
    if (!row) {
      return undefined;
    }
    if (row.device_binding !== null && row.device_binding !== deviceBinding) {
      return undefined;
    }
    if (actorType === 'staff') {
      const idleMinutes = await this.settings.getInt('security.staff_idle_logout_minutes');
      const idle = await this.db
        .selectFrom('sessions')
        .select(sql<boolean>`last_seen_at < now() - ${idleMinutes} * interval '1 minute'`.as('idle'))
        .where('id', '=', row.id)
        .executeTakeFirstOrThrow();
      if (idle.idle) {
        await this.revoke(row.id);
        return undefined;
      }
    }
    await this.db.updateTable('sessions').set({ last_seen_at: sql<Date>`now()` }).where('id', '=', row.id).execute();
    return { sessionId: row.id, actorId: row.actor_id, lockedAt: row.locked_at, idleSeconds: row.idle_seconds };
  }

  /** Lock a customer session until the passcode is entered (no-op when it is already locked). */
  async lock(sessionId: string): Promise<void> {
    await this.db
      .updateTable('sessions')
      .set({ locked_at: sql<Date>`now()` })
      .where('id', '=', sessionId)
      .where('locked_at', 'is', null)
      .execute();
  }

  async revoke(sessionId: string, trx?: Db): Promise<void> {
    await (trx ?? this.db)
      .updateTable('sessions')
      .set({ revoked_at: sql<Date>`now()` })
      .where('id', '=', sessionId)
      .where('revoked_at', 'is', null)
      .execute();
  }

  async revokeAllFor(actorType: 'customer' | 'staff', actorId: string, trx?: Db): Promise<void> {
    await (trx ?? this.db)
      .updateTable('sessions')
      .set({ revoked_at: sql<Date>`now()` })
      .where('actor_type', '=', actorType)
      .where('actor_id', '=', actorId)
      .where('revoked_at', 'is', null)
      .execute();
  }

  /** Issue a fresh token for the same actor and revoke the old session (rotation). */
  async rotate(
    trx: Db,
    sessionId: string,
    meta: { ip: string | null; userAgent: string | null },
    ttlSeconds: number,
  ): Promise<CreatedSession | undefined> {
    const old = await trx
      .selectFrom('sessions')
      .select(['actor_type', 'actor_id', 'device_binding'])
      .where('id', '=', sessionId)
      .where('revoked_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (!old) {
      return undefined;
    }
    await this.revoke(sessionId, trx);
    return this.create(trx, {
      actorType: old.actor_type,
      actorId: old.actor_id,
      ttlSeconds,
      ip: meta.ip,
      userAgent: meta.userAgent,
      deviceBinding: old.device_binding,
      rotatedFrom: sessionId,
    });
  }
}
