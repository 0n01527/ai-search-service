import type { Chunk, Item, ItemId, ItemKind, Locator, User } from '../domain/types';
import { asChunkId, asItemId, asJobId } from '../domain/types';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import { utcDay } from '../domain/util';
import type { Clock, IdGenerator } from '../ports/system';
import type { BlobStorage, ChunkRepository, DailyCounters, ItemRepository, JobQueue } from '../ports/storage';
import type { KeywordIndex } from '../ports/search';
import type { QuotaPolicy } from '../policy/quota';

export interface IngestDeps {
  items: ItemRepository;
  chunks: ChunkRepository;
  keywordIndex: KeywordIndex;
  blobs: BlobStorage;
  jobs: JobQueue;
  counters: DailyCounters;
  quota: QuotaPolicy;
  ids: IdGenerator;
  clock: Clock;
}

export interface ItemMeta {
  fileName: string;
  mime: string;
  size: number;
  sha256: string;
  kind: ItemKind;
  title?: string;
  sourceUrl?: string | null;
  textLength: number;
  docDate?: string | null;
  /** 추출을 브라우저가 못 했으면 러너가 다시 시도한다 (HWP 등) */
  needsExtraction?: boolean;
  /** 조각 전체 수. 첫 요청에 다 못 보내면 나머지가 다 올 때까지 임베딩·분류를 미룬다 */
  chunkCount?: number;
}
export interface ChunkInput {
  text: string;
  locator: Locator;
}

export const blobKey = (userId: string, sha256: string) => `blob/${userId}/${sha256}`;
const chunkId = (itemId: ItemId, ord: number) => asChunkId(`${itemId}:${ord}`);

export async function precheck(d: Pick<IngestDeps, 'items' | 'counters' | 'quota' | 'clock'>, user: User, a: { sha256: string; size: number; storeOriginal: boolean }) {
  const dup = await d.items.findBySha(user.id, a.sha256);
  if (dup) return { duplicate: dup, error: null };
  const used = await d.items.stats(user.id);
  const today = await d.counters.get(utcDay(d.clock.now()), '*');
  return { duplicate: null, error: d.quota.checkUpload({ role: user.role, usedBytes: used.bytes, size: a.size, uploadsToday: today.uploads, storeOriginal: a.storeOriginal }) };
}

/**
 * 항목 만들기 (FR-05·06·13). 같은 sha256이면 기존 항목을 돌려주고 다시 처리하지 않는다.
 * 조각은 곧바로 키워드 색인에 들어가 AI 처리 전에도 검색된다. 임베딩·분류는 작업으로 따라온다.
 */
/** 복원(Day 49)할 때 내보낸 메타데이터. AI가 만든 것이 있으면 다시 분류하지 않는다 */
export interface RestoredMeta {
  title: string;
  summaryShort: string;
  summaryLong: string;
  docType: string;
  categoryId: Item['categoryId'];
  tags: string[];
  docDate: string | null;
  entities: string[];
  memo: string;
  userEdited: Item['userEdited'];
  aiProvider: Item['aiProvider'];
  createdAt: number;
}
export const hasAiMeta = (r: Pick<RestoredMeta, 'summaryShort' | 'aiProvider'>) => r.aiProvider !== null || r.summaryShort.trim() !== '';

