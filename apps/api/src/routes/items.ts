import { Hono } from 'hono';
import { appendChunks, asItemId, asJobId, attachFile, createItem, LIMITS, precheck, processUrlJob } from '@dmi/core';
import type { Item } from '@dmi/core';
import { appendChunksBody, createItemBody, itemKind, precheckBody } from '@dmi/api-contract';
import type { ItemDto } from '@dmi/api-contract';
import type { AppEnv } from '../env';
import { body, fail } from '../http';
import { requireUser } from '../session';

export const toItemDto = (i: Item): ItemDto => ({
  id: i.id, kind: i.kind, title: i.title, fileName: i.fileName, mime: i.mime, size: i.size, status: i.status, summaryShort: i.summaryShort, summaryLong: i.summaryLong,
  docType: i.docType, categoryId: i.categoryId, tags: i.tags, docDate: i.docDate, entities: i.entities, memo: i.memo, sourceUrl: i.sourceUrl, hasFile: !!i.blobKey,
  aiProvider: i.aiProvider, createdAt: i.createdAt, updatedAt: i.updatedAt, trashedAt: i.trashedAt,
});

export const itemRoutes = new Hono<AppEnv>()
  .use('/items/*', requireUser)
  .use('/items', requireUser)
  .post('/items/precheck', async (c) => {
    const b = await body(c, precheckBody);
    if (!b.ok) return b.res;
    const r = await precheck(c.get('deps'), c.get('user')!, b.data);
    return c.json({ duplicate: r.duplicate ? toItemDto(r.duplicate) : null, error: r.error });
  })
  .post('/items', async (c) => {
    const b = await body(c, createItemBody);
    if (!b.ok) return b.res;
    const r = await createItem(c.get('deps'), c.get('user')!, b.data);
    if (!r.ok) return fail(c, r.error);
    const it = r.value.item;
    // 링크는 응답을 보낸 뒤 바로 받아 온다 (놓치면 Cron이 다시 잡는다)
    if (!r.value.duplicate && it.kind === 'url' && it.status === 'awaiting_extract') {
      const d = c.get('deps');
      const run = async () => {
        const job = await d.jobs.claim(asJobId(`${it.id}:extract:0`), { now: d.clock.now(), leaseMs: LIMITS.leaseMs, by: 'api' });
        if (job) await processUrlJob(d, job);
      };
      try { c.executionCtx.waitUntil(run().catch((e) => console.error('[url]', e))); } catch { await run().catch(() => {}); }
    }
    return c.json({ item: toItemDto(it), duplicate: r.value.duplicate, needsFile: r.value.needsFile }, r.value.duplicate ? 200 : 202);
  })
  .post('/items/:id/chunks', async (c) => {
    const b = await body(c, appendChunksBody);
    if (!b.ok) return b.res;
    const r = await appendChunks(c.get('deps'), c.get('user')!, asItemId(c.req.param('id')), b.data);
    return r.ok ? c.json(r.value) : fail(c, r.error);
  })
  // 원본은 multipart가 아니라 본문 그대로 흘려 보낸다: Worker가 파싱하지 않아 CPU 10ms 안에 든다
  .put('/items/:id/file', async (c) => {
    const size = Number(c.req.header('content-length') ?? NaN);
    if (!Number.isFinite(size)) return fail(c, { code: 'VALIDATION', params: { field: 'content-length' } });
    if (size > LIMITS.fileMaxBytes) return fail(c, { code: 'FILE_TOO_LARGE', params: { limit: LIMITS.fileMaxBytes } });
    const stream = c.req.raw.body;
    if (!stream) return fail(c, { code: 'VALIDATION', params: { field: 'body' } });
    const r = await attachFile(c.get('deps'), c.get('user')!, asItemId(c.req.param('id')), { body: stream, size, mime: c.req.header('content-type') ?? 'application/octet-stream' });
    return r.ok ? c.body(null, 204) : fail(c, r.error);
  })
  .get('/items', async (c) => {
    const q = c.req.query();
    const kinds = (q.kind ?? '').split(',').filter((k) => itemKind.safeParse(k).success) as Item['kind'][];
    const r = await c.get('deps').items.list(c.get('user')!.id, {
      limit: Math.min(Number(q.limit ?? 30) || 30, 100), cursor: q.cursor ?? null, trashed: q.trashed === '1',
      categoryId: q.category === 'none' ? null : q.category ? (q.category as Item['categoryId']) ?? undefined : undefined,
      kinds: kinds.length ? kinds : undefined, tag: q.tag || undefined,
    });
    return c.json({ items: r.items.map(toItemDto), nextCursor: r.nextCursor });
  })
  .get('/items/:id', async (c) => {
    const it = await c.get('deps').items.get(c.get('user')!.id, asItemId(c.req.param('id')));
    return it ? c.json({ item: toItemDto(it) }) : fail(c, { code: 'not_found' });
  });
