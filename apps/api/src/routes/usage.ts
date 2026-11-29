import { Hono } from 'hono';
import { asJobId, getAiMode, getUsage, listMyJobs, retryJob, usageSummary } from '@dmi/core';
import type { UsageReportDto, UsageSummaryDto } from '@dmi/api-contract';
import type { AppEnv } from '../env';
import { fail } from '../http';
import { requireUser } from '../session';

/** 처리 방식·대기열·사용량 (FR-30, NFR-05) */
export const usageRoutes = new Hono<AppEnv>()
  .get('/usage/summary', requireUser, async (c) => {
    const d = c.get('deps');
    const u = c.get('user')!;
    const [s, mode, online] = await Promise.all([usageSummary(d, u), getAiMode(d, u.id), d.presence.isOnline(d.clock.now())]);
    const dto: UsageSummaryDto = { ...s, aiMode: mode, runnerOnline: online };
    return c.json(dto);
  })
  .get('/usage', requireUser, async (c) => {
    const dto: UsageReportDto = await getUsage(c.get('deps'), c.get('user')!, { days: Number(c.req.query('days') ?? 7) || 7 });
    c.header('cache-control', 'no-store');
    return c.json(dto);
  })
  .get('/jobs', requireUser, async (c) => c.json({ jobs: await listMyJobs(c.get('deps'), c.get('user')!, Number(c.req.query('limit') ?? 30) || 30) }))
  .post('/jobs/:id/retry', requireUser, async (c) => {
    const r = await retryJob(c.get('deps'), c.get('user')!, asJobId(c.req.param('id')));
    return r.ok ? c.body(null, 204) : fail(c, r.error);
  });
