import { createApp } from './app';
import { buildDeps } from './container';

const app = createApp(buildDeps);

export default {
  fetch: (request: Request, env: Record<string, unknown>, ctx: ExecutionContext) => app.fetch(request, env, ctx),
  async scheduled() {
    // Cron(10분마다): 멈춘 작업 재시도 등은 Day 22에서 채운다
  },
} satisfies ExportedHandler<Record<string, unknown>>;
