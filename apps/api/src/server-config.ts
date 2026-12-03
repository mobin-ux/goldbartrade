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
