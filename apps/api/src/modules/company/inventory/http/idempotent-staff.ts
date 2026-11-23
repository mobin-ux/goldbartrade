import type { FastifyReply } from 'fastify';
import type { Db } from '../../../../db/kysely.js';
import type { JsonValue } from '../../../../db/types.js';
import { idempotent } from '../../../customer-access/common/http-helpers.js';
import type { HandlerResult, IdempotencyService } from '../../../platform/idempotency/idempotency.service.js';
import type { AuthedRequest, StaffPrincipal } from '../../../platform/identity-access/domain/principal.js';
import type { TreasuryStaff } from '../application/staff-actor.js';

/** Request fingerprint for the idempotency record: the parsed body without absent optionals. */
export function requestOf(body: Readonly<Record<string, string | undefined>>): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = {};
  for (const [k, v] of Object.entries(body)) if (v !== undefined) out[k] = v;
  return out;
}

export const actorOf = (s: StaffPrincipal): TreasuryStaff => ({ id: s.id, roleCode: s.roleCode, permissions: s.permissions });

/** Every treasury mutation runs under the `Idempotency-Key` contract (brief §6.2). */
export function runIdempotent(
  idempotency: IdempotencyService,
  req: AuthedRequest,
  reply: FastifyReply,
  staff: StaffPrincipal,
  endpoint: string,
  request: Record<string, JsonValue>,
  handler: (trx: Db) => Promise<HandlerResult>,
): Promise<JsonValue> {
  return idempotent({ idempotency, req, reply, actor: { type: 'staff', id: staff.id }, endpoint, request }, handler);
}
