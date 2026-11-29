import type { Item, Job } from '../domain/types';
import { asChunkId, asJobId } from '../domain/types';
import type { Clock, Hasher } from '../ports/system';
import type { BlobStorage, ChunkRepository, ItemRepository, JobQueue } from '../ports/storage';
import type { KeywordIndex } from '../ports/search';
import type { PageFetcher, VideoFetcher } from '../ports/io';
import { captionBlocks, watchUrl, youtubeId } from '../policy/youtube';
import { chunkBlocks } from '../search/chunker';
import { LIMITS } from '../policy/limits';

export interface UrlDeps {
  items: ItemRepository;
  chunks: ChunkRepository;
  keywordIndex: KeywordIndex;
  blobs: BlobStorage;
  jobs: JobQueue;
  pages: PageFetcher;
  /** 없으면 유튜브도 보통 페이지처럼 */
  videos?: VideoFetcher;
  hasher: Hasher;
  clock: Clock;
}

/** 안전한 주소만: http·https, 기본 포트, 내부망·사설 IP·로컬 이름 거절 (SSRF 방어) */
export function checkPublicUrl(raw: string): { ok: true; url: URL } | { ok: false; reason: 'SCHEME' | 'PORT' | 'PRIVATE_HOST' | 'INVALID' } {
  let u: URL;
  try { u = new URL(raw); } catch { return { ok: false, reason: 'INVALID' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, reason: 'SCHEME' };
  if (u.username || u.password) return { ok: false, reason: 'INVALID' };
  if (u.port && !['80', '443'].includes(u.port)) return { ok: false, reason: 'PORT' };
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/gu, '').replace(/\.$/u, '');
  if (!h.includes('.') && !h.includes(':')) return { ok: false, reason: 'PRIVATE_HOST' };
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain)$/u.test(h)) return { ok: false, reason: 'PRIVATE_HOST' };
  if (isPrivateIp(h)) return { ok: false, reason: 'PRIVATE_HOST' };
  return { ok: true, url: u };
}

