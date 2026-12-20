import type { FastifyInstance } from 'fastify';

/**
 * Process-level HTTP settings read from the environment.
 *
 * - `HOST` / `PORT`: where the API listens. Behind a reverse proxy on the same machine, bind to
 *   `127.0.0.1` so the API is never reachable directly.
 * - `TRUST_PROXY`: comma-separated addresses or CIDRs of reverse proxies whose X-Forwarded-For is
 *   believed (e.g. `127.0.0.1`). Unset = trust nobody: `req.ip` is the TCP peer.
 */
export function listenAddress(env: NodeJS.ProcessEnv): { host: string; port: number } {
  const port = Number(env['PORT'] ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('PORT must be an integer between 1 and 65535');
  return { host: env['HOST']?.trim() || '0.0.0.0', port };
}

export function trustedProxies(env: NodeJS.ProcessEnv): string[] | undefined {
  const raw = env['TRUST_PROXY']?.trim();
  if (!raw) return undefined;
  const list = raw.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
  if (list.some((s) => s === '*' || s.toLowerCase() === 'true')) {
    throw new Error('TRUST_PROXY must list proxy addresses; trusting every hop would let clients forge their IP');
  }
  return list.length > 0 ? list : undefined;
}

const MIB = 1024 * 1024;

/**
 * Request bodies stay at Fastify's 1 MiB except where staff upload bank statements: a year of lines
 * does not fit in that, and the request schemas allow more. nginx caps everything at 12 MiB.
 */
const LARGE_BODY_ROUTES: Readonly<Record<string, number>> = {
  '/v1/staff/deposits/bank-file/read': 6 * MIB,
  '/v1/staff/deposits/bank-file/import': 6 * MIB,
  '/v1/staff/bank-statements': 3 * MIB,
};

/** Call before the routes are registered (before `app.init()` / `app.listen()`). */
export function allowLargeUploads(server: FastifyInstance): void {
  server.addHook('onRoute', (route) => {
    const limit = LARGE_BODY_ROUTES[route.url];
    if (limit !== undefined) route.bodyLimit = limit;
  });
}
