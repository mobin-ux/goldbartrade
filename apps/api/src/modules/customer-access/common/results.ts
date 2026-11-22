import { ErrorCode } from '@sharghi/contracts';
import { asRial, rialToTomanFloor } from '@sharghi/money';
import { ApiException, errorBody } from '../../../common/http.js';
import type { JsonValue } from '../../../db/types.js';
import { InsufficientFundsError } from '../../money-core/ledger/domain/ledger.domain.js';
import type { HandlerResult } from '../../platform/idempotency/idempotency.service.js';
import { IllegalTransitionError } from './state-machine.js';

export function okResult(status: number, body: JsonValue, after?: () => Promise<void>): HandlerResult {
  return after ? { status, body, after } : { status, body };
}

/** A refusal that still commits the transaction (audit rows, attempt counters). */
export function refusal(status: number, code: ErrorCode, message: string): HandlerResult {
  return { status, body: errorBody(code, message) };
}

export function iso(d: Date | null): string | null {
  return d === null ? null : d.toISOString();
}

export function tomanString(amountIrr: bigint): string {
  return rialToTomanFloor(asRial(amountIrr)).toString();
}

/** Optimistic concurrency lost (row changed between lock and update) — the client may retry. */
export function concurrentModification(): ApiException {
  return new ApiException(409, ErrorCode.CONFLICT, 'The record changed concurrently; retry');
}

/**
 * Translate domain errors thrown inside a use case into API errors. Throwing (not returning)
 * rolls the transaction back, which is required once a journal row has been written.
 */
export function toApiError(err: unknown): unknown {
  if (err instanceof IllegalTransitionError) {
    return new ApiException(409, ErrorCode.ILLEGAL_STATE, err.message);
  }
  if (err instanceof InsufficientFundsError) {
    return new ApiException(422, ErrorCode.INSUFFICIENT_FUNDS, 'Insufficient available balance');
  }
  return err;
}

export async function mapDomainErrors<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw toApiError(err);
  }
}

export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const e = err as { code?: unknown; constraint?: unknown };
  return e.code === '23505' && (constraint === undefined || e.constraint === constraint);
}
