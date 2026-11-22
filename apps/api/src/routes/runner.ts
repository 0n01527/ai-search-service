import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { asJobId, completeRunnerTask, failRunnerTask, leaseRunnerTasks, runnerBlob } from '@dmi/core';
import { runnerCompleteBody, runnerFailBody, runnerLeaseBody } from '@dmi/api-contract';
import type { AppEnv } from '../env';
import { body, fail } from '../http';

/** 같은 시간이 걸리는 비교 (토큰 추측 방지) */
function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** 러너 전용: Wrangler secret RUNNER_TOKEN(32자 이상)과 Bearer가 맞아야 한다 */
const requireRunner: MiddlewareHandler<AppEnv> = async (c, next) => {
  const want = String((c.env as Record<string, unknown>).RUNNER_TOKEN ?? '');
  const got = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/iu, '');
  if (want.length < 32 || !safeEqual(got, want)) return fail(c, { code: 'UNAUTHENTICATED' });
  return next();
};

export const runnerRoutes = new Hono<AppEnv>()
  .use('/runner/*', requireRunner)
  .post('/runner/heartbeat', async (c) => {
    const b = await body(c, runnerLeaseBody.pick({ runnerId: true }));
    if (!b.ok) return b.res;
    const d = c.get('deps');
    await d.presence.heartbeat(b.data.runnerId, d.clock.now());
    return c.json({ ok: true });
  })
  .post('/runner/jobs/lease', async (c) => {
    const b = await body(c, runnerLeaseBody);
    if (!b.ok) return b.res;
    return c.json({ tasks: await leaseRunnerTasks(c.get('deps'), b.data) });
  })
  .get('/runner/jobs/:id/blob', async (c) => {
    const blob = await runnerBlob(c.get('deps'), asJobId(c.req.param('id')), c.req.query('runnerId') ?? '');
    if (!blob) return fail(c, { code: 'not_found' });
    return new Response(blob.data, { headers: { 'content-type': blob.mime, 'cache-control': 'no-store' } });
  })
  .post('/runner/jobs/:id/complete', async (c) => {
    const b = await body(c, runnerCompleteBody);
    if (!b.ok) return b.res;
    const r = await completeRunnerTask(c.get('deps'), { jobId: asJobId(c.req.param('id')), ...b.data });
    return r.ok ? c.json(r.value) : fail(c, r.error);
  })
  .post('/runner/jobs/:id/fail', async (c) => {
    const b = await body(c, runnerFailBody);
    if (!b.ok) return b.res;
    const r = await failRunnerTask(c.get('deps'), { jobId: asJobId(c.req.param('id')), ...b.data });
    return r.ok ? c.json(r.value) : fail(c, r.error);
  });
