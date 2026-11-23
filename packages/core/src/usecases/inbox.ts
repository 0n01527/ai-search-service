import type { Item, ItemId, User } from '../domain/types';
import { asItemId, asJobId } from '../domain/types';
import { utcDay } from '../domain/util';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import type { InboxEntry, InboxRepository, RateLimiter } from '../ports/storage';
import { blobKey } from './ingest';
import type { ChunkInput, IngestDeps, ItemMeta } from './ingest';
import { resolveShare } from './share';
import type { ShareDeps } from './share';
import { deleteItemForever } from './edit';
import type { EditDeps } from './edit';

/**
 * 받은 자료함 (FR-27, Day 44). "받은 사람이 자료를 보낼 수 있게" 켠 카테고리 공유 링크로 게스트가 자료를 보낸다.
 * - 소유자 계정에 status 'inbox'로 들어가고, 승인 전에는 검색·우주·라이브러리에 나오지 않으며 AI도 부르지 않는다
 * - 승인하면 그때 임베딩·분류(또는 추출)를 시작, 거절하면 원본·조각까지 지운다
 */
export const INBOX = {
  /** 게스트가 올릴 수 있는 파일 크기 */
  maxBytes: 10 * 1024 * 1024,
  /** 공유 링크 하나에 하루 몇 건 */
  perShareDaily: 20,
  maxChunks: 200,
  nameMax: 40,
  noteMax: 200,
};

export type InboxDeps = IngestDeps & Pick<ShareDeps, 'shares' | 'users' | 'categories'> & EditDeps & { inbox: InboxRepository; rateLimiter: RateLimiter };

/** 게스트가 자료 보내기: POST /api/s/:token/inbox */
export async function sendToInbox(d: InboxDeps, token: string, viewer: User | null, a: { meta: ItemMeta; chunks: ChunkInput[]; storeOriginal: boolean; guestName: string; note?: string }): Promise<Result<{ itemId: ItemId | null; needsFile: boolean }>> {
  const r = await resolveShare(d, token, viewer);
  if (!r.ok) return r;
  const o = r.value;
  if (!o.share.canUpload || o.share.scope !== 'category') return err('INBOX_CLOSED');
  const name = a.guestName.trim().slice(0, INBOX.nameMax);
  if (!name) return err('VALIDATION', { field: 'guestName' });
  if (a.meta.size > INBOX.maxBytes) return err('FILE_TOO_LARGE', { maxMB: INBOX.maxBytes / 1024 / 1024 });
  if (a.chunks.length > INBOX.maxChunks) return err('TOO_MANY_CHUNKS', { max: INBOX.maxChunks });
  const now = d.clock.now();
  const lim = await d.rateLimiter.hit(`inbox:${o.share.id}`, { windowMs: 86_400_000, max: INBOX.perShareDaily, now });
  if (!lim.allowed) return err('INBOX_DAILY_LIMIT', { limit: INBOX.perShareDaily });
  const owner = o.owner;
  // 이미 가진 파일이면 새로 만들지 않는다 (있는지 없는지는 알려 주지 않는다)
  const dup = await d.items.findBySha(owner.id, a.meta.sha256);
  if (dup) return ok({ itemId: null, needsFile: false });
  const stats = await d.items.stats(owner.id);
  const q = d.quota.checkUpload({ role: owner.role, usedBytes: stats.bytes, size: a.meta.size, uploadsToday: (await d.counters.get(utcDay(now), owner.id)).uploads, storeOriginal: a.storeOriginal });
  if (q) return err(q.code === 'FILE_TOO_LARGE' ? q.code : 'INBOX_FULL');
  const id = asItemId(d.ids.next());
  const item: Item = {
    id, userId: owner.id, kind: a.meta.kind, title: (a.meta.title ?? '').trim() || a.meta.fileName, fileName: a.meta.fileName, mime: a.meta.mime, size: a.meta.size, sha256: a.meta.sha256,
    blobKey: a.storeOriginal ? blobKey(owner.id, a.meta.sha256) : null, sourceUrl: null, status: 'inbox',
    summaryShort: '', summaryLong: '', docType: '', categoryId: o.categoryIds[0] ?? null, tags: [], docDate: a.meta.docDate ?? null, entities: [], memo: '',
    // 게스트가 고른 곳(공유 카테고리)에 둔다: 재분류가 옮기지 않게
    userEdited: { category: true }, aiProvider: null, textLength: a.meta.textLength, layout: null, createdAt: now, updatedAt: now, trashedAt: null,
  };
  await d.items.create(item);
  const cs = a.chunks.map((c, k) => ({ id: `${id}:${k}` as never, itemId: id, userId: owner.id, ord: k, text: c.text, locator: c.locator }));
  if (cs.length) {
    await d.chunks.insertMany(cs);
    await d.keywordIndex.index(owner.id, cs.map((c) => ({ id: c.id, itemId: id, text: c.text })));
  }
  await d.inbox.add({ itemId: id, userId: owner.id, shareId: o.share.id, guestName: name, note: (a.note ?? '').trim().slice(0, INBOX.noteMax), needsExtraction: !!a.meta.needsExtraction, filePending: a.storeOriginal, createdAt: now });
  await d.counters.add(utcDay(now), owner.id, { uploads: 1 });
  await d.counters.add(utcDay(now), '*', { uploads: 1 });
  return ok({ itemId: id, needsFile: a.storeOriginal });
}

