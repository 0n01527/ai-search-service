import type { CategoryId, ItemId } from '../domain/types';

export interface RankedHit {
  itemId: ItemId;
  /** 근거 후보 조각. 항목 벡터처럼 조각이 없으면 null */
  chunkId: string | null;
}
export interface RankList {
  name: 'keyword' | 'vector' | 'title';
  hits: RankedHit[];
  weight?: number;
}
export interface Fused {
  itemId: ItemId;
  score: number;
  bestChunkId: string | null;
  ranks: Partial<Record<RankList['name'], number>>;
}

/**
 * Reciprocal Rank Fusion. 항목마다 목록별 가장 좋은 순위만 센다.
 * 근거 조각은 기여 점수가 가장 큰 조각이다.
 */
export function rankFusion(lists: RankList[], opts: { k?: number; boost?: (id: ItemId) => number } = {}): Fused[] {
  const k = opts.k ?? 60;
  const acc = new Map<ItemId, Fused & { bestContribution: number }>();
  for (const list of lists) {
    const w = list.weight ?? 1;
    const seen = new Set<ItemId>();
    list.hits.forEach((h, idx) => {
      const rank = idx + 1;
      const contribution = w / (k + rank);
      let f = acc.get(h.itemId);
      if (!f) { f = { itemId: h.itemId, score: 0, bestChunkId: null, ranks: {}, bestContribution: -1 }; acc.set(h.itemId, f); }
      if (!seen.has(h.itemId)) {
        seen.add(h.itemId);
        f.score += contribution;
        f.ranks[list.name] = rank;
      }
      if (h.chunkId && contribution > f.bestContribution) { f.bestChunkId = h.chunkId; f.bestContribution = contribution; }
    });
  }
  const out = [...acc.values()].map(({ bestContribution: _b, ...f }) => ({ ...f, score: f.score * (opts.boost?.(f.itemId) ?? 1) }));
  return out.sort((a, b) => b.score - a.score || (a.itemId < b.itemId ? -1 : 1));
}

export function categoryBoost(hint: CategoryId | undefined, categoryOf: (id: ItemId) => CategoryId | null, factor = 1.2) {
  return (id: ItemId) => (hint && categoryOf(id) === hint ? factor : 1);
}
