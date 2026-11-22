import { apiErrorSchema, newIdempotencyKey } from '@sharghi/contracts';
import { useMutation, useQuery, type UseQueryOptions } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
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
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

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
    throw new ApiError(res.status, parsed.success ? parsed.data.code : 'INTERNAL', parsed.success ? parsed.data.message : res.statusText);
  }
  return schema ? schema.parse(json) : (json as T);
}

/** Query that sends the user to /login when the session is missing or expired. */
export function useApiQuery<T>(key: readonly unknown[], path: string, schema?: Parser<T>, options: Partial<UseQueryOptions<T>> = {}) {
  const navigate = useNavigate();
  const query = useQuery<T>({
    queryKey: key,
    queryFn: () => api<T>(path, {}, schema),
    retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    ...options,
  });
  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) {
      void navigate({ to: '/login' });
    }
  }, [query.error, navigate]);
  return query;
}

/**
 * Money mutation (brief §15.4): the idempotency key is created once and reused for every retry
 * of the same operation; a fresh key is issued only after a definitive answer from the server.
 */
export function useMoneyMutation<TVars, TResult>(run: (vars: TVars, key: string) => Promise<TResult>) {
  const keyRef = useRef<string>(newIdempotencyKey());
  const mutation = useMutation<TResult, Error, TVars>({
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
