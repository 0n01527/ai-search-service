import type { UserId } from '../domain/types';
import type { ItemRepository } from '../ports/storage';
import type { CareerRepository } from './ports';
import type { Experience } from './types';

/**
 * 살아 있는 경험 카드만: 자료가 휴지통에 있거나 지워진 카드는 갭 분석·지도·추천·면접에 쓰지 않는다.
 * (직접 만든 카드는 자료가 없으니 그대로)
 */
export async function liveExperiences(d: { career: Pick<CareerRepository, 'listExperiences'>; items: Pick<ItemRepository, 'get'> }, u: UserId): Promise<Experience[]> {
  const all = await d.career.listExperiences(u);
  const ids = [...new Set(all.map((e) => e.itemId).filter((x): x is NonNullable<typeof x> => !!x))];
  const alive = new Set<string>();
  await Promise.all(ids.map(async (id) => { const it = await d.items.get(u, id); if (it && it.trashedAt === null) alive.add(id); }));
  return all.filter((e) => !e.itemId || alive.has(e.itemId));
}
