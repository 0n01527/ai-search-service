import { Hono } from 'hono';

export type AppEnv = { Bindings: Record<string, unknown> };

/** HTTP 드라이빙 어댑터. 의존성은 container.ts가 만들어 넘긴다 (P3). */
export function createApp() {
  const app = new Hono<AppEnv>().basePath('/api');
  app.get('/health', (c) => c.json({ ok: true, service: 'dropmyinfo' }));
  app.notFound((c) => c.json({ error: { code: 'not_found' } }, 404));
  return app;
}
