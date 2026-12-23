import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { useState } from 'react';
import { createAppRouter } from './router.js';

/**
 * Two parts of one screen that need the same figures share one request, also when the second part
 * appears a moment after the first. Anything older is fetched again, and a change always refetches.
 */
const createQueryClient = () => new QueryClient({ defaultOptions: { queries: { staleTime: 2_000 } } });

export interface AppProps {
  router?: ReturnType<typeof createAppRouter>;
}

export function App({ router }: AppProps) {
  const [queryClient] = useState(createQueryClient);
  const [defaultRouter] = useState(() => router ?? createAppRouter());

  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={defaultRouter} />
    </QueryClientProvider>
  );
}