/** 게스트가 보낸 자료의 원본: 그 공유로 보낸, 아직 원본이 없는 항목에만 */
export async function attachInboxFile(d: InboxDeps, token: string, viewer: User | null, itemId: ItemId, a: { body: ReadableStream<Uint8Array> | Uint8Array; size: number }): Promise<Result<true>> {
  const r = await resolveShare(d, token, viewer);
  if (!r.ok) return r;
  const e = await d.inbox.get(r.value.owner.id, itemId);
  const it = await d.items.get(r.value.owner.id, itemId);
  if (!e || !it || e.shareId !== r.value.share.id || !e.filePending || !it.blobKey || it.status !== 'inbox') return err('not_found');
  if (a.size !== it.size || a.size > INBOX.maxBytes) return err('VALIDATION', { field: 'size' });
  await d.blobs.put(it.blobKey, a.body, { mime: it.mime, size: a.size });
  await d.inbox.setFilePending(it.userId, it.id, false);
  await d.counters.add(utcDay(d.clock.now()), '*', { kvWrites: 1 });
  return ok(true);
}

export interface InboxView { item: Item; entry: InboxEntry; shareTitle: string | null }

export async function listInbox(d: Pick<InboxDeps, 'inbox' | 'items' | 'shares' | 'categories'>, user: User): Promise<InboxView[]> {
  const entries = await d.inbox.list(user.id);
  const items = new Map((await d.items.getMany(user.id, entries.map((e) => e.itemId))).map((i) => [i.id as string, i]));
  const cats = await d.categories.list(user.id);
  const out: InboxView[] = [];
  for (const e of entries) {
    const it = items.get(e.itemId);
    if (!it) continue;
    const s = await d.shares.get(user.id, e.shareId);
    out.push({ item: it, entry: e, shareTitle: s ? (cats.find((c) => c.id === s.targetId)?.name ?? null) : null });
  }
  return out;
}

/** 승인: 그때부터 보통 자료처럼 처리 (추출이 필요하면 추출부터) */
export async function approveInbox(d: InboxDeps, user: User, itemId: ItemId): Promise<Result<true>> {
  const e = await d.inbox.get(user.id, itemId);
  const it = await d.items.get(user.id, itemId);
  if (!e || !it || it.status !== 'inbox') return err('not_found');
  if (e.filePending && e.needsExtraction) return err('INBOX_FILE_MISSING');
  const now = d.clock.now();
  await d.items.update(user.id, itemId, { status: e.needsExtraction ? 'awaiting_extract' : 'processing', blobKey: e.filePending ? null : it.blobKey, updatedAt: now });
  const job = (kind: 'embed' | 'classify' | 'extract') => d.jobs.enqueue({ id: asJobId(`${itemId}:${kind}:0`), userId: user.id, itemId, kind, status: 'queued', attempts: 0, runAfter: now, leaseUntil: null, leasedBy: null, payload: {}, error: null, version: 0, createdAt: now });
  if (e.needsExtraction) await job('extract');
  else { await job('embed'); await job('classify'); }
  await d.inbox.remove(user.id, itemId);
  return ok(true);
}

/** 거절: 원본·조각·색인까지 모두 지운다 */
export async function rejectInbox(d: InboxDeps, user: User, itemId: ItemId): Promise<Result<true>> {
  const it = await d.items.get(user.id, itemId);
  if (!it || it.status !== 'inbox' || !(await d.inbox.get(user.id, itemId))) return err('not_found');
  await deleteItemForever(d, it);
  await d.inbox.remove(user.id, itemId);
  return ok(true);
}
