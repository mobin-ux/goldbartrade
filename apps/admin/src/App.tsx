import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { useState } from 'react';
import { createAppRouter } from './router.js';

export interface AppProps {
  router?: ReturnType<typeof createAppRouter>;
}

export function App({ router }: AppProps) {
  const [queryClient] = useState(() => new QueryClient());
  const [defaultRouter] = useState(() => router ?? createAppRouter());

  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={defaultRouter} />
    </QueryClientProvider>
  );
}
