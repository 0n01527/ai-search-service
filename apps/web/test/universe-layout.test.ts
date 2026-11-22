import { meanShift, seededRandom } from '@dmi/core';
import type { Layout } from '@dmi/core';
import { computeLayout } from '../src/features/universe/layout';
import { inlineLayoutRunner, relayoutUniverse } from '../src/features/universe/relayout';
import { mockApiClient } from '../src/api/mock';

/** 성단 4개짜리 가짜 임베딩: 성단마다 중심 방향 + 작은 잡음, 단위 벡터 */
function clustered(perCluster: number, clusters = 4, dim = 32, seed = 3) {
  const r = seededRandom(seed);
  const centers = Array.from({ length: clusters }, () => Array.from({ length: dim }, () => r() - 0.5));
  const vecs: Float32Array[] = [], label: number[] = [];
  for (let c = 0; c < clusters; c++) for (let k = 0; k < perCluster; k++) {
    const v = Float32Array.from(centers[c]!, (x) => x + (r() - 0.5) * 0.25);
    const n = Math.hypot(...v);
    vecs.push(v.map((x) => x / n)); label.push(c);
  }
  return { vecs, label };
}
const centersOf = (ls: Layout[], label: number[], k: number) => Array.from({ length: k }, (_, c) => {
  const ps = ls.filter((_, i) => label[i] === c);
  return [ps.reduce((s, p) => s + p.x, 0) / ps.length, ps.reduce((s, p) => s + p.y, 0) / ps.length, ps.reduce((s, p) => s + p.z, 0) / ps.length];
});

describe('브라우저 재배치 (Day 30)', () => {
  it('UMAP: 같은 성단 별끼리 가깝고 성단끼리는 멀다', async () => {
    const { vecs, label } = clustered(30);
    const r = await computeLayout(vecs, vecs.map(() => null));
    expect(r.method).toBe('umap');
    const cs = centersOf(r.layouts, label, 4);
    const intra = r.layouts.reduce((s, l, i) => s + Math.hypot(l.x - cs[label[i]!]![0]!, l.y - cs[label[i]!]![1]!, l.z - cs[label[i]!]![2]!), 0) / r.layouts.length;
    let inter = Infinity;
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) inter = Math.min(inter, Math.hypot(...cs[a]!.map((x, j) => x - cs[b]![j]!)));
    expect(inter).toBeGreaterThan(intra * 2);
    for (const l of r.layouts) expect(Math.hypot(l.x, l.y, l.z)).toBeLessThanOrEqual(110.01);
  }, 30_000);
  it('항목이 20% 늘어 다시 배치해도 성단 중심이 크게 움직이지 않는다 (이동 거리 기준)', async () => {
    const { vecs, label } = clustered(30);
    const first = await computeLayout(vecs.slice(0, 100), vecs.slice(0, 100).map(() => null));
    const prev: (Layout | null)[] = [...first.layouts, ...Array(20).fill(null)];
    // 기존 100개 + 새 20개 (성단마다 섞여 있게 순서를 그대로 둔다: 뒤 20개는 4번째 성단 쪽이 많다)
    const second = await computeLayout(vecs, prev, { seed: 99 });
    const before = centersOf(first.layouts, label.slice(0, 100), 4);
    const after = centersOf(second.layouts.slice(0, 100), label.slice(0, 100), 4);
    // 우주 반지름 100 기준: 성단 중심 평균 이동 15 미만
    expect(meanShift(after, before)).toBeLessThan(15);
    // 새 항목은 자기 성단 가까이 놓인다
    const allCenters = centersOf(second.layouts, label, 4);
    const newOnes = second.layouts.slice(100);
    const ok = newOnes.filter((l, k) => {
      const mine = label[100 + k]!;
      const d = allCenters.map((c) => Math.hypot(l.x - c[0]!, l.y - c[1]!, l.z - c[2]!));
      return d.indexOf(Math.min(...d)) === mine;
    }).length;
    expect(ok / newOnes.length).toBeGreaterThanOrEqual(0.9);
  }, 60_000);
  it('항목이 적으면 PCA로 대체', async () => {
    const { vecs } = clustered(3);
    expect((await computeLayout(vecs, vecs.map(() => null))).method).toBe('pca');
  });
  it('취소하면 멈춘다', async () => {
    const { vecs } = clustered(30);
    await expect(computeLayout(vecs, vecs.map(() => null), { cancelled: () => true })).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('전체 흐름: 벡터 받기 → 계산 → 저장, 끝나면 재배치 제안이 꺼진다', async () => {
    const api = mockApiClient({ signedIn: true });
    for (let k = 0; k < 24; k++) await api.items.create({ meta: { fileName: `f${k}.txt`, mime: 'text/plain', size: 1, sha256: String(k).padStart(64, '0'), kind: 'text', textLength: 10 }, chunks: [{ text: k % 2 ? `소켓 프로그래밍 UDP ${k}` : `파스타 요리 레시피 ${k}` }], storeOriginal: false });
    expect((await api.universe({ level: 'universe' })).level === 'universe' && (await api.universe({ level: 'universe' }) as { relayout: { suggested: boolean } }).relayout.suggested).toBe(true);
    const phases: string[] = [];
    const r = await relayoutUniverse(api, inlineLayoutRunner(), (p) => phases.push(p.phase));
    expect(r).toMatchObject({ saved: 24, method: 'umap' });
    expect(phases[0]).toBe('download');
    expect(phases.at(-1)).toBe('save');
    const u = await api.universe({ level: 'universe' });
    expect(u).toMatchObject({ relayout: { basedOn: 24, method: 'umap', suggested: false } });
  }, 60_000);
});
