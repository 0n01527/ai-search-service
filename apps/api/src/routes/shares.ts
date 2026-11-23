import { Hono } from 'hono';
import type { Context } from 'hono';
import { addShareComment, listShareComments, approveInbox, attachInboxFile, listInbox, rejectInbox, sendToInbox, asItemId, createShare, getShareItem, listShareItems, resolveShare, revokeShare, searchItems, asShareId, listShares } from '@dmi/core';
import type { Category, Item, OpenedShare, ShareView } from '@dmi/core';
import { commentBody, createShareBody, inboxSendBody } from '@dmi/api-contract';
import type { InboxItemDto, GuestItemDto, GuestSearchHitDto, OpenShareDto, ShareDto } from '@dmi/api-contract';
import type { AppEnv } from '../env';
import { body, fail } from '../http';
import { requireUser } from '../session';
import { commentDto, fileResponse, toItemDto } from './items';

export const toShareDto = (v: ShareView): ShareDto => ({
  id: v.share.id, path: `/s/${v.share.token}`, scope: v.share.scope, targetId: v.share.targetId, targetName: v.targetName, access: v.share.access,
  recipients: v.recipients.map((r) => ({ email: r.email, displayName: r.displayName })),
  expiresAt: v.share.expiresAt, createdAt: v.share.createdAt, revokedAt: v.share.revokedAt, state: v.state, canUpload: v.share.canUpload,
});

/** 공유 링크 만들기·목록·회수 (FR-26) */
export const shareRoutes = new Hono<AppEnv>()
  .use('/shares', requireUser).use('/shares/*', requireUser)
  .post('/shares', async (c) => {
    const b = await body(c, createShareBody);
    if (!b.ok) return b.res;
    const r = await createShare(c.get('deps'), c.get('user')!, b.data);
    return r.ok ? c.json({ share: toShareDto(r.value) }, 201) : fail(c, r.error);
  })
  .get('/shares', async (c) => c.json({ shares: (await listShares(c.get('deps'), c.get('user')!)).map(toShareDto) }))
  .delete('/shares/:id', async (c) => {
    const r = await revokeShare(c.get('deps'), c.get('user')!, asShareId(c.req.param('id')));
    return r.ok ? c.body(null, 204) : fail(c, r.error);
  });

/** 공유로 보는 항목: 주인의 메모·편집 기록·AI 공급자는 뺀다 */
const guestItem = (i: Item, cats: Category[]): GuestItemDto => {
  const c = cats.find((x) => x.id === i.categoryId);
  return {
    id: i.id, kind: i.kind, title: i.title, fileName: i.fileName, mime: i.mime, size: i.size, summaryShort: i.summaryShort, summaryLong: i.summaryLong,
    docType: i.docType, tags: i.tags, docDate: i.docDate, createdAt: i.createdAt, hasFile: !!i.blobKey, sourceUrl: i.sourceUrl,
    categoryName: c?.name ?? null, categoryColor: c?.color ?? null,
  };
};

/** 요청마다 토큰을 다시 확인한다 (회수·만료가 바로 먹히게) */
async function opened(c: Context<AppEnv>): Promise<{ ok: true; o: OpenedShare } | { ok: false; res: Response }> {
  const r = await resolveShare(c.get('deps'), c.req.param('token') ?? '', c.get('user') ?? null);
  return r.ok ? { ok: true, o: r.value } : { ok: false, res: fail(c, r.error) };
}

/**
 * 공유로 열기 (OpenShare, 로그인 없이도). 토큰이 가리키는 범위만 읽기 전용으로 돌려준다 (설계서 8장).
 * 토큰이 주소에 있으므로 다른 곳으로 새지 않게 Referrer를 막고 캐시하지 않는다.
 */
