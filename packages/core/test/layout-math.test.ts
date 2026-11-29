import { finishLayout, jacobiEigen, meanShift, needsRelayout, normalizeCloud, pca, pcaLayout, procrustes, project2d, seededRandom } from '@dmi/core';
import type { Layout } from '@dmi/core';

const rnd = seededRandom(1);
const cloud = (n: number, dim: number) => Array.from({ length: n }, () => Array.from({ length: dim }, () => rnd() * 20 - 10));

describe('재배치 수학', () => {
  it('Jacobi 고윳값 분해', () => {
    const { values, vectors } = jacobiEigen([[4, 1, 0], [1, 3, 0], [0, 0, 1]]);
    expect(values[0]).toBeCloseTo((7 + Math.sqrt(5)) / 2, 8);
    expect(values[2]).toBeCloseTo(1, 8);
    const [v] = vectors;
    // A v = λ v
    const Av = [4 * v![0]! + v![1]!, v![0]! + 3 * v![1]!, v![2]!];
    Av.forEach((x, i) => expect(x).toBeCloseTo(values[0]! * v![i]!, 8));
  });
  it('Procrustes는 회전·반사·크기·이동을 되찾는다', () => {
    const a = cloud(30, 3);
    const t = 0.7, s = 2.5;
    const rot = (p: number[]) => [s * (Math.cos(t) * p[0]! - Math.sin(t) * p[1]!) + 5, s * (Math.sin(t) * p[0]! + Math.cos(t) * p[1]!) - 3, -s * p[2]! + 1];
    const b = a.map(rot);
    const f = procrustes(a, b, { reflection: true });
    expect(meanShift(a.map(f), b)).toBeLessThan(1e-6);
    // 반사를 막으면 완전히 겹치지 않는다
    expect(meanShift(a.map(procrustes(a, b)), b)).toBeGreaterThan(1);
  });
  it('2D Procrustes', () => {
    const a = cloud(20, 2);
    const b = a.map(([x, y]) => [-y! * 3 + 1, x! * 3 - 2]);
    expect(meanShift(a.map(procrustes(a, b)), b)).toBeLessThan(1e-6);
  });
  it('PCA 첫 성분은 분산이 가장 큰 방향', () => {
    const xs = Array.from({ length: 200 }, () => { const t = rnd() * 10 - 5; return [t, 0.1 * (rnd() - 0.5), t * 0.5]; });
    const p = pca(xs, 2);
    const var0 = p.reduce((s, q) => s + q[0]! ** 2, 0), var1 = p.reduce((s, q) => s + q[1]! ** 2, 0);
    expect(var0).toBeGreaterThan(var1 * 100);
  });
  it('정규화: 95% 분위 반지름이 목표, 2D 투영은 두 성분', () => {
    const n = normalizeCloud(cloud(100, 3), 85);
    const ds = n.map((p) => Math.hypot(...p)).sort((x, y) => x - y);
    expect(ds[95]).toBeCloseTo(85, 5);
    expect(project2d(n)[0]).toHaveLength(2);
  });
  it('finishLayout은 이전 좌표에 맞춰 정렬한다', () => {
    const raw = cloud(40, 3);
    const prev: Layout[] = finishLayout(raw, raw.map(() => null));
    // 같은 배치를 돌려서 섞은 것 → 이전 좌표로 거의 돌아온다
    const spun = raw.map(([x, y, z]) => [-y!, x!, z!]);
    const again = finishLayout(spun, prev);
    expect(meanShift(again.map((l) => [l.x, l.y, l.z]), prev.map((l) => [l.x, l.y, l.z]))).toBeLessThan(0.05);
    expect(meanShift(again.map((l) => [l.x2, l.y2]), prev.map((l) => [l.x2, l.y2]))).toBeLessThan(0.05);
    for (const l of again) { expect(Math.hypot(l.x, l.y, l.z)).toBeLessThanOrEqual(110.01); expect(Math.abs(l.x2)).toBeLessThanOrEqual(100); }
  });
  it('PCA 배치: 항목 하나·없음도 처리', () => {
    expect(pcaLayout([], [])).toEqual([]);
    expect(pcaLayout([new Float32Array([1, 0])], [null])).toEqual([{ x: 0, y: 0, z: 0, x2: 0, y2: 0 }]);
    expect(pcaLayout(cloud(10, 16), Array(10).fill(null))).toHaveLength(10);
  });
  it('재배치 제안: 20% 늘었거나 자리 없는 항목이 많을 때', () => {
    expect(needsRelayout({ total: 5, laidOut: 0, basedOn: null })).toBe(false);
    expect(needsRelayout({ total: 30, laidOut: 30, basedOn: null })).toBe(true);
    expect(needsRelayout({ total: 119, laidOut: 119, basedOn: 100 })).toBe(false);
    expect(needsRelayout({ total: 120, laidOut: 120, basedOn: 100 })).toBe(true);
    expect(needsRelayout({ total: 110, laidOut: 95, basedOn: 100 })).toBe(true);
    expect(needsRelayout({ total: 110, laidOut: 105, basedOn: 100 })).toBe(false);
  });
});
