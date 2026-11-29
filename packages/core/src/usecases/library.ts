import type { Category, CategoryId, Item, ItemId, ItemKind, User } from '../domain/types';
import { asJobId } from '../domain/types';
import type { Clock } from '../ports/system';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import type { CategoryRepository, ItemRepository, JobQueue } from '../ports/storage';
import { normalizeName } from '../search/query-parser';
import { LIMITS } from '../policy/limits';

export interface LibraryDeps {
  items: ItemRepository;
  categories: CategoryRepository;
}

export interface CategoryNode extends Category {
  count: number;
  /** 자기 + 자식 항목 수 */
  total: number;
  children: CategoryNode[];
}

/** 카테고리 트리 (최대 2단계)와 개수 (FR-17) */
export async function categoryTree(d: LibraryDeps, user: User): Promise<{ tree: CategoryNode[]; uncategorized: number; all: number }> {
  const [cats, counts, stats, none] = await Promise.all([d.categories.list(user.id), d.categories.counts(user.id), d.items.stats(user.id), d.items.list(user.id, { categoryId: null, limit: 1000 })]);
  const node = (c: Category): CategoryNode => ({ ...c, count: counts.get(c.id) ?? 0, total: 0, children: [] });
  const byId = new Map(cats.map((c) => [c.id, node(c)]));
  const roots: CategoryNode[] = [];
  for (const n of byId.values()) {
    const p = n.parentId ? byId.get(n.parentId) : undefined;
    if (p) p.children.push(n); else roots.push(n);
  }
  for (const r of roots) r.total = r.count + r.children.reduce((s, c) => s + (c.total = c.count), 0);
  const sort = (xs: CategoryNode[]) => xs.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  sort(roots).forEach((r) => sort(r.children));
  const trashed = (await d.items.list(user.id, { trashed: true, limit: 1000 })).items.length;
  return { tree: roots, uncategorized: none.items.length, all: stats.count - trashed };
}

/** 라이브러리 목록: 카테고리(부모면 자식까지)·종류로 거르고 커서로 넘긴다 */
export async function listLibrary(d: LibraryDeps, user: User, q: { category?: string | 'none'; kinds?: ItemKind[]; cursor?: string | null; limit?: number }): Promise<{ items: Item[]; nextCursor: string | null }> {
  const limit = Math.min(q.limit ?? 40, 100);
  if (q.category === 'none') return d.items.list(user.id, { categoryId: null, kinds: q.kinds, cursor: q.cursor, limit });
  if (q.category) {
    const cats = await d.categories.list(user.id);
    const ids = cats.filter((c) => c.id === q.category || c.parentId === q.category).map((c) => c.id);
    return d.items.list(user.id, { categoryIds: ids, kinds: q.kinds, cursor: q.cursor, limit });
  }
  return d.items.list(user.id, { kinds: q.kinds, cursor: q.cursor, limit });
}

export async function renameCategory(d: LibraryDeps, user: User, id: CategoryId, name: string): Promise<Result<true>> {
  const n = name.replace(/\s+/gu, ' ').trim().slice(0, LIMITS.categoryNameMax);
  if (!n) return err('VALIDATION', { field: 'name' });
  const cats = await d.categories.list(user.id);
  const me = cats.find((c) => c.id === id);
  if (!me) return err('not_found');
  if (cats.some((c) => c.id !== id && c.parentId === me.parentId && normalizeName(c.name) === normalizeName(n))) return err('CATEGORY_EXISTS');
  await d.categories.rename(user.id, id, n);
  return ok(true);
}

/** 합치기: from의 항목(자식 카테고리 포함)을 into로 옮기고 from을 지운다 */
export async function mergeCategory(d: LibraryDeps, user: User, from: CategoryId, into: CategoryId): Promise<Result<{ moved: number }>> {
  if (from === into) return err('VALIDATION', { field: 'into' });
  const cats = await d.categories.list(user.id);
  if (!cats.some((c) => c.id === from) || !cats.some((c) => c.id === into)) return err('not_found');
  if (cats.find((c) => c.id === into)?.parentId === from) return err('VALIDATION', { field: 'into' });
  let moved = 0;
  for (const child of cats.filter((c) => c.parentId === from)) {
    moved += await d.categories.moveItems(user.id, child.id, into);
    await d.categories.delete(user.id, child.id);
  }
  moved += await d.categories.moveItems(user.id, from, into);
  await d.categories.delete(user.id, from);
  return ok({ moved });
}

/** 한 번에 다시 분류할 수 있는 항목 수 (Worker 한 요청 안에서) */
export const RECLASSIFY_MAX = 100;

/**
 * 고른 항목 다시 분류 (FR-22, Day 42): AI가 카테고리·태그를 다시 고르게 재처리 작업을 넣는다.
 * 사용자가 고른 카테고리·태그 고정은 풀고(다시 분류를 직접 요청했으므로), 고친 제목은 그대로 둔다.
 * 같은 항목에 이미 기다리는 재분류가 있으면 또 넣지 않는다.
 */
export async function reclassifyItems(d: LibraryDeps & { jobs: JobQueue; clock: Clock }, user: User, ids: ItemId[]): Promise<Result<{ queued: number; skipped: number }>> {
  const unique = [...new Set(ids)];
  if (!unique.length || unique.length > RECLASSIFY_MAX) return err('VALIDATION', { field: 'ids', max: RECLASSIFY_MAX });
  const now = d.clock.now();
  const items = (await d.items.getMany(user.id, unique)).filter((i) => i.trashedAt === null && i.status !== 'awaiting_extract');
  let queued = 0;
  for (const it of items) {
    // 이미 처리 중(분류·재분류 대기)이면 또 넣지 않는다
    if (it.status === 'processing' || it.status === 'awaiting_ai') continue;
    await d.items.update(user.id, it.id, { userEdited: { ...it.userEdited, category: false, tags: false }, status: 'processing', updatedAt: now });
    await d.jobs.enqueue({ id: asJobId(`${it.id}:reclassify:m${now}`), userId: user.id, itemId: it.id, kind: 'reclassify', status: 'queued', attempts: 0, runAfter: now, leaseUntil: null, leasedBy: null, payload: { manual: true }, error: null, version: 0, createdAt: now });
    queued++;
  }
  return ok({ queued, skipped: unique.length - queued });
}
