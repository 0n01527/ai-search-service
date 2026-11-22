import type { Layout } from '../domain/types';

/**
 * 지식 우주 재배치 수학 (Day 30). 모두 순수 함수라 브라우저 Web Worker와 테스트에서 같이 쓴다.
 * - 대칭 행렬 고윳값(Jacobi), PCA(거듭제곱법), 정렬(Procrustes: 회전·반사·크기·이동), 정규화
 */

export type Pt = number[];

/** 대칭 행렬의 고윳값·고유벡터 (Jacobi 회전). 작은 행렬(≤ 8×8)용. 고윳값 큰 순 */
export function jacobiEigen(m: number[][]): { values: number[]; vectors: number[][] } {
  const n = m.length;
  const a = m.map((r) => [...r]);
  const v: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p]![q]! ** 2;
    if (off < 1e-20) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = a[p]![q]!;
        if (Math.abs(apq) < 1e-300) continue;
        const theta = (a[q]![q]! - a[p]![p]!) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k]![p]!, akq = a[k]![q]!;
          a[k]![p] = c * akp - s * akq; a[k]![q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p]![k]!, aqk = a[q]![k]!;
          a[p]![k] = c * apk - s * aqk; a[q]![k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k]![p]!, vkq = v[k]![q]!;
          v[k]![p] = c * vkp - s * vkq; v[k]![q] = s * vkp + c * vkq;
        }
      }
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => a[j]![j]! - a[i]![i]!);
  return { values: order.map((i) => a[i]![i]!), vectors: order.map((i) => v.map((r) => r[i]!)) };
}

/** 결정적 의사 난수 (mulberry32): UMAP·PCA 시작값을 매번 같게 */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * PCA: 고차원 벡터 → k차원 (거듭제곱법 + 수축). 공분산 행렬을 만들지 않아 메모리가 가볍다.
 * 결과는 주성분 축 위의 좌표 (평균 0).
 */
export function pca(xs: ArrayLike<number>[], k: number, iterations = 40): Pt[] {
  const n = xs.length;
  if (!n) return [];
  const d = xs[0]!.length;
  const mean = new Float64Array(d);
  for (const x of xs) for (let j = 0; j < d; j++) mean[j]! += x[j]! / n;
  const centered = xs.map((x) => Float64Array.from({ length: d }, (_, j) => x[j]! - mean[j]!));
  const comps: Float64Array[] = [];
  const rnd = seededRandom(7);
  for (let c = 0; c < k; c++) {
    let v = Float64Array.from({ length: d }, () => rnd() - 0.5);
    for (let it = 0; it < iterations; it++) {
      // w = Xᵀ X v, 이미 구한 성분 방향은 뺀다
      const w = new Float64Array(d);
      for (const x of centered) {
        let dot = 0;
        for (let j = 0; j < d; j++) dot += x[j]! * v[j]!;
        for (let j = 0; j < d; j++) w[j]! += dot * x[j]!;
      }
      for (const p of comps) {
        let dot = 0;
        for (let j = 0; j < d; j++) dot += w[j]! * p[j]!;
        for (let j = 0; j < d; j++) w[j]! -= dot * p[j]!;
      }
      let norm = 0;
      for (let j = 0; j < d; j++) norm += w[j]! ** 2;
      norm = Math.sqrt(norm);
      if (norm < 1e-12) break;
      v = w.map((x) => x / norm);
    }
    // 부호를 정해 둔다 (가장 큰 성분이 양수)
    let big = 0;
    for (let j = 0; j < d; j++) if (Math.abs(v[j]!) > Math.abs(v[big]!)) big = j;
    if (v[big]! < 0) v = v.map((x) => -x);
    comps.push(v);
  }
  return centered.map((x) => comps.map((p) => { let s = 0; for (let j = 0; j < d; j++) s += x[j]! * p[j]!; return s; }));
}

const centroid = (ps: Pt[]) => { const dim = ps[0]?.length ?? 0; const c = new Array<number>(dim).fill(0); for (const p of ps) for (let i = 0; i < dim; i++) c[i]! += p[i]! / ps.length; return c; };

