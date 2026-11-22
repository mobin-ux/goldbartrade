import { ErrorCode } from '@sharghi/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ApiException, parseBody, requireIdempotencyKey, sendIdempotent } from '../../../common/http.js';
import type { Db } from '../../../db/kysely.js';
import type { JsonValue } from '../../../db/types.js';
import type {
  HandlerResult,
  IdempotencyActor,
  IdempotencyService,
} from '../../platform/idempotency/idempotency.service.js';

const uuid = z.string().uuid();

export function parseId(raw: string): string {
  return parseBody(uuid, raw);
}

export function notFound(what: string): ApiException {
  return new ApiException(404, ErrorCode.NOT_FOUND, `${what} not found`);
}

export interface IdempotentCall {
  idempotency: IdempotencyService;
  req: FastifyRequest;
  reply: FastifyReply;
  actor: IdempotencyActor;
  endpoint: string;
  request: unknown;
}

/** Runs a mutating use case under the `Idempotency-Key` contract (brief §6.2). */
export async function idempotent(call: IdempotentCall, handler: (trx: Db) => Promise<HandlerResult>): Promise<JsonValue> {
  const key = requireIdempotencyKey(call.req);
  const result = await call.idempotency.execute(
    { actor: call.actor, key, endpoint: call.endpoint, request: call.request },
    handler,
  );
  return sendIdempotent(call.reply, result);
}

/**
 * Same contract for use cases that must call an adapter BEFORE the transaction: a completed
 * replay is answered from storage without repeating the adapter call.
 */
export async function idempotentWithPrepare<P>(
  call: IdempotentCall,
  prepare: () => Promise<P>,
  handler: (trx: Db, prepared: P) => Promise<HandlerResult>,
): Promise<JsonValue> {
  const key = requireIdempotencyKey(call.req);
  const params = { actor: call.actor, key, endpoint: call.endpoint, request: call.request };
  const stored = await call.idempotency.lookup(params);
  if (stored) {
    return sendIdempotent(call.reply, stored);
  }
  const prepared = await prepare();
  const result = await call.idempotency.execute(params, (trx) => handler(trx, prepared));
  return sendIdempotent(call.reply, result);
}
