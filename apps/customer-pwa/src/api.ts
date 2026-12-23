import {
  apiErrorSchema,
  createSseParser,
  newIdempotencyKey,
  orderResponseSchema,
  quoteResponseSchema,
  type CreateQuote,
  type OrderView,
  type QuoteView,
} from '@sharghi/contracts';
import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { API_URL } from './health.js';

const DEVICE_KEY = 'sg.device-id';

/** Any schema with a throwing parse (the contracts Zod schemas). */
export interface Parser<T> {
  parse(value: unknown): T;
}

/** Random device identifier for session binding (not a credential; the session lives in an HttpOnly cookie). */
export function deviceId(): string {
  try {
    const existing = window.localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const created = newIdempotencyKey();
    window.localStorage.setItem(DEVICE_KEY, created);
    return created;
  } catch {
    return 'device-unavailable';
  }
}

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

/**
 * The app passcode lock (P6-4): the server answers `PASSCODE_REQUIRED` while this session waits
 * for the passcode, and the shell then shows the lock screen until it is entered. The lock itself
 * lives on the server; this only mirrors it so the screen can react.
 */
export const passcodeLock = (() => {
  let locked = false;
  const listeners = new Set<() => void>();
  return {
    isLocked: (): boolean => locked,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next: boolean): void {
      if (locked === next) return;
      locked = next;
      for (const l of listeners) l();
    },
    /** Resolves once the lock is lifted (the realtime stream waits here). */
    whenOpen(): Promise<void> {
      if (!locked) return Promise.resolve();
      return new Promise((resolve) => {
        const off = this.subscribe(() => {
          if (!locked) {
            off();
            resolve();
          }
        });
      });
    },
  };
})();

interface RequestOptions {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  /** Required for every mutating request (UUIDv7, reused on retries). */
  idempotencyKey?: string;
}

/** Network-only API call with the session cookie; never cached by the service worker. */
export async function api<T = unknown>(path: string, options: RequestOptions = {}, schema?: Parser<T>): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'sharghi',
    'X-Device-Id': deviceId(),
  };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;
  const res = await fetch(`${API_URL}${path}`, {
    method: options.method ?? 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = apiErrorSchema.safeParse(json);
    if (parsed.success && res.status === 403 && parsed.data.code === 'PASSCODE_REQUIRED') passcodeLock.set(true);
    throw new ApiError(
      res.status,
      parsed.success ? parsed.data.code : 'INTERNAL',
      parsed.success ? parsed.data.message : res.statusText,
      parsed.success ? parsed.data.details : undefined,
    );
  }
  return schema ? schema.parse(json) : (json as T);
}

/**
 * Sign-in as this tab knows it, in memory only. `wanted` is the screen that asked for a sign-in, to go
 * back to afterwards; `signedIn` keeps "back" from showing the login form to someone signed in.
 */
export const session = {
  wanted: null as string | null,
  signedIn: false,
  /** Signed out on purpose, or by the lock: the next sign-in starts at home. */
  end(): void {
    session.wanted = null;
    session.signedIn = false;
  },
};

const SIGN_IN_PATHS: ReadonlySet<string> = new Set(['/login', '/otp']);

/** Query that sends the user to /login when the session is missing or expired. */
export function useApiQuery<T>(key: readonly unknown[], path: string, schema?: Parser<T>, options: Partial<UseQueryOptions<T>> = {}) {
  const router = useRouter();
  const query = useQuery<T>({
    queryKey: key,
    queryFn: () => api<T>(path, {}, schema),
    retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    ...options,
  });
  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) {
      session.signedIn = false;
      // Several queries fail together: the first one has already moved on.
      const { pathname, href } = router.history.location;
      if (SIGN_IN_PATHS.has(pathname)) return;
      session.wanted = href;
      void router.navigate({ to: '/login', replace: true });
    }
  }, [query.error, router]);
  return query;
}

/**
 * Money mutation (brief §15.4): the idempotency key is created once and reused for every retry
 * of the same operation; a fresh key is issued only after a definitive answer from the server.
 */
