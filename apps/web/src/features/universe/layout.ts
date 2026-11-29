import { UMAP } from 'umap-js';
import { finishLayout, pcaLayout, seededRandom } from '@dmi/core';
import type { Layout } from '@dmi/core';

/**
 * 지식 우주 전체 재배치 (FR-23, P12). 브라우저 Web Worker에서 돈다.
 * - UMAP 3성분, 이전 좌표에서 시작(웜 스타트)하고 끝나면 이전 좌표에 Procrustes로 맞춰 성단이 크게 움직이지 않게
 * - 항목이 적으면(<20) PCA로 대체
 */
export interface LayoutResult { layouts: Layout[]; method: 'umap' | 'pca'; ms: number }
export interface LayoutOptions {
  onProgress?: (ratio: number) => void;
  /** 중간에 그만둘지 (Worker는 메시지로 받는다) */
  cancelled?: () => boolean;
  seed?: number;
}

/** 단위 벡터라 코사인 거리 = 1 - 내적 */
const cosineDistance = (a: number[], b: number[]) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return 1 - s;
};

export const MIN_UMAP = 20;

export async function computeLayout(vectors: Float32Array[], previous: (Layout | null)[], opts: LayoutOptions = {}): Promise<LayoutResult> {
  const t0 = performance.now();
  const n = vectors.length;
  if (n < MIN_UMAP) return { layouts: pcaLayout(vectors, previous), method: 'pca', ms: performance.now() - t0 };
  const nNeighbors = Math.max(5, Math.min(15, Math.round(Math.sqrt(n))));
  const warm = previous.filter(Boolean).length / n;
  const umap = new UMAP({
    nComponents: 3, nNeighbors, minDist: 0.25, spread: 1.2,
    // 이전 배치가 대부분 있으면 덜 돌리고 천천히 (흔들림을 줄인다)
    nEpochs: warm > 0.6 ? 200 : n > 3000 ? 250 : 400,
    learningRate: warm > 0.6 ? 0.5 : 1,
    random: seededRandom(opts.seed ?? 42),
    distanceFn: cosineDistance,
  });
  const X = vectors.map((v) => Array.from(v));
  const epochs = umap.initializeFit(X);
  warmStart(umap as unknown as Internals, previous);
  for (let e = 0; e < epochs; e++) {
    umap.step();
    if (e % 10 === 0) {
      opts.onProgress?.(e / epochs);
      // 메시지(취소)를 받을 틈을 준다
      await new Promise((r) => setTimeout(r, 0));
      if (opts.cancelled?.()) throw new DOMException('cancelled', 'AbortError');
    }
  }
  opts.onProgress?.(1);
  return { layouts: finishLayout(umap.getEmbedding(), previous), method: 'umap', ms: performance.now() - t0 };
}

interface Internals { embedding: number[][]; knnIndices?: number[][] }

/**
 * 웜 스타트: 이전 좌표가 있으면 그 자리(UMAP 좌표 범위 ±10에 맞춰)에서,
 * 없으면 이웃(kNN) 중 자리가 있는 것들의 평균 근처에서 시작한다.
 */
function warmStart(u: Internals, previous: (Layout | null)[]) {
  const emb = u.embedding;
  if (!emb.length || !previous.some(Boolean)) return;
  const k = 10 / 100;
  for (let i = 0; i < emb.length; i++) {
    const p = previous[i];
    if (p) { emb[i]![0] = p.x * k; emb[i]![1] = p.y * k; emb[i]![2] = p.z * k; }
  }
  for (let i = 0; i < emb.length; i++) {
    if (previous[i]) continue;
    const nb = (u.knnIndices?.[i] ?? []).filter((j) => j !== i && j >= 0 && previous[j]);
    if (!nb.length) continue;
    for (let d = 0; d < 3; d++) {
      const key = (['x', 'y', 'z'] as const)[d]!;
      emb[i]![d] = (nb.reduce((s, j) => s + previous[j]![key], 0) / nb.length) * k + (emb[i]![d]! * 0.05);
    }
  }
}
