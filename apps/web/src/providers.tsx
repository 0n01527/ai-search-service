import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Container } from './container';
import { ApiError } from './api/client';

/** 없는 것·권한 없음 같은 4xx는 다시 해도 같다: 네트워크·서버 오류만 두 번 더 */
const retry = (n: number, e: unknown) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2;

const Ctx = createContext<Container | null>(null);
export function useContainer(): Container {
  const c = useContext(Ctx);
  if (!c) throw new Error('Container 없음');
  return c;
}

export function Providers({ container, children }: { container: Container; children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry } } }));
  return (
    <Ctx.Provider value={container}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </Ctx.Provider>
  );
}
