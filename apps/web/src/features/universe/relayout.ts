import { dequantize } from '@dmi/core';
import type { Layout } from '@dmi/core';
import type { ApiClient } from '../../api/client';
import type { LayoutResult } from './layout';

/** 배치 계산기 포트 (LayoutEngine): Worker 구현과 같은 스레드 구현(테스트·Worker 없는 환경) */
export interface LayoutRunner {
  run(vectors: Float32Array[], previous: (Layout | null)[], onProgress: (p: number) => void, signal?: AbortSignal): Promise<LayoutResult>;
}

export function workerLayoutRunner(make: () => Worker): LayoutRunner {
  return {
    run(vectors, previous, onProgress, signal) {
      const dim = vectors[0]?.length ?? 0;
      const flat = new Float32Array(vectors.length * dim);
      vectors.forEach((v, i) => flat.set(v, i * dim));
      const w = make();
      return new Promise<LayoutResult>((res, rej) => {
        const stop = () => { w.postMessage({ type: 'cancel' }); w.terminate(); rej(new DOMException('cancelled', 'AbortError')); };
        signal?.addEventListener('abort', stop, { once: true });
        w.onmessage = (e: MessageEvent<{ type: 'progress'; p: number } | ({ type: 'done' } & LayoutResult) | { type: 'error'; message: string }>) => {
          const m = e.data;
          if (m.type === 'progress') onProgress(m.p);
          else { signal?.removeEventListener('abort', stop); w.terminate(); if (m.type === 'done') res({ layouts: m.layouts, method: m.method, ms: m.ms }); else rej(new Error(m.message)); }
        };
        w.onerror = (e) => { w.terminate(); rej(new Error(e.message)); };
        w.postMessage({ type: 'run', dim, flat, previous }, [flat.buffer]);
      });
    },
  };
}

export function inlineLayoutRunner(): LayoutRunner {
  return {
    async run(vectors, previous, onProgress, signal) {
      const { computeLayout } = await import('./layout');
      return computeLayout(vectors, previous, { onProgress, cancelled: () => !!signal?.aborted });
    },
  };
}

export type RelayoutPhase = { phase: 'download'; done: number } | { phase: 'compute'; ratio: number } | { phase: 'save'; done: number; total: number };

const b64ToInt8 = (s: string) => { const bin = atob(s); const u = new Int8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = (bin.charCodeAt(i) << 24) >> 24; return u; };

/**
 * 재배치 전체 흐름 (Day 30): 벡터 받기(쪽 단위) → Worker에서 계산 → 1,000개씩 저장.
 * 벡터가 없는 항목(아직 임베딩 전)은 서버가 놓은 자리를 그대로 둔다.
 */
export async function relayoutUniverse(api: ApiClient, runner: LayoutRunner, onPhase: (p: RelayoutPhase) => void, signal?: AbortSignal): Promise<{ saved: number; method: 'umap' | 'pca'; ms: number }> {
  const ids: string[] = [], vecs: Float32Array[] = [], prev: (Layout | null)[] = [];
  // 기준 항목 수는 전체(벡터 없는 항목 포함): 다음 재배치 제안(20% 증가) 계산에 쓴다
  const u = await api.universe({ level: 'universe' });
  let cursor: number | null = 0;
  while (cursor !== null) {
    if (signal?.aborted) throw new DOMException('cancelled', 'AbortError');
    const page = await api.universeVectors({ cursor, limit: 400 });
    for (const it of page.items) { ids.push(it.id); vecs.push(dequantize(b64ToInt8(it.q8))); prev.push(it.layout); }
    onPhase({ phase: 'download', done: ids.length });
    cursor = page.nextCursor;
  }
  if (!ids.length) return { saved: 0, method: 'pca', ms: 0 };
  const r = await runner.run(vecs, prev, (ratio) => onPhase({ phase: 'compute', ratio }), signal);
  let saved = 0;
  for (let i = 0; i < ids.length; i += 1000) {
    const part = ids.slice(i, i + 1000).map((id, k) => ({ id, layout: r.layouts[i + k]! }));
    saved += (await api.saveLayout({ basedOn: u.total, method: r.method, layouts: part })).saved;
    onPhase({ phase: 'save', done: Math.min(ids.length, i + 1000), total: ids.length });
  }
  return { saved, method: r.method, ms: r.ms };
}
