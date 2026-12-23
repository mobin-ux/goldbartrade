import { HttpException } from '@nestjs/common';
import { ErrorCode, idempotencyKeySchema, type ApiError } from '@sharghi/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';

/** HttpException whose body is the contracts `ApiError` shape. */
export class ApiException extends HttpException {
  constructor(status: number, code: ErrorCode, message: string, details?: unknown) {
    const body: ApiError = details === undefined ? { code, message } : { code, message, details };
    super(body, status);
  }
}

/** PostgreSQL text cannot hold U+0000, so no input may carry one (it would fail as a 500). */
function hasNul(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('\u0000');
  if (Array.isArray(value)) return value.some(hasNul);
  if (typeof value === 'object' && value !== null) return Object.entries(value).some(([k, v]) => k.includes('\u0000') || hasNul(v));
  return false;
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  if (hasNul(body)) {
    throw new ApiException(400, ErrorCode.VALIDATION, 'Text may not contain a NUL character');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiException(400, ErrorCode.VALIDATION, 'Request validation failed', parsed.error.issues);
  }
  return parsed.data;
}

export function requireIdempotencyKey(req: FastifyRequest): string {
  const raw = req.headers['idempotency-key'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  const parsed = idempotencyKeySchema.safeParse(value);
  if (!parsed.success) {
    throw new ApiException(400, ErrorCode.IDEMPOTENCY_KEY_REQUIRED, 'Idempotency-Key header (UUIDv7) is required');
  }
  return parsed.data.toLowerCase();
}

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

export function getRequestMeta(req: FastifyRequest): RequestMeta {
  const ua = req.headers['user-agent'];
  return {
    ip: req.ip ?? null,
    userAgent: typeof ua === 'string' ? ua.slice(0, 512) : null,
  };
}

/** Sends the (possibly replayed) result of an idempotent operation. */
export function sendIdempotent<T>(
  reply: FastifyReply,
  result: { status: number; body: T; replayed: boolean },
): T {
  void reply.status(result.status);
  if (result.replayed) {
    void reply.header('Idempotency-Replayed', 'true');
  }
  return result.body;
}

export function errorBody(code: ErrorCode, message: string): { code: ErrorCode; message: string } {
  return { code, message };
}

/** Result of a service call whose expected failures must commit (audit, counters), not throw. */
export type ServiceResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: number; code: ErrorCode; message: string };

export function fail(status: number, code: ErrorCode, message: string): { ok: false; status: number; code: ErrorCode; message: string } {
  return { ok: false, status, code, message };
}
