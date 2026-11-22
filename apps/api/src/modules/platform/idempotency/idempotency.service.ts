import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode } from '@sharghi/contracts';
import { ApiException } from '../../../common/http.js';
import { withTransaction, type Db } from '../../../db/kysely.js';
import { KYSELY } from '../../../db/tokens.js';
import type { JsonValue } from '../../../db/types.js';

export const NIL_UUID = '00000000-0000-0000-0000-000000000000';

export type IdempotencyActor =
  | { type: 'customer' | 'staff' | 'system'; id: string }
  | { type: 'anonymous'; id?: undefined };

export interface IdempotencyParams {
  actor: IdempotencyActor;
  /** UUIDv7 from the `Idempotency-Key` header. */
  key: string;
  /** e.g. `POST /v1/staff/approvals` — a key cannot be reused across endpoints. */
  endpoint: string;
  /** The request payload that defines "same request". */
  request: unknown;
}

export interface HandlerResult<E = undefined> {
  status: number;
  body: JsonValue;
  /** Non-persisted extras (e.g. a session token) handed back only on first execution. */
  extra?: E;
  /** Runs after the transaction commits, only on first execution (e.g. send an SMS). */
  after?: () => Promise<void>;
}

export interface IdempotentOutcome<E = undefined> {
  status: number;
  body: JsonValue;
  replayed: boolean;
  extra?: E | undefined;
}

/** Deterministic JSON: sorted object keys, bigint as decimal string. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v === 'bigint') {
      return v.toString();
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return v;
  });
}

export function hashRequest(endpoint: string, request: unknown): string {
  return createHash('sha256').update(endpoint).update('\n').update(canonicalJson(request) ?? 'null').digest('hex');
}

/**
 * Idempotency for state-changing endpoints (brief §6.2).
 *
 * The key row and the effect commit in ONE transaction. Same key + same request returns the
 * stored response; same key + different request (or endpoint) is a 422. Business failures must
 * be returned as a `HandlerResult` with a non-2xx status (not thrown) so their side effects
 * (failed-attempt counters, audit rows) are committed and stored with the key.
 */
@Injectable()
export class IdempotencyService {
  constructor(@Inject(KYSELY) private readonly db: Db) {}

  /**
   * Read-only check for an already-completed request, so a use case that must call an adapter
   * BEFORE its transaction (never inside it) can return the stored response on replay without
   * repeating the call. Same 422 rule as `execute`. `execute` remains the authority.
   */
  async lookup(params: IdempotencyParams): Promise<IdempotentOutcome | null> {
    const stored = await this.db
      .selectFrom('idempotency_keys')
      .select(['request_hash', 'response_status', 'response_body'])
      .where('actor_type', '=', params.actor.type)
      .where('actor_id', '=', params.actor.id ?? NIL_UUID)
      .where('key', '=', params.key)
      .executeTakeFirst();
    if (!stored) {
      return null;
    }
    if (stored.request_hash !== hashRequest(params.endpoint, params.request)) {
      throw new ApiException(422, ErrorCode.IDEMPOTENCY_KEY_REUSE, 'Idempotency-Key was already used with a different request');
    }
    if (stored.response_status === null) {
      throw new ApiException(409, ErrorCode.CONFLICT, 'A request with this Idempotency-Key is still in progress');
    }
    return { status: stored.response_status, body: stored.response_body ?? null, replayed: true };
  }

  async execute<E = undefined>(
    params: IdempotencyParams,
    handler: (trx: Db) => Promise<HandlerResult<E>>,
  ): Promise<IdempotentOutcome<E>> {
    const actorId = params.actor.id ?? NIL_UUID;
    const requestHash = hashRequest(params.endpoint, params.request);

    const outcome = await withTransaction(this.db, async (trx) => {
      const inserted = await trx
        .insertInto('idempotency_keys')
        .values({
          key: params.key,
          actor_type: params.actor.type,
          actor_id: actorId,
          endpoint: params.endpoint,
          request_hash: requestHash,
          response_status: null,
          response_body: null,
        })
        .onConflict((oc) => oc.columns(['actor_type', 'actor_id', 'key']).doNothing())
        .returning('key')
        .executeTakeFirst();

      if (!inserted) {
        const stored = await trx
          .selectFrom('idempotency_keys')
          .select(['request_hash', 'response_status', 'response_body'])
          .where('actor_type', '=', params.actor.type)
          .where('actor_id', '=', actorId)
          .where('key', '=', params.key)
          .executeTakeFirstOrThrow();
        if (stored.request_hash !== requestHash) {
          throw new ApiException(
            422,
            ErrorCode.IDEMPOTENCY_KEY_REUSE,
            'Idempotency-Key was already used with a different request',
          );
        }
        if (stored.response_status === null) {
          throw new ApiException(409, ErrorCode.CONFLICT, 'A request with this Idempotency-Key is still in progress');
        }
        return {
          replayed: true as const,
          status: stored.response_status,
          body: stored.response_body ?? null,
        };
      }

      const result = await handler(trx);
      await trx
        .updateTable('idempotency_keys')
        .set({ response_status: result.status, response_body: JSON.stringify(result.body) })
        .where('actor_type', '=', params.actor.type)
        .where('actor_id', '=', actorId)
        .where('key', '=', params.key)
        .execute();
      return { replayed: false as const, result };
    });

    if (outcome.replayed) {
      return { status: outcome.status, body: outcome.body, replayed: true };
    }
    const { result } = outcome;
    if (result.after) {
      try {
        await result.after();
      } catch {
        // Post-commit side effects (SMS, push) are best effort; the committed state is authoritative.
      }
    }
    return { status: result.status, body: result.body, replayed: false, extra: result.extra };
  }
}
