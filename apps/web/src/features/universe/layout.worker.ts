/// <reference lib="webworker" />
import type { Layout } from '@dmi/core';
import { computeLayout } from './layout';

/** 우주 재배치 Worker: 화면이 멈추지 않게 (P12) */
let cancelled = false;
self.onmessage = async (e: MessageEvent<{ type: 'run'; dim: number; flat: Float32Array; previous: (Layout | null)[] } | { type: 'cancel' }>) => {
  const m = e.data;
  if (m.type === 'cancel') { cancelled = true; return; }
  cancelled = false;
  const vectors: Float32Array[] = [];
  for (let i = 0; i < m.previous.length; i++) vectors.push(m.flat.subarray(i * m.dim, (i + 1) * m.dim));
  try {
    const r = await computeLayout(vectors, m.previous, { onProgress: (p) => self.postMessage({ type: 'progress', p }), cancelled: () => cancelled });
    self.postMessage({ type: 'done', ...r });
  } catch (err) {
    self.postMessage({ type: 'error', message: err instanceof Error ? err.name : String(err) });
  }
};
