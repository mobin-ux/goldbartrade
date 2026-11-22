import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import type { ActorType, JsonValue } from '../../../db/types.js';

export interface AuditEventInput {
  actorType: ActorType;
  actorId?: string | null | undefined;
  action: string;
  entityType?: string | null | undefined;
  entityId?: string | null | undefined;
  /** JSON-safe snapshot. NEVER include secrets, OTP codes, password material or raw PII. */
  before?: JsonValue | undefined;
  after?: JsonValue | undefined;
  ip?: string | null | undefined;
  userAgent?: string | null | undefined;
}

export interface AppendedAuditEvent {
  id: string;
  seq: bigint;
  rowHash: string;
}

export interface AuditRow {
  id: string;
  seq: bigint;
  actorType: ActorType;
  actorId: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  before: JsonValue | null;
  after: JsonValue | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: Date;
  rowHash: string;
}

export type ChainVerification = { ok: true } | { ok: false; brokenSeq: bigint };

/**
 * Append-only audit log. The hash chain (prev_hash / row_hash / seq) is computed by a database
 * trigger under an advisory lock, so application code cannot forge or reorder links. Pass the
 * caller's transaction so the audit row commits atomically with the change it describes.
 */
@Injectable()
export class AuditService {
  constructor(@Inject(KYSELY) private readonly db: Db) {}

  async append(event: AuditEventInput, trx?: Db): Promise<AppendedAuditEvent> {
    const row = await (trx ?? this.db)
      .insertInto('audit_events')
      .values({
        actor_type: event.actorType,
        actor_id: event.actorId ?? null,
        action: event.action,
        entity_type: event.entityType ?? null,
        entity_id: event.entityId ?? null,
        before_json: event.before === undefined ? null : JSON.stringify(event.before),
        after_json: event.after === undefined ? null : JSON.stringify(event.after),
        ip: event.ip ?? null,
        user_agent: event.userAgent ?? null,
      })
      .returning(['id', 'seq', 'row_hash'])
      .executeTakeFirstOrThrow();
    return { id: row.id, seq: row.seq, rowHash: row.row_hash };
  }

  /** Recomputes the whole chain in the database; returns the first broken seq, if any. */
  async verifyChain(trx?: Db): Promise<ChainVerification> {
    const { rows } = await sql<{ broken: bigint | null }>`SELECT audit_verify_chain() AS broken`.execute(
      trx ?? this.db,
    );
    const broken = rows[0]?.broken ?? null;
    return broken === null ? { ok: true } : { ok: false, brokenSeq: broken };
  }

  async list(options: { limit?: number; beforeSeq?: bigint; actorId?: string; action?: string } = {}): Promise<AuditRow[]> {
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
    let query = this.db
      .selectFrom('audit_events')
      .selectAll()
      .orderBy('seq', 'desc')
      .limit(limit);
    if (options.beforeSeq !== undefined) {
      query = query.where('seq', '<', options.beforeSeq);
    }
    if (options.actorId !== undefined) {
      query = query.where('actor_id', '=', options.actorId);
    }
    if (options.action !== undefined) {
      query = query.where('action', '=', options.action);
    }
    const rows = await query.execute();
    return rows.map((r) => ({
      id: r.id,
      seq: r.seq,
      actorType: r.actor_type,
      actorId: r.actor_id,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      before: r.before_json,
      after: r.after_json,
      ip: r.ip,
      userAgent: r.user_agent,
      createdAt: r.created_at,
      rowHash: r.row_hash,
    }));
  }
}
