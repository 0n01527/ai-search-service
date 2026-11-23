import { createApp } from './app';
import { buildDeps } from './container';
import { runCloudJobs } from './jobs';

const app = createApp(buildDeps);

/**
 * 안드로이드 공유(Web Share Target)는 보통 서비스 워커가 받는다. 워커가 아직 설치되지 않았으면(처음 공유) 여기로 온다:
 * 본문은 받지 않고(개인 파일을 서버에 두지 않는다) 화면으로 돌려보내 다시 공유해 달라고 한다.
 */
export function shareTargetFallback(request: Request): Response | null {
  const url = new URL(request.url);
  if (url.pathname !== '/share-target') return null;
  return new Response(null, { status: 303, headers: { location: '/share?error=nosw', 'cache-control': 'no-store' } });
}

export default {
  fetch: (request: Request, env: Record<string, unknown>, ctx: ExecutionContext) => shareTargetFallback(request) ?? app.fetch(request, env, ctx),
  /** Cron(10분마다): 멈춘 작업을 풀고 클라우드 몫의 작업을 처리한다 */
  async scheduled(_event: ScheduledController, env: Record<string, unknown>, ctx: ExecutionContext) {
    ctx.waitUntil(runCloudJobs(buildDeps(env)).then((s) => console.log('[cron]', JSON.stringify(s))));
  },
} satisfies ExportedHandler<Record<string, unknown>>;