/**
 * Procrustes 정렬: src를 dst에 겹치도록 회전(반사 허용)·크기·이동을 구한다.
 * 짝이 있는 점(prev가 있는 항목)으로 변환을 구하고, 모든 점에 적용한다.
 * 회전 행렬은 Kabsch 방식: H = Σ (s-cs)(d-cd)ᵀ 의 SVD를 HᵀH의 고유분해로 구한다.
 */
export function procrustes(src: Pt[], dst: Pt[], opts: { reflection?: boolean } = {}): (p: Pt) => Pt {
  const n = Math.min(src.length, dst.length);
  const dim = src[0]?.length ?? 0;
  if (n === 0 || dim === 0) return (p) => [...p];
  const cs = centroid(src.slice(0, n)), cd = centroid(dst.slice(0, n));
  if (n < dim + 1) {
    // 점이 너무 적으면 이동만
    return (p) => p.map((x, i) => x - cs[i]! + cd[i]!);
  }
  const S = src.slice(0, n).map((p) => p.map((x, i) => x - cs[i]!));
  const D = dst.slice(0, n).map((p) => p.map((x, i) => x - cd[i]!));
  const H = Array.from({ length: dim }, (_, i) => Array.from({ length: dim }, (_, j) => S.reduce((s, p, k) => s + p[i]! * D[k]![j]!, 0)));
  // H = U Σ Vᵀ.  HᵀH = V Σ² Vᵀ,  U = H V Σ⁻¹
  const HtH = Array.from({ length: dim }, (_, i) => Array.from({ length: dim }, (_, j) => H.reduce((s, r) => s + r[i]! * r[j]!, 0)));
  const { values, vectors } = jacobiEigen(HtH);
  const V = vectors; // V[k] = k번째 오른쪽 특이벡터
  const sig = values.map((x) => Math.sqrt(Math.max(0, x)));
  const U = V.map((vk, k) => {
    const u = H.map((r) => r.reduce((s, x, j) => s + x * vk[j]!, 0) / (sig[k]! || 1));
    return u;
  });
  // 특이값이 0인 방향은 나머지와 직교하게 채운다
  for (let k = 0; k < dim; k++) {
    if (sig[k]! > 1e-9 * (sig[0]! || 1)) continue;
    const u = new Array<number>(dim).fill(0); u[k] = 1;
    for (let m = 0; m < k; m++) { const dot = u.reduce((s, x, i) => s + x * U[m]![i]!, 0); for (let i = 0; i < dim; i++) u[i]! -= dot * U[m]![i]!; }
    const len = Math.hypot(...u) || 1;
    U[k] = u.map((x) => x / len);
  }
  // R = V Uᵀ ... 여기서는 점 p(행벡터)에 대해 p R 이 dst 쪽으로 가도록 R = U Vᵀ (src 축 → dst 축)
  const mk = (flipLast: boolean) => Array.from({ length: dim }, (_, i) => Array.from({ length: dim }, (_, j) => U.reduce((s, u, k) => s + u[i]! * V[k]![j]! * (flipLast && k === dim - 1 ? -1 : 1), 0)));
  const det = (m: number[][]) => (dim === 2 ? m[0]![0]! * m[1]![1]! - m[0]![1]! * m[1]![0]!
    : dim === 3 ? m[0]![0]! * (m[1]![1]! * m[2]![2]! - m[1]![2]! * m[2]![1]!) - m[0]![1]! * (m[1]![0]! * m[2]![2]! - m[1]![2]! * m[2]![0]!) + m[0]![2]! * (m[1]![0]! * m[2]![1]! - m[1]![1]! * m[2]![0]!) : 1);
  let R = mk(false);
  let trace = sig.reduce((s, x) => s + x, 0);
  if (!opts.reflection && det(R) < 0) { R = mk(true); trace -= 2 * sig[dim - 1]!; }
  const ss = S.reduce((s, p) => s + p.reduce((t, x) => t + x * x, 0), 0);
  const scale = ss > 0 ? trace / ss : 1;
  return (p) => {
    const q = p.map((x, i) => x - cs[i]!);
    return Array.from({ length: dim }, (_, j) => scale * q.reduce((s, x, i) => s + x * R[i]![j]!, 0) + cd[j]!);
  };
}