export function isPrivateIp(h: string): boolean {
  // IPv4 (10진수 점 표기만 허용, 8·16진수 같은 이상한 표기는 거절)
  if (/^[\d.]+$/u.test(h)) {
    const p = h.split('.').map(Number);
    if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return true;
    const [a, b] = p as [number, number, number, number];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224 || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  if (h.includes(':')) {
    const v = h.toLowerCase();
    if (v === '::' || v === '::1') return true;
    if (/^(fc|fd)/u.test(v) || /^fe[89ab]/u.test(v)) return true;
    // IPv4 대응 주소(::ffff:…)와 옛 호환 주소는 정상 용도가 거의 없어 막는다
    if (v.startsWith('::ffff:') || /^::[\d.]+$/u.test(v) || v.startsWith('64:ff9b:')) return true;
    return false;
  }
  return /^0x|^0\d/u.test(h);
}

export const pageKey = (userId: string, sha: string) => `page/${userId}/${sha}`;

/**
 * URL 항목 처리 (FR-01·09): 페이지를 받아 본문을 조각으로, 사본(HTML)은 KV에. 실패하면 링크만 남긴다.
 * 끝나면 임베딩·분류 작업이 이어진다.
 */
export async function processUrlJob(d: UrlDeps, job: Job): Promise<'done' | 'link-only'> {
  const item = job.itemId ? await d.items.get(job.userId, job.itemId) : null;
  if (!item || !item.sourceUrl) { await d.jobs.complete(job.id, job.version); return 'link-only'; }
  const now = d.clock.now();
  const finishLinkOnly = async () => {
    await d.items.update(item.userId, item.id, { status: 'ready', updatedAt: now });
    await d.jobs.complete(job.id, job.version);
    return 'link-only' as const;
  };
  const check = checkPublicUrl(item.sourceUrl);
  if (!check.ok) return finishLinkOnly();
  const vid = youtubeId(item.sourceUrl);
  if (vid && d.videos) return processYoutube(d, job, item, vid);
  let page;
  try {
    page = await d.pages.fetchPage(check.url.toString());
  } catch {
    return finishLinkOnly();
  }
  const blocks = page.text.split(/\n{2,}/u).map((t) => t.trim()).filter((t) => t.length > 1);
  let section: string | undefined;
  const located = blocks.map((t) => {
    if (t.startsWith('#')) section = t.replace(/^#+\s*/u, '').slice(0, 200);
    return { text: t, locator: section ? { section } : {} };
  });
  const drafts = chunkBlocks(located).slice(0, LIMITS.chunksPerRequest);
  const chunks = drafts.map((c) => ({ id: asChunkId(`${item.id}:${c.ord}`), itemId: item.id, userId: item.userId, ord: c.ord, text: c.text, locator: c.locator }));
  if (chunks.length) {
    await d.chunks.insertMany(chunks);
    await d.keywordIndex.index(item.userId, chunks.map((c) => ({ id: c.id, itemId: item.id, text: c.text })));
  }
  let blobKey: string | null = null;
  if (page.html) {
    const bytes = new TextEncoder().encode(page.html);
    if (bytes.length <= 2 * 1024 * 1024) {
      blobKey = pageKey(item.userId, await d.hasher.sha256Hex(page.finalUrl));
      await d.blobs.put(blobKey, bytes, { mime: 'text/html; charset=utf-8', size: bytes.length });
    }
  }
  const patch: Partial<Item> = { status: chunks.length ? 'processing' : 'ready', textLength: page.text.length, updatedAt: now, blobKey, mime: page.mime };
  if (page.title && !item.userEdited.title) patch.title = page.title.slice(0, 200);
  await d.items.update(item.userId, item.id, patch);
  if (chunks.length) {
    for (const kind of ['embed', 'classify'] as const) {
      await d.jobs.enqueue({ id: asJobId(`${item.id}:${kind}:0`), userId: item.userId, itemId: item.id, kind, status: 'queued', attempts: 0, runAfter: now, leaseUntil: null, leasedBy: null, payload: {}, error: null, version: 0, createdAt: now });
    }
  }
  await d.jobs.complete(job.id, job.version);
  return 'done';
}

/**
 * 유튜브 (FR-04, Day 55): 자막이 있으면 "자막 03:12" 같은 위치가 붙은 조각으로, 없으면 제목·설명만.
 * 자막을 못 받는 것은 실패가 아니다 (비공식 경로). 제목도 못 받으면 링크만 남긴다.
 */
async function processYoutube(d: UrlDeps, job: Job, item: Item, id: string): Promise<'done' | 'link-only'> {
  const now = d.clock.now();
  let info;
  try {
    info = await d.videos!.youtube(id, ['ko', 'en']);
  } catch {
    await d.items.update(item.userId, item.id, { kind: 'video', status: 'ready', updatedAt: now });
    await d.jobs.complete(job.id, job.version);
    return 'link-only';
  }
  const head = [info.title, info.author && `${info.author}`, info.description].filter(Boolean).join('\n\n');
  const blocks = [
    ...(head ? [{ text: head, locator: { section: info.author || 'YouTube' } }] : []),
    ...(info.captions?.length ? captionBlocks(info.captions) : []),
  ];
  const drafts = chunkBlocks(blocks).slice(0, LIMITS.chunksPerRequest);
  const chunks = drafts.map((c) => ({ id: asChunkId(`${item.id}:${c.ord}`), itemId: item.id, userId: item.userId, ord: c.ord, text: c.text, locator: c.locator }));
  if (chunks.length) {
    await d.chunks.insertMany(chunks);
    await d.keywordIndex.index(item.userId, chunks.map((c) => ({ id: c.id, itemId: item.id, text: c.text })));
  }
  const textLength = blocks.reduce((s, b) => s + b.text.length, 0);
  const patch: Partial<Item> = { kind: 'video', mime: 'video/youtube', sourceUrl: watchUrl(id), status: chunks.length ? 'processing' : 'ready', textLength, updatedAt: now };
  if (info.title && !item.userEdited.title) patch.title = info.title.slice(0, 200);
  await d.items.update(item.userId, item.id, patch);
  if (chunks.length) {
    for (const kind of ['embed', 'classify'] as const) {
      await d.jobs.enqueue({ id: asJobId(`${item.id}:${kind}:0`), userId: item.userId, itemId: item.id, kind, status: 'queued', attempts: 0, runAfter: now, leaseUntil: null, leasedBy: null, payload: {}, error: null, version: 0, createdAt: now });
    }
  }
  await d.jobs.complete(job.id, job.version);
  return 'done';
}
