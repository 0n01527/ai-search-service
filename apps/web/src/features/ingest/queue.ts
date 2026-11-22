import { chunkBlocks, LIMITS } from '@dmi/core';
import type { ApiClient } from '../../api/client';
import { ApiError } from '../../api/client';
import type { Extractors } from './extract';
import { readBytes, sha256Hex } from './extract';
import { isUrl, kindOf, looksLikeKakao } from './kinds';

/** 처리 단계: 브라우저에서 읽기 → 서버가 분류 → 검색용 변환 → 우주 배치 → 완료 */
export type Stage = 'waiting' | 'read' | 'classify' | 'embed' | 'layout' | 'done' | 'error' | 'awaiting';
export interface Task {
  key: string;
  name: string;
  size: number;
  stage: Stage;
  itemId?: string;
  duplicate?: boolean;
  error?: ApiError;
}
export type Source = { type: 'file'; file: File } | { type: 'text'; text: string; title?: string } | { type: 'url'; url: string };

export const MAX_WAITING = 50;
const CONCURRENCY = 2;

/** 드롭한 것들을 차례로 처리하는 대기열. 화면은 subscribe로 상태를 받는다 */
export class IngestQueue {
  private tasks: Task[] = [];
  private sources = new Map<string, Source>();
  private running = 0;
  private listeners = new Set<() => void>();
  private seq = 0;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private api: ApiClient, private extractors: Extractors, private onItemChange: () => void = () => {}) {}

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  snapshot = () => this.tasks;
  private emit() { this.tasks = [...this.tasks]; this.listeners.forEach((f) => f()); }
  private patch(key: string, p: Partial<Task>) {
    this.tasks = this.tasks.map((t) => (t.key === key ? { ...t, ...p } : t));
    this.listeners.forEach((f) => f());
  }

  /** 받은 개수를 돌려준다. 대기열이 넘치면 나머지는 거절 */
  add(sources: Source[]): { accepted: number; rejected: number } {
    const waiting = this.tasks.filter((t) => t.stage === 'waiting').length;
    const room = Math.max(0, MAX_WAITING - waiting);
    const take = sources.slice(0, room);
    for (const s of take) {
      const key = `t${++this.seq}`;
      const name = s.type === 'file' ? s.file.name : s.type === 'url' ? s.url : (s.title ?? s.text.split('\n')[0]!.slice(0, 40));
      const size = s.type === 'file' ? s.file.size : s.type === 'url' ? s.url.length : new Blob([s.text]).size;
      this.tasks.unshift({ key, name, size, stage: 'waiting' });
      this.sources.set(key, s);
    }
    this.emit();
    this.pump();
    return { accepted: take.length, rejected: sources.length - take.length };
  }

  dismiss(key: string) {
    clearTimeout(this.timers.get(key));
    this.tasks = this.tasks.filter((t) => t.key !== key);
    this.emit();
  }

  private pump() {
    while (this.running < CONCURRENCY) {
      const next = [...this.tasks].reverse().find((t) => t.stage === 'waiting');
      if (!next) return;
      this.running++;
      this.patch(next.key, { stage: 'read' });
      void this.process(next.key).finally(() => { this.running--; this.sources.delete(next.key); this.pump(); });
    }
  }

  private async process(key: string) {
    const src = this.sources.get(key)!;
    try {
      const prepared = await this.prepare(src);
      const pre = await this.api.items.precheck({ sha256: prepared.meta.sha256, size: prepared.meta.size, storeOriginal: prepared.storeOriginal });
      if (pre.duplicate) {
        this.patch(key, { itemId: pre.duplicate.id, duplicate: true, stage: 'done' });
        return;
      }
      if (pre.error) throw new ApiError(pre.error.code, pre.error.params ?? {});
      const first = prepared.chunks.slice(0, LIMITS.chunksPerRequest);
      const r = await this.api.items.create({ meta: prepared.meta, chunks: first, storeOriginal: prepared.storeOriginal });
      for (let start = first.length; start < prepared.chunks.length; start += LIMITS.chunksPerRequest) {
        await this.api.items.appendChunks(r.item.id, start, prepared.chunks.slice(start, start + LIMITS.chunksPerRequest));
      }
      if (r.needsFile && src.type === 'file') await this.api.items.uploadFile(r.item.id, src.file);
      this.onItemChange();
      this.patch(key, { itemId: r.item.id, duplicate: r.duplicate, stage: r.duplicate ? 'done' : stageOf(r.item.status) });
      if (!r.duplicate) this.poll(key, r.item.id, 3000);
    } catch (e) {
      if (!(e instanceof ApiError)) console.error('[ingest]', e);
      this.patch(key, { stage: 'error', error: e instanceof ApiError ? e : new ApiError('INTERNAL') });
    }
  }

  /** 3초에서 시작해 1.5배씩, 최대 30초 간격으로 상태를 본다 */
  private poll(key: string, id: string, wait: number) {
    this.timers.set(key, setTimeout(async () => {
      try {
        const it = await this.api.items.get(id);
        const stage = stageOf(it.status);
        this.patch(key, { stage });
        if (stage === 'done') { this.onItemChange(); return; }
      } catch { /* 잠깐 실패해도 계속 본다 */ }
      if (this.tasks.some((t) => t.key === key)) this.poll(key, id, Math.min(wait * 1.5, 30_000));
    }, wait));
  }

  private async prepare(src: Source) {
    if (src.type === 'url') {
      const url = src.url.trim();
      return { meta: { fileName: url.slice(0, 255), mime: 'text/uri-list', size: url.length, sha256: await sha256Hex(url), kind: 'url' as const, title: url.slice(0, 200), sourceUrl: url, textLength: 0, needsExtraction: true }, chunks: [], storeOriginal: false };
    }
    if (src.type === 'text') {
      const text = src.text.trim();
      const kind = looksLikeKakao(text) ? ('chat' as const) : ('text' as const);
      const blocks = text.split(/\n\s*\n/u).map((t) => ({ text: t, locator: {} }));
      const chunks = chunkBlocks(blocks).map((c) => ({ text: c.text, locator: c.locator }));
      const title = src.title ?? text.split('\n')[0]!.slice(0, 60);
      return { meta: { fileName: `${title || 'memo'}.txt`.slice(0, 255), mime: 'text/plain', size: new Blob([text]).size, sha256: await sha256Hex(text), kind, title, textLength: text.length }, chunks, storeOriginal: false };
    }
    const f = src.file;
    const bytes = await readBytes(f);
    const [sha, ex] = await Promise.all([sha256Hex(bytes), this.extractors.extract(bytes, f.name, f.type)]);
    const chunks = chunkBlocks(ex.blocks).map((c) => ({ text: c.text, locator: c.locator }));
    let kind = kindOf(f.name, f.type);
    if (kind === 'text' && looksLikeKakao(ex.blocks[0]?.text ?? '')) kind = 'chat';
    const textLength = ex.blocks.reduce((s, b) => s + b.text.length, 0);
    return {
      meta: { fileName: f.name.slice(0, 255) || 'file', mime: f.type || 'application/octet-stream', size: f.size, sha256: sha, kind, title: ex.title, textLength, docDate: ex.docDate ?? null, needsExtraction: ex.needsExtraction || chunks.length === 0 || undefined },
      chunks,
      storeOriginal: true,
    };
  }
}

export function stageOf(status: string): Stage {
  if (status === 'ready') return 'done';
  if (status === 'failed') return 'error';
  if (status.startsWith('awaiting')) return 'awaiting';
  return 'classify';
}

export function sourcesFromDataTransfer(dt: DataTransfer): Source[] {
  const files = Array.from(dt.files);
  if (files.length) return files.map((file) => ({ type: 'file', file }));
  const text = dt.getData('text/uri-list') || dt.getData('text/plain');
  if (!text.trim()) return [];
  return [isUrl(text) ? { type: 'url', url: text.trim() } : { type: 'text', text }];
}
