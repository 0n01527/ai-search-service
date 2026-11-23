import { Hono } from 'hono';
import type { Deps } from './deps';
import type { AppEnv } from './env';
import { csrf, session } from './session';
import { authRoutes } from './routes/auth';
import { adminRoutes } from './routes/admin';
import { itemDetailRoutes, itemRoutes, commentRoutes } from './routes/items';
import { searchRoutes } from './routes/search';
import { categoryRoutes } from './routes/categories';
import { runnerRoutes } from './routes/runner';
import { usageRoutes } from './routes/usage';
import { exportRoutes } from './routes/export';
import { universeRoutes } from './routes/universe';
import { inboxRoutes, openShareRoutes, shareRoutes } from './routes/shares';
import { answerRoutes } from './routes/answer';

export type { AppEnv } from './env';

/** HTTP 드라이빙 어댑터. 의존성은 container.ts가 만들어 넘긴다 (P3). */
export function createApp(makeDeps: (env: Record<string, unknown>) => Deps) {
  const app = new Hono<AppEnv>().basePath('/api');
  app.use('*', async (c, next) => {
    c.set('deps', makeDeps(c.env ?? {}));
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
  });
  app.get('/health', (c) => c.json({ ok: true, service: 'dropmyinfo' }));
  app.use('*', csrf, session);
  app.route('/', authRoutes);
  app.route('/', adminRoutes);
  app.route('/', itemRoutes);
  app.route('/', itemDetailRoutes);
  app.route('/', searchRoutes);
  app.route('/', categoryRoutes);
  app.route('/', runnerRoutes);
  app.route('/', usageRoutes);
  app.route('/', exportRoutes);
  app.route('/', universeRoutes);
  app.route('/', shareRoutes);
  app.route('/', inboxRoutes);
  app.route('/', commentRoutes);
  app.route('/', answerRoutes);
  app.route('/', openShareRoutes);
  app.notFound((c) => c.json({ error: { code: 'not_found' } }, 404));
  app.onError((e, c) => {
    console.error(e);
    return c.json({ error: { code: 'INTERNAL' } }, 500);
  });
  return app;
}