export async function createItem(d: IngestDeps, user: User, a: { meta: ItemMeta; chunks: ChunkInput[]; storeOriginal: boolean; restored?: RestoredMeta }): Promise<Result<{ item: Item; duplicate: boolean; needsFile: boolean }>> {
  const pre = await precheck(d, user, { sha256: a.meta.sha256, size: a.meta.size, storeOriginal: a.storeOriginal });
  if (pre.duplicate) {
    // 휴지통에 있던 같은 파일이면 되살린다
    if (pre.duplicate.trashedAt !== null) await d.items.update(user.id, pre.duplicate.id, { trashedAt: null, updatedAt: d.clock.now() });
    // 다시 분류·임베딩하지 않았으니 아낀 호출로 센다 (사용량 화면)
    await d.counters.add(utcDay(d.clock.now()), user.id, { dupSaves: 1 });
    return ok({ item: { ...pre.duplicate, trashedAt: null }, duplicate: true, needsFile: false });
  }
  if (pre.error) return err(pre.error.code, pre.error.params);
  const tooMany = d.quota.checkChunks(a.chunks.length);
  if (tooMany) return err(tooMany.code, tooMany.params);

  const now = d.clock.now();
  const id = asItemId(d.ids.next());
  const item: Item = {
    id, userId: user.id, kind: a.meta.kind, title: (a.meta.title ?? '').trim() || a.meta.fileName, fileName: a.meta.fileName, mime: a.meta.mime, size: a.meta.size, sha256: a.meta.sha256,
    blobKey: a.storeOriginal ? blobKey(user.id, a.meta.sha256) : null, sourceUrl: a.meta.sourceUrl ?? null,
    status: a.meta.needsExtraction ? 'awaiting_extract' : 'processing',
    summaryShort: '', summaryLong: '', docType: '', categoryId: null, tags: [], docDate: a.meta.docDate ?? null, entities: [], memo: '', userEdited: {}, aiProvider: null,
    textLength: a.meta.textLength, layout: null, createdAt: now, updatedAt: now, trashedAt: null,
  };
  const r = a.restored;
  const skipAi = !!r && hasAiMeta(r) && !a.meta.needsExtraction;
  if (r) {
    Object.assign(item, {
      title: r.title.trim().slice(0, 200) || item.title, summaryShort: r.summaryShort, summaryLong: r.summaryLong, docType: r.docType, categoryId: r.categoryId,
      tags: r.tags.slice(0, 12), docDate: r.docDate, entities: r.entities.slice(0, 20), memo: r.memo.slice(0, 5000), userEdited: { ...r.userEdited }, aiProvider: r.aiProvider,
      // 원래 순서를 지키되 미래 시각은 받지 않는다
      createdAt: Math.min(Math.max(0, r.createdAt), now),
    });
    if (skipAi) item.status = 'ready';
  }
  await d.items.create(item);
  await saveChunks(d, user, id, a.chunks, 0);
  const job = (kind: 'embed' | 'classify' | 'extract' | 'fetch', k: number) => d.jobs.enqueue({ id: asJobId(`${id}:${kind}:${k}`), userId: user.id, itemId: id, kind, status: 'queued', attempts: 0, runAfter: now, leaseUntil: null, leasedBy: null, payload: {}, error: null, version: 0, createdAt: now });
  const waitingForMore = (a.meta.chunkCount ?? 0) > a.chunks.length;
  // 링크(유튜브는 처음부터 video로 올 수 있다)는 서버가 받고, 나머지는 러너가 읽는다
  if (a.meta.needsExtraction) await job(a.meta.kind === 'url' || (a.meta.kind === 'video' && a.meta.sourceUrl) ? 'fetch' : 'extract', 0);
  else if (!waitingForMore) {
    await job('embed', 0);
    if (!skipAi) await job('classify', 0);
  }
  const day = utcDay(now);
  await d.counters.add(day, '*', { uploads: 1 });
  await d.counters.add(day, user.id, { uploads: 1 });
  return ok({ item, duplicate: false, needsFile: a.storeOriginal });
}

async function saveChunks(d: Pick<IngestDeps, 'chunks' | 'keywordIndex'>, user: User, itemId: ItemId, input: ChunkInput[], start: number) {
  const cs: Chunk[] = input.map((c, k) => ({ id: chunkId(itemId, start + k), itemId, userId: user.id, ord: start + k, text: c.text, locator: c.locator }));
  if (!cs.length) return;
  await d.chunks.insertMany(cs);
  await d.keywordIndex.index(user.id, cs.map((c) => ({ id: c.id, itemId, text: c.text })));
}

/** 200개가 넘는 긴 문서의 나머지 조각 */
export async function appendChunks(d: IngestDeps, user: User, itemId: ItemId, a: { start: number; chunks: ChunkInput[]; total?: number }): Promise<Result<{ count: number; complete: boolean }>> {
  const item = await d.items.get(user.id, itemId);
  if (!item) return err('not_found');
  const tooMany = d.quota.checkChunks(a.chunks.length);
  if (tooMany) return err(tooMany.code, tooMany.params);
  if (a.start < 0 || a.start > 100_000) return err('VALIDATION', { field: 'start' });
  await saveChunks(d, user, itemId, a.chunks, a.start);
  // 마지막 묶음이 오면 임베딩·분류를 시작한다
  const complete = a.total !== undefined && a.start + a.chunks.length >= a.total && !item.status.startsWith('awaiting');
  if (complete) {
    const now = d.clock.now();
    // 복원한 항목(이미 정리됨)은 임베딩만
    for (const kind of item.status === 'ready' ? (['embed'] as const) : (['embed', 'classify'] as const)) {
      if (await d.jobs.get(asJobId(`${itemId}:${kind}:0`))) continue;
      await d.jobs.enqueue({ id: asJobId(`${itemId}:${kind}:0`), userId: user.id, itemId, kind, status: 'queued', attempts: 0, runAfter: now, leaseUntil: null, leasedBy: null, payload: {}, error: null, version: 0, createdAt: now });
    }
  }
  return ok({ count: a.chunks.length, complete });
}

/** 원본 파일을 붙인다. 본문은 스트림으로 바로 저장소에 (Worker 메모리·CPU 절약) */
export async function attachFile(d: IngestDeps, user: User, itemId: ItemId, a: { body: ReadableStream<Uint8Array> | Uint8Array; size: number; mime: string }): Promise<Result<{ blobKey: string }>> {
  const item = await d.items.get(user.id, itemId);
  if (!item || !item.blobKey) return err('not_found');
  if (a.size !== item.size) return err('VALIDATION', { field: 'size' });
  const q = d.quota.checkUpload({ role: user.role, usedBytes: 0, size: a.size, uploadsToday: 0, storeOriginal: true });
  if (q?.code === 'FILE_TOO_LARGE') return err(q.code, q.params);
  await d.blobs.put(item.blobKey, a.body, { mime: item.mime, size: a.size });
  await d.counters.add(utcDay(d.clock.now()), '*', { kvWrites: 1 });
  return ok({ blobKey: item.blobKey });
}