/** 평균 이동 거리 (재배치가 얼마나 흔들었는지) */
export function meanShift(a: Pt[], b: Pt[]): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let s = 0;
  for (let i = 0; i < n; i++) s += Math.hypot(...a[i]!.map((x, j) => x - b[i]![j]!));
  return s / n;
}

/** 가운데로 옮기고, 거리의 95% 분위가 target이 되게 크기를 맞춘다 */
export function normalizeCloud(ps: Pt[], target: number): Pt[] {
  if (!ps.length) return [];
  const c = centroid(ps);
  const q = ps.map((p) => p.map((x, i) => x - c[i]!));
  const ds = q.map((p) => Math.hypot(...p)).sort((x, y) => x - y);
  const r95 = ds[Math.min(ds.length - 1, Math.floor(ds.length * 0.95))] || 1;
  return q.map((p) => p.map((x) => (x * target) / r95));
}

/** 3D 좌표에서 2D 지도: 3D 점들의 주축 두 개로 투영 */
export function project2d(ps: Pt[]): Pt[] {
  if (!ps.length) return [];
  const c = centroid(ps);
  const q = ps.map((p) => p.map((x, i) => x - c[i]!));
  const cov = [0, 1, 2].map((i) => [0, 1, 2].map((j) => q.reduce((s, p) => s + p[i]! * p[j]!, 0) / q.length));
  const { vectors } = jacobiEigen(cov);
  const [e1, e2] = vectors;
  return q.map((p) => [p.reduce((s, x, i) => s + x * e1![i]!, 0), p.reduce((s, x, i) => s + x * e2![i]!, 0)]);
}

const clampR = (p: Pt, r: number) => { const l = Math.hypot(...p); return l > r ? p.map((x) => (x * r) / l) : p; };
const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * 새 3D 배치(임의 좌표계)를 우주 좌표로 마무리한다:
 * 정규화 → 이전 좌표가 있는 항목으로 Procrustes 정렬 → 2D 지도 만들고 같은 방식으로 정렬 → 반지름 안으로.
 */
export function finishLayout(raw3: Pt[], previous: (Layout | null)[], radius = 100): Layout[] {
  const n3 = normalizeCloud(raw3, radius * 0.85);
  const n2 = normalizeCloud(project2d(n3), radius * 0.85);
  const idx = previous.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
  let p3 = n3, p2 = n2;
  if (idx.length >= 4) {
    const f3 = procrustes(idx.map((i) => n3[i]!), idx.map((i) => { const p = previous[i]!; return [p.x, p.y, p.z]; }), { reflection: true });
    const f2 = procrustes(idx.map((i) => n2[i]!), idx.map((i) => { const p = previous[i]!; return [p.x2, p.y2]; }), { reflection: true });
    p3 = n3.map(f3); p2 = n2.map(f2);
  }
  return p3.map((p, i) => {
    const a = clampR(p, radius * 1.1);
    const b = p2[i]!.map((x) => Math.max(-radius, Math.min(radius, x)));
    return { x: r2(a[0]!), y: r2(a[1]!), z: r2(a[2]!), x2: r2(b[0]!), y2: r2(b[1]!) };
  });
}

/** 대체 배치: PCA 3성분. 항목이 적거나 UMAP을 못 쓸 때 (LayoutEngine 'pca') */
export function pcaLayout(vectors: ArrayLike<number>[], previous: (Layout | null)[]): Layout[] {
  if (!vectors.length) return [];
  if (vectors.length === 1) return [previous[0] ?? { x: 0, y: 0, z: 0, x2: 0, y2: 0 }];
  const raw = pca(vectors, 3).map((p) => [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0]);
  return finishLayout(raw, previous);
}

/** 재배치가 필요한가: 마지막 재배치 때보다 항목이 20% 이상 늘었거나, 좌표 없는 항목이 많을 때 */
export function needsRelayout(s: { total: number; laidOut: number; basedOn: number | null }): boolean {
  if (s.total < 8) return false;
  if (s.basedOn === null) return true;
  return s.total >= Math.ceil(s.basedOn * 1.2) || s.total - s.laidOut >= Math.max(5, s.total * 0.1);
}
