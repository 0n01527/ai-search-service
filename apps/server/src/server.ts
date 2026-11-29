/** HTTP 서버 한 개: /api/* 는 Hono 앱, 나머지는 화면(정적 파일). Worker의 run_worker_first와 같은 나눔 */
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { createApp } from '../../api/src/app';
import { shareTargetFallback } from '../../api/src/share-target';
import type { Deps } from '../../api/src/deps';
import { sendResponse, toRequest } from './http';
import { staticHandler } from './static';

export function startHttp(o: { deps: () => Deps; env: Record<string, unknown>; webDir: string; port: number; host: string; https: boolean; log: (m: string) => void }): Promise<Server> {
  const app = createApp(() => o.deps());
  const files = staticHandler(o.webDir, { https: o.https });
  // Hono 라우트가 waitUntil을 쓰면: 응답을 보낸 뒤 이어서 실행 (Worker와 같음)
  const ctx = { waitUntil: (p: Promise<unknown>) => { p.catch((e) => o.log(`[bg] ${String(e)}`)); }, passThroughOnException() {}, props: {} };
  const server = createServer(async (req, res) => {
    try {
      const request = toRequest(req, `http://${req.headers.host ?? 'localhost'}`);
      const path = new URL(request.url).pathname;
      const r = shareTargetFallback(request)
        ?? (path.startsWith('/api/') || path === '/api' ? await app.fetch(request, o.env, ctx as never) : files(path));
      await sendResponse(res, r);
    } catch (e) {
      o.log(`[http] ${String(e)}`);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      res.end('{"error":{"code":"INTERNAL"}}');
    }
  });
  return new Promise((ok) => server.listen(o.port, o.host, () => ok(server)));
}
