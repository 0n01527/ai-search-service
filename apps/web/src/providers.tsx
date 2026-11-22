import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Container } from './container';

const Ctx = createContext<Container | null>(null);
export function useContainer(): Container {
  const c = useContext(Ctx);
  if (!c) throw new Error('Container 없음');
  return c;
}

export function Providers({ container, children }: { container: Container; children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } }));
  return (
    <Ctx.Provider value={container}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </Ctx.Provider>
  );
}
