import { createApp } from './app';
import { buildDeps } from './container';
import { runCloudJobs } from './jobs';

const app = createApp(buildDeps);

export default {
  fetch: (request: Request, env: Record<string, unknown>, ctx: ExecutionContext) => app.fetch(request, env, ctx),
  /** Cron(10분마다): 멈춘 작업을 풀고 클라우드 몫의 작업을 처리한다 */
  async scheduled(_event: ScheduledController, env: Record<string, unknown>, ctx: ExecutionContext) {
    ctx.waitUntil(runCloudJobs(buildDeps(env)).then((s) => console.log('[cron]', JSON.stringify(s))));
  },
} satisfies ExportedHandler<Record<string, unknown>>;
