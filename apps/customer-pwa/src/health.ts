import { healthResponseSchema, type HealthResponse } from '@sharghi/contracts';
import { useQuery } from '@tanstack/react-query';

export const API_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

/** Network-only call; the service worker never caches API traffic. */
export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const res = await fetch(`${API_URL}/health`, { signal: signal ?? null, cache: 'no-store' });
  if (!res.ok) throw new Error(`health request failed: ${res.status}`);
  return healthResponseSchema.parse(await res.json());
}

export function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => fetchHealth(signal),
    retry: false,
    refetchInterval: 30_000,
  });
}
