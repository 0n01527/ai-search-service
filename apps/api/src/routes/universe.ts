import { Hono } from 'hono';
import { getUniverse, saveLayout, universeVectors } from '@dmi/core';
import { putLayoutBody, universeLevel } from '@dmi/api-contract';
import type { UniverseDto, UniverseVectorsDto } from '@dmi/api-contract';
import type { AppEnv } from '../env';
import { body, fail } from '../http';
import { requireUser } from '../session';

/** Int8Array → base64 (Workers에 Buffer가 없어 btoa로) */
export function b64(q: Int8Array): string {
  const u = new Uint8Array(q.buffer, q.byteOffset, q.byteLength);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

/** 지식 우주 (FR-23): 단계별로 필요한 만큼만 */
export const universeRoutes = new Hono<AppEnv>()
  .use('/universe', requireUser).use('/universe/*', requireUser)
  .get('/universe', async (c) => {
    const lv = universeLevel.safeParse(c.req.query('level') ?? 'universe');
    if (!lv.success) return fail(c, { code: 'VALIDATION', params: { field: 'level' } });
    const id = c.req.query('id') ?? '';
    if (lv.data === 'cluster' && !id) return fail(c, { code: 'VALIDATION', params: { field: 'id' } });
    const q = lv.data === 'cluster' ? { level: 'cluster' as const, clusterId: id } : { level: lv.data };
    const v = await getUniverse(c.get('deps'), c.get('user')!, q);
    if (!v) return fail(c, { code: 'not_found' });
    return c.json(v satisfies UniverseDto);
  })
  .get('/universe/vectors', async (c) => {
    const r = await universeVectors(c.get('deps'), c.get('user')!, { cursor: Number(c.req.query('cursor') ?? 0) || 0, limit: Number(c.req.query('limit') ?? 200) || 200 });
    const body: UniverseVectorsDto = { dim: r.dim, nextCursor: r.nextCursor, items: r.items.map((i) => ({ id: i.id, layout: i.layout, q8: b64(i.q8) })) };
    return c.json(body);
  })
  .put('/universe/layout', async (c) => {
    const b = await body(c, putLayoutBody);
    if (!b.ok) return b.res;
    return c.json(await saveLayout(c.get('deps'), c.get('user')!, b.data));
  });