export function useMoneyMutation<TVars, TResult>(run: (vars: TVars, key: string) => Promise<TResult>) {
  const keyRef = useRef<string>(newIdempotencyKey());
  const mutation = useMutation<TResult, Error, TVars>({
    // Never queued: by default a request made offline waits and goes out by itself on reconnect,
    // which could send an order or a withdrawal long after the customer gave up on it.
    networkMode: 'always',
    mutationFn: (vars) => run(vars, keyRef.current),
    onSuccess: () => {
      keyRef.current = newIdempotencyKey();
    },
    onError: (err) => {
      // A server answer (4xx) is final for this key; a network error keeps it for the retry.
      if (err instanceof ApiError) keyRef.current = newIdempotencyKey();
    },
  });
  return mutation;
}

/**
 * Customer SSE (`/v1/stream`, P3-11), read with fetch so the device / CSRF headers go along and
 * resumed with `Last-Event-ID`. Events only invalidate queries: figures are always refetched from
 * the API (no optimistic money UI), and callers keep their polling as the fallback.
 */
export function useCustomerStream(invalidate: Partial<Record<'price' | 'order' | 'resync', readonly (readonly unknown[])[]>>) {
  const queryClient = useQueryClient();
  const keysRef = useRef(invalidate);
  keysRef.current = invalidate;
  useEffect(() => {
    if (typeof ReadableStream === 'undefined' || typeof TextDecoder === 'undefined') return;
    let stopped = false;
    let lastId: string | null = null;
    let controller: AbortController | null = null;
    const refresh = (event: string) => {
      const keys = event === 'resync' ? Object.values(keysRef.current).flat() : (keysRef.current[event as 'price' | 'order'] ?? []);
      for (const key of keys) void queryClient.invalidateQueries({ queryKey: key });
    };
    async function loop(): Promise<void> {
      while (!stopped) {
        controller = new AbortController();
        try {
          const headers: Record<string, string> = { 'X-Requested-With': 'sharghi', 'X-Device-Id': deviceId(), Accept: 'text/event-stream' };
          if (lastId) headers['Last-Event-ID'] = lastId;
          const res = await fetch(`${API_URL}/v1/stream`, { credentials: 'include', cache: 'no-store', headers, signal: controller.signal });
          if (res.status === 403) {
            const err = apiErrorSchema.safeParse(await res.json().catch(() => null));
            if (!err.success || err.data.code !== 'PASSCODE_REQUIRED') return;
            // Locked by the passcode: wait for the unlock, then reconnect.
            passcodeLock.set(true);
            await passcodeLock.whenOpen();
            continue;
          }
          if (res.status === 401) return;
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
          // network drop or abort: polling keeps the screen current until we reconnect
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

/** Preview inputs only: the server prices the quote and every figure comes back from it. */
export function requestQuote(body: CreateQuote, key: string): Promise<{ quote: QuoteView }> {
  return api('/v1/quotes', { method: 'POST', body, idempotencyKey: key }, quoteResponseSchema);
}

/** Submits a live quote; the body is the quote id and nothing else. */
export function submitOrder(quoteId: string, key: string): Promise<{ order: OrderView }> {
  return api('/v1/orders', { method: 'POST', body: { quoteId }, idempotencyKey: key }, orderResponseSchema);
}

/** Milliseconds left until `deadlineIso` on the server clock (`serverNowIso` was read at `receivedAtMs`). */
export function msLeft(deadlineIso: string, serverNowIso: string, receivedAtMs: number, nowMs: number = Date.now()): number {
  const serverNow = Date.parse(serverNowIso) + (nowMs - receivedAtMs);
  return Math.max(0, Date.parse(deadlineIso) - serverNow);
}

export function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? `${fallback} (${err.code})` : fallback;
}

/** Normalise an Iranian mobile entered as 09xx / 9xx / +989xx to E.164. */
export function toE164(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, '');
  if (/^\+989\d{9}$/.test(digits)) return digits;
  if (/^09\d{9}$/.test(digits)) return `+98${digits.slice(1)}`;
  if (/^9\d{9}$/.test(digits)) return `+98${digits}`;
  return null;
}

export async function fileToBase64(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < buf.length; i += 0x8000) {
    binary += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
