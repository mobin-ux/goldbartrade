import { apiErrorSchema, createSseParser, newIdempotencyKey } from '@sharghi/contracts';
import { fillMessage, formatPpmPercent, t } from '@sharghi/i18n';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { API_URL } from './health.js';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
}

async function request(path: string, options: RequestOptions): Promise<Response> {
  const headers: Record<string, string> = { 'X-Requested-With': 'sharghi' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;
  const res = await fetch(`${API_URL}${path}`, {
    method: options.method ?? 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  if (!res.ok) {
    const json: unknown = await res.json().catch(() => null);
    const parsed = apiErrorSchema.safeParse(json);
    throw new ApiError(res.status, parsed.success ? parsed.data.code : 'INTERNAL', parsed.success ? parsed.data.message : res.statusText, parsed.success ? parsed.data.details : undefined);
  }
  return res;
}

/** Staff API call (own origin, own session cookie, `/v1/staff` namespace). */
export async function staffApi<T = Record<string, unknown>>(path: string, options: RequestOptions = {}): Promise<T> {
  const res = await request(path, options);
  return (await res.json()) as T;
}

export async function staffText(path: string): Promise<string> {
  return (await request(path, {})).text();
}

/** A binary staff resource (a receipt image), for an object URL. */
export async function staffBlob(path: string): Promise<Blob> {
  return (await request(path, {})).blob();
}

export function useStaffQuery<T>(key: readonly unknown[], path: string, options: { refetchIntervalMs?: number; enabled?: boolean } = {}) {
  const navigate = useNavigate();
  const query = useQuery<T>({
    queryKey: key,
    queryFn: () => staffApi<T>(path),
    ...(options.enabled === false ? { enabled: false } : {}),
    retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    ...(options.refetchIntervalMs ? { refetchInterval: options.refetchIntervalMs } : {}),
  });
  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) void navigate({ to: '/login' });
    // signed in with a temporary password: nothing else opens until it is changed
    if (query.error instanceof ApiError && query.error.code === 'PASSWORD_CHANGE_REQUIRED') void navigate({ to: '/password' });
  }, [query.error, navigate]);
  return query;
}

/**
 * Staff SSE (`/v1/staff/stream`, P3-11): read with fetch so the CSRF header and cookie go along,
 * resumed with `Last-Event-ID`. Each event just invalidates the given query keys — the data is
 * always refetched from the normal API, and the pages keep their polling as the fallback.
 */
export function useStaffStream(invalidate: Partial<Record<'price' | 'desk' | 'resync', readonly (readonly unknown[])[]>>) {
  const queryClient = useQueryClient();
  const keysRef = useRef(invalidate);
  keysRef.current = invalidate;
  useEffect(() => {
    if (typeof ReadableStream === 'undefined' || typeof TextDecoder === 'undefined') return;
    let stopped = false;
    let lastId: string | null = null;
    let controller: AbortController | null = null;
    const refresh = (event: string) => {
      const keys = event === 'resync' ? Object.values(keysRef.current).flat() : (keysRef.current[event as 'price' | 'desk'] ?? []);
      for (const key of keys) void queryClient.invalidateQueries({ queryKey: key });
    };
    async function loop(): Promise<void> {
      while (!stopped) {
        controller = new AbortController();
        try {
          const headers: Record<string, string> = { 'X-Requested-With': 'sharghi', Accept: 'text/event-stream' };
          if (lastId) headers['Last-Event-ID'] = lastId;
          const res = await fetch(`${API_URL}/v1/staff/stream`, { credentials: 'include', cache: 'no-store', headers, signal: controller.signal });
          if (res.status === 401 || res.status === 403) return;
          if (!res.ok || !res.body) throw new Error('stream unavailable');
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          const feed = createSseParser((frame) => {
            if (frame.id) lastId = frame.id;
            refresh(frame.event);
          });
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            feed(decoder.decode(value, { stream: true }));
          }
        } catch {
          // network drop or abort: polling keeps the page current until we reconnect
        }
        if (!stopped) await new Promise((r) => setTimeout(r, 5_000));
      }
    }
    void loop();
    return () => {
      stopped = true;
      controller?.abort();
    };
  }, [queryClient]);
}

/** What staff read when the server refuses; other codes stay as the server words them. */
function refusalText(err: ApiError): string {
  if (err.code === 'BELOW_CASH_FLOOR' || err.code === 'FREE_LIQUIDITY_INSUFFICIENT' || err.code === 'INSUFFICIENT_CAPACITY' || err.code === 'INSUFFICIENT_FUNDS' || err.code === 'MAKER_CHECKER_VIOLATION') return t(`admin.err.${err.code}`);
  const detail = (key: string): string => {
    const v = typeof err.details === 'object' && err.details !== null ? (err.details as Record<string, unknown>)[key] : undefined;
    return typeof v === 'string' || typeof v === 'number' ? String(v) : '';
  };
  if ((err.code === 'PRICE_MOVE_TOO_LARGE' || err.code === 'SPREAD_FEE_TOO_LARGE') && /^\d+$/.test(detail('limitPpm'))) {
    return fillMessage(t(`admin.err.${err.code}`), { limit: formatPpmPercent(detail('limitPpm')) });
  }
  if (err.code === 'PIECE_ALREADY_REGISTERED') return fillMessage(t('admin.err.PIECE_ALREADY_REGISTERED'), { code: detail('pieceCode') });
  return `${err.code}: ${err.message}`;
}

/**
 * Money action (approve, pay, return …): one idempotency key per opened confirmation, reused on
 * a network retry so the server answers with the stored outcome instead of acting twice.
 */
export function useStaffAction(invalidate: readonly unknown[]) {
  const queryClient = useQueryClient();
  const keyRef = useRef(newIdempotencyKey());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(
    path: string,
    body: unknown = {},
    method: 'POST' | 'PATCH' | 'DELETE' = 'POST',
  ): Promise<Record<string, unknown> | null> {
    setBusy(true);
    setError(null);
    try {
      const res = await staffApi(path, { method, ...(method === 'DELETE' ? {} : { body }), idempotencyKey: keyRef.current });
      keyRef.current = newIdempotencyKey();
      await queryClient.invalidateQueries({ queryKey: invalidate });
      return res;
    } catch (err) {
      if (err instanceof ApiError) {
        keyRef.current = newIdempotencyKey();
        setError(refusalText(err));
      } else {
        setError('NETWORK');
      }
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { run, busy, error, clearError: () => setError(null) };
}