export const openShareRoutes = new Hono<AppEnv>()
  .use('/s/*', async (c, next) => { await next(); c.header('Referrer-Policy', 'no-referrer'); c.header('Cache-Control', 'no-store'); c.header('X-Robots-Tag', 'noindex'); })
  .get('/s/:token', async (c) => {
    const r = await opened(c);
    if (!r.ok) return r.res;
    const o = r.o;
    const user = c.get('user') ?? null;
    const dto: OpenShareDto = { scope: o.share.scope, title: o.title, ownerName: o.owner.displayName, access: o.share.access, expiresAt: o.share.expiresAt, canUpload: o.share.canUpload, isOwner: user?.id === o.owner.id };
    return c.json({ share: dto });
  })
  .get('/s/:token/items', async (c) => {
    const r = await opened(c);
    if (!r.ok) return r.res;
    const d = c.get('deps');
    const [page, cats] = await Promise.all([listShareItems(d, r.o, { cursor: c.req.query('cursor') ?? null, limit: Number(c.req.query('limit') ?? 30) || 30 }), d.categories.list(r.o.owner.id)]);
    return c.json({ items: page.items.map((i) => guestItem(i, cats)), nextCursor: page.nextCursor });
  })
  .get('/s/:token/items/:id', async (c) => {
    const r = await opened(c);
    if (!r.ok) return r.res;
    const d = c.get('deps');
    const it = await getShareItem(d, r.o, asItemId(c.req.param('id')));
    if (!it) return fail(c, { code: 'not_found' });
    const [chunks, cats] = await Promise.all([d.chunks.listByItem(r.o.owner.id, it.id), d.categories.list(r.o.owner.id)]);
    return c.json({ item: guestItem(it, cats), chunks: chunks.map((x) => ({ id: x.id, ord: x.ord, text: x.text, locator: x.locator })) });
  })
  .get('/s/:token/items/:id/file', async (c) => {
    const r = await opened(c);
    if (!r.ok) return r.res;
    const d = c.get('deps');
    const it = await getShareItem(d, r.o, asItemId(c.req.param('id')));
    const blob = it?.blobKey ? await d.blobs.get(it.blobKey) : null;
    if (!it || !blob) return fail(c, { code: 'not_found' });
    // 회수하면 바로 못 받게 캐시하지 않는다
    return fileResponse(it, blob, { download: c.req.query('download') === '1', cache: 'no-store' });
  })
  .post('/s/:token/inbox', async (c) => {
    const b = await body(c, inboxSendBody);
    if (!b.ok) return b.res;
    const r = await sendToInbox(c.get('deps'), c.req.param('token'), c.get('user') ?? null, b.data);
    return r.ok ? c.json(r.value, 201) : fail(c, r.error);
  })
  .put('/s/:token/inbox/:id/file', async (c) => {
    const size = Number(c.req.header('content-length') ?? NaN);
    const stream = c.req.raw.body;
    if (!Number.isFinite(size) || !stream) return fail(c, { code: 'VALIDATION', params: { field: 'body' } });
    const r = await attachInboxFile(c.get('deps'), c.req.param('token'), c.get('user') ?? null, asItemId(c.req.param('id')), { body: stream, size });
    return r.ok ? c.body(null, 204) : fail(c, r.error);
  })
  .get('/s/:token/items/:id/comments', async (c) => {
    const me = c.get('user') ?? null;
    const r = await listShareComments(c.get('deps'), c.req.param('token'), me, asItemId(c.req.param('id')));
    return r.ok ? c.json({ comments: r.value.map((x) => commentDto(x, me?.id ?? null)) }) : fail(c, r.error);
  })
  .post('/s/:token/items/:id/comments', async (c) => {
    const b = await body(c, commentBody);
    if (!b.ok) return b.res;
    const me = c.get('user') ?? null;
    const r = await addShareComment(c.get('deps'), c.req.param('token'), me, asItemId(c.req.param('id')), b.data);
    return r.ok ? c.json({ comment: commentDto(r.value, me?.id ?? null) }, 201) : fail(c, r.error);
  })
  .get('/s/:token/search', async (c) => {
    const r = await opened(c);
    if (!r.ok) return r.res;
    const q = (c.req.query('q') ?? '').trim();
    if (!q || q.length > 300) return fail(c, { code: 'VALIDATION', params: { field: 'q' } });
    const d = c.get('deps');
    // 링크가 퍼져도 서비스 AI 예산을 지키게 공유 링크마다 10분에 60번
    const now = d.clock.now();
    const lim = await d.rateLimiter.hit(`share-search:${r.o.share.id}`, { windowMs: 10 * 60_000, max: 60, now });
    if (!lim.allowed) return fail(c, { code: 'RATE_LIMITED', params: { retryAfterSec: Math.ceil(lim.retryAfterMs / 1000) } });
    const scope = r.o.share.scope === 'item' ? { itemIds: [asItemId(r.o.share.targetId)] } : { categoryIds: r.o.categoryIds };
    const locale = c.get('user')?.locale ?? r.o.owner.locale;
    const [res, cats] = await Promise.all([searchItems(d, r.o.owner, q, { scope }, locale), d.categories.list(r.o.owner.id)]);
    const results: GuestSearchHitDto[] = res.hits.map((h) => ({ item: guestItem(h.item, cats), evidence: h.evidence }));
    return c.json({ words: res.parsed.words, results });
  });

/** 소유자의 받은 자료함 (FR-27) */
export const inboxRoutes = new Hono<AppEnv>()
  .use('/inbox', requireUser).use('/inbox/*', requireUser)
  .get('/inbox', async (c) => {
    const list = await listInbox(c.get('deps'), c.get('user')!);
    const items: InboxItemDto[] = list.map((v) => ({ item: toItemDto(v.item), guestName: v.entry.guestName, note: v.entry.note, shareTitle: v.shareTitle, filePending: v.entry.filePending, createdAt: v.entry.createdAt }));
    return c.json({ items });
  })
  .post('/inbox/:id/approve', async (c) => {
    const r = await approveInbox(c.get('deps'), c.get('user')!, asItemId(c.req.param('id')));
    if (!r.ok) return fail(c, r.error);
    return c.body(null, 204);
  })
  .post('/inbox/:id/reject', async (c) => {
    const r = await rejectInbox(c.get('deps'), c.get('user')!, asItemId(c.req.param('id')));
    return r.ok ? c.body(null, 204) : fail(c, r.error);
  });
