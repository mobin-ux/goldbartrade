import { apiErrorSchema, newIdempotencyKey } from '@sharghi/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { API_URL } from './health.js';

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
  method?: 'GET' | 'POST';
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
    throw new ApiError(res.status, parsed.success ? parsed.data.code : 'INTERNAL', parsed.success ? parsed.data.message : res.statusText);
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

export function useStaffQuery<T>(key: readonly unknown[], path: string) {
  const navigate = useNavigate();
  const query = useQuery<T>({
    queryKey: key,
    queryFn: () => staffApi<T>(path),
    retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
  });
  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) void navigate({ to: '/login' });
  }, [query.error, navigate]);
  return query;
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

  async function run(path: string, body: unknown = {}): Promise<Record<string, unknown> | null> {
    setBusy(true);
    setError(null);
    try {
      const res = await staffApi(path, { method: 'POST', body, idempotencyKey: keyRef.current });
      keyRef.current = newIdempotencyKey();
      await queryClient.invalidateQueries({ queryKey: invalidate });
      return res;
    } catch (err) {
      if (err instanceof ApiError) {
        keyRef.current = newIdempotencyKey();
        setError(`${err.code}: ${err.message}`);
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
