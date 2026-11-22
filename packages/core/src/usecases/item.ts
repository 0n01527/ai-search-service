import type { Chunk, Item, ItemId, User } from '../domain/types';
import type { ChunkRepository, ItemRepository } from '../ports/storage';
import type { VectorIndex } from '../ports/search';

export interface ItemViewDeps {
  items: ItemRepository;
  chunks: ChunkRepository;
  vectors: VectorIndex;
}

/** 항목 하나 (FR-19). 다른 사용자 것은 없는 것과 같다 (P9) */
export async function getItem(d: Pick<ItemViewDeps, 'items'>, user: User, id: ItemId): Promise<Item | null> {
  return d.items.get(user.id, id);
}

export async function getItemChunks(d: Pick<ItemViewDeps, 'items' | 'chunks'>, user: User, id: ItemId): Promise<Chunk[] | null> {
  if (!(await d.items.get(user.id, id))) return null;
  return d.chunks.listByItem(user.id, id);
}

/**
 * 비슷한 자료 (FR-19): 항목 벡터로 가까운 항목 n개. 벡터가 아직 없으면 같은 카테고리의 최근 항목.
 */
export async function getRelatedItems(d: ItemViewDeps, user: User, id: ItemId, n = 5): Promise<{ item: Item; score: number | null }[]> {
  const me = await d.items.get(user.id, id);
  if (!me) return [];
  const vec = (await d.vectors.getItemVectors(user.id, [id])).get(id);
  if (vec) {
    const hits = (await d.vectors.query(user.id, vec, { topK: n + 4, kind: 'item' })).filter((h) => h.itemId !== id);
    const items = new Map((await d.items.getMany(user.id, hits.map((h) => h.itemId))).map((i) => [i.id, i]));
    return hits.map((h) => ({ item: items.get(h.itemId), score: h.score })).filter((x): x is { item: Item; score: number } => !!x.item && x.item.trashedAt === null).slice(0, n);
  }
  if (!me.categoryId) return [];
  const { items } = await d.items.list(user.id, { categoryId: me.categoryId, limit: n + 1 });
  return items.filter((i) => i.id !== id).slice(0, n).map((item) => ({ item, score: null }));
}
