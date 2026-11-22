import { ErrorCode } from '@sharghi/contracts';
import type { FastifyRequest } from 'fastify';
import { ApiException } from './http.js';

export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'sharghi';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function customerOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  return [env['CUSTOMER_ORIGIN'] ?? 'http://localhost:5173'];
}

export function adminOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  return [env['ADMIN_ORIGIN'] ?? 'http://localhost:5174'];
}

/**
 * CSRF defence in depth on top of SameSite=Strict cookies: every state-changing request needs the
 * custom header, and an Origin header (when present) must be an allowed origin.
 */
export function assertCsrfSafe(req: FastifyRequest, allowedOrigins: readonly string[]): void {
  if (SAFE_METHODS.has(req.method)) {
    return;
  }
  const header = req.headers[CSRF_HEADER];
  if (header !== CSRF_HEADER_VALUE) {
    throw new ApiException(403, ErrorCode.FORBIDDEN, 'Missing or invalid X-Requested-With header');
  }
  const origin = req.headers['origin'];
  if (typeof origin === 'string' && !allowedOrigins.includes(origin)) {
    throw new ApiException(403, ErrorCode.FORBIDDEN, 'Origin not allowed');
  }
}
