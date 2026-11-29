import { Hono } from 'hono';
import { buildExportManifest } from '@dmi/core';
import type { AppEnv } from '../env';
import { requireUser } from '../session';

/** 전체 내보내기 목록 (FR-31): 메타데이터만. 원본은 브라우저가 하나씩 받는다 */
export const exportRoutes = new Hono<AppEnv>()
  .get('/export', requireUser, async (c) => {
    const m = await buildExportManifest(c.get('deps'), c.get('user')!);
    c.header('cache-control', 'no-store');
    return c.json(m);
  });
