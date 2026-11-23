import { Hono } from 'hono';
import { appendChunks, asItemId, attachFile, createItem, restoreFromExport, getItemChunks, getRelatedItems, LIMITS, precheck, purgeItem, reclassifyItems, addComment, deleteComment, listComments, restoreItem, trashItem, updateItemMeta } from '@dmi/core';
import { kickItemJobs } from '../jobs';
import type { Comment, Item } from '@dmi/core';
import { commentBody, reclassifyBody, appendChunksBody, createItemBody, itemKind, patchItemBody, precheckBody } from '@dmi/api-contract';
import type { CommentDto, ItemDto } from '@dmi/api-contract';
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
  .post('/items/reclassify', async (c) => {
    const b = await body(c, reclassifyBody);
    if (!b.ok) return b.res;
    const r = await reclassifyItems(c.get('deps'), c.get('user')!, b.data.ids.map(asItemId));
    return r.ok ? c.json(r.value) : fail(c, r.error);
  })
  .post('/items/precheck', async (c) => {
    const b = await body(c, precheckBody);
    if (!b.ok) return b.res;
    const r = await precheck(c.get('deps'), c.get('user')!, b.data);
    return c.json({ duplicate: r.duplicate ? toItemDto(r.duplicate) : null, error: r.error });
  })
  .post('/items', async (c) => {
    const b = await body(c, createItemBody);
    if (!b.ok) return b.res;
    const { restore, ...rest } = b.data;
    const r = restore ? await restoreFromExport(c.get('deps'), c.get('user')!, { ...rest, restore }) : await createItem(c.get('deps'), c.get('user')!, rest);
    if (!r.ok) return fail(c, r.error);
    const it = r.value.item;
    // 링크 받기·임베딩은 응답을 보낸 뒤 바로 (놓치면 Cron이 다시 잡는다)
    if (!r.value.duplicate) {
      const run = kickItemJobs(c.get('deps'), it.id).catch((e) => console.error('[jobs]', e));
      try { c.executionCtx.waitUntil(run); } catch { await run; }
    }
    return c.json({ item: toItemDto(it), duplicate: r.value.duplicate, needsFile: r.value.needsFile }, r.value.duplicate ? 200 : 202);
  })
  .post('/items/:id/chunks', async (c) => {
    const b = await body(c, appendChunksBody);
    if (!b.ok) return b.res;
    const id = asItemId(c.req.param('id'));
    const r = await appendChunks(c.get('deps'), c.get('user')!, id, b.data);
    if (r.ok && r.value.complete) {
      const run = kickItemJobs(c.get('deps'), id).catch((e) => console.error('[jobs]', e));
      try { c.executionCtx.waitUntil(run); } catch { await run; }
    }
    return r.ok ? c.json({ count: r.value.count }) : fail(c, r.error);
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

/** 파일 이름을 Content-Disposition에 안전하게 (RFC 5987) */
function disposition(kind: 'inline' | 'attachment', name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/gu, '_').replace(/["\\]/gu, '_');
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
/** 브라우저가 실행할 수 있는 형식은 미리보기에서 sandbox로 가둔다 (9장: 원본은 신뢰하지 않는 데이터) */
const ACTIVE = /html|xml|svg|javascript|ecmascript/iu;

/** 원본 응답 (주인 화면·공유 화면이 같이 쓴다) */
export function fileResponse(it: Item, blob: { data: Uint8Array; mime: string }, opts: { download: boolean; cache: string }): Response {
  const name = it.kind === 'url' ? `${it.title || 'page'}.html` : it.fileName;
  const headers = new Headers({
    'content-type': blob.mime,
    'content-disposition': disposition(opts.download ? 'attachment' : 'inline', name),
    'cache-control': opts.cache,
    'x-content-type-options': 'nosniff',
  });
  if (ACTIVE.test(blob.mime) || it.kind === 'url') headers.set('content-security-policy', "sandbox; default-src 'none'; img-src https: data:; style-src 'unsafe-inline' https:; font-src https: data:");
  return new Response(blob.data, { headers });
}

export const itemDetailRoutes = new Hono<AppEnv>()
  .patch('/items/:id', requireUser, async (c) => {
    const b = await body(c, patchItemBody);
    if (!b.ok) return b.res;
    const r = await updateItemMeta(c.get('deps'), c.get('user')!, asItemId(c.req.param('id')), b.data);
    return r.ok ? c.json({ item: toItemDto(r.value) }) : fail(c, r.error);
  })
  .post('/items/:id/trash', requireUser, async (c) => {
    const r = await trashItem(c.get('deps'), c.get('user')!, asItemId(c.req.param('id')));
    return r.ok ? c.body(null, 204) : fail(c, r.error);
  })
  .post('/items/:id/restore', requireUser, async (c) => {
    const r = await restoreItem(c.get('deps'), c.get('user')!, asItemId(c.req.param('id')));
    return r.ok ? c.body(null, 204) : fail(c, r.error);
  })
  .delete('/items/:id', requireUser, async (c) => {
    const r = await purgeItem(c.get('deps'), c.get('user')!, asItemId(c.req.param('id')));
    return r.ok ? c.body(null, 204) : fail(c, r.error);
  })
  .get('/items/:id/chunks', requireUser, async (c) => {
    const cs = await getItemChunks(c.get('deps'), c.get('user')!, asItemId(c.req.param('id')));
    return cs ? c.json({ chunks: cs.map((x) => ({ id: x.id, ord: x.ord, text: x.text, locator: x.locator })) }) : fail(c, { code: 'not_found' });
  })
  .get('/items/:id/related', requireUser, async (c) => {
    const r = await getRelatedItems(c.get('deps'), c.get('user')!, asItemId(c.req.param('id')));
    return c.json({ related: r.map((x) => ({ item: toItemDto(x.item), score: x.score })) });
  })
  .get('/items/:id/file', requireUser, async (c) => {
    const d = c.get('deps');
    const it = await d.items.get(c.get('user')!.id, asItemId(c.req.param('id')));
    if (!it?.blobKey) return fail(c, { code: 'not_found' });
    const blob = await d.blobs.get(it.blobKey);
    if (!blob) return fail(c, { code: 'not_found' });
    return fileResponse(it, blob, { download: c.req.query('download') === '1', cache: 'private, max-age=300' });
  });

export const commentDto = (c: Comment, me: string | null): CommentDto => ({ id: c.id, authorKind: c.authorKind, authorName: c.authorName, body: c.body, createdAt: c.createdAt, mine: !!me && c.authorUserId === me });

/** 댓글 (FR-28): 주인의 항목 화면 */
export const commentRoutes = new Hono<AppEnv>()
  .use('/items/:id/comments', requireUser).use('/items/:id/comments/*', requireUser)
  .get('/items/:id/comments', async (c) => {
    const r = await listComments(c.get('deps'), c.get('user')!, asItemId(c.req.param('id')));
    return r.ok ? c.json({ comments: r.value.map((x) => commentDto(x, c.get('user')!.id)) }) : fail(c, r.error);
  })
  .post('/items/:id/comments', async (c) => {
    const b = await body(c, commentBody);
    if (!b.ok) return b.res;
    const r = await addComment(c.get('deps'), c.get('user')!, asItemId(c.req.param('id')), b.data.body);
    return r.ok ? c.json({ comment: commentDto(r.value, c.get('user')!.id) }, 201) : fail(c, r.error);
  })
  .delete('/items/:id/comments/:cid', async (c) => {
    const r = await deleteComment(c.get('deps'), c.get('user')!, c.req.param('cid'));
    return r.ok ? c.body(null, 204) : fail(c, r.error);
  });
