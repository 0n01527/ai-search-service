import type { CategoryId, Item, ItemId, User } from '../domain/types';
import { asCategoryId } from '../domain/types';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import type { Clock, IdGenerator } from '../ports/system';
import type { BlobStorage, CategoryRepository, ChunkRepository, ItemRepository, CommentRepository } from '../ports/storage';
import type { ItemLinks, KeywordIndex, VectorIndex } from '../ports/search';
import { LIMITS } from '../policy/limits';
import { matchCategory } from '../policy/category-matcher';
import { categoryColor } from './classify';
import type { CareerRepository } from '../career/ports';

export interface EditDeps {
  items: ItemRepository;
  chunks: ChunkRepository;
  categories: CategoryRepository;
  keywordIndex: KeywordIndex;
  vectors: VectorIndex;
  links: ItemLinks;
  /** 없으면 댓글은 건너뛴다 (테스트 편의) */
  comments?: CommentRepository;
  /** 없으면 취업 준비 데이터는 건너뛴다 */
  career?: CareerRepository;
  blobs: BlobStorage;
  ids: IdGenerator;
  clock: Clock;
}

/** "부모/자식" 이름으로 카테고리를 찾고, 없으면 만든다 (최대 2단계, 비슷한 이름은 같은 것으로) */
export async function ensureCategory(d: Pick<EditDeps, 'categories' | 'ids' | 'clock'>, user: User, path: string): Promise<CategoryId> {
  const cats = await d.categories.list(user.id);
  const dec = matchCategory(path, cats.map((c) => ({ id: c.id, name: c.name, parentId: c.parentId })));
  if (dec.action === 'use') return dec.id;
  let parentId: CategoryId | null = dec.parent?.action === 'use' ? dec.parent.id : null;
  if (dec.parent?.action === 'create') {
    parentId = asCategoryId(d.ids.next());
    await d.categories.create({ id: parentId, userId: user.id, name: dec.parent.name, parentId: null, color: categoryColor(dec.parent.name), createdAt: d.clock.now() });
  }
  const cid = asCategoryId(d.ids.next());
  await d.categories.create({ id: cid, userId: user.id, name: dec.name, parentId, color: categoryColor(dec.name), createdAt: d.clock.now() });
  return cid;
}

export interface MetaPatch {
  title?: string;
  /** 기존 카테고리 ID, null = 미분류 */
  categoryId?: string | null;
  /** 새 카테고리 이름 (있으면 만들거나 같은 이름을 씀) */
  newCategory?: string;
  tags?: string[];
  memo?: string;
}

/**
 * 메타데이터 고치기 (FR-21). 사용자가 고친 필드는 표시해 두어 재처리(AI 분류)가 덮지 않게 한다.
 */
export async function updateItemMeta(d: EditDeps, user: User, id: ItemId, p: MetaPatch): Promise<Result<Item>> {
  const item = await d.items.get(user.id, id);
  if (!item) return err('not_found');
  const patch: Partial<Item> = { updatedAt: d.clock.now() };
  const edited = { ...item.userEdited };
  if (p.title !== undefined) {
    const t = p.title.replace(/\s+/gu, ' ').trim().slice(0, 200);
    if (!t) return err('VALIDATION', { field: 'title' });
    patch.title = t;
    edited.title = true;
  }
  if (p.newCategory !== undefined && p.newCategory.trim()) {
    patch.categoryId = await ensureCategory(d, user, p.newCategory);
    edited.category = true;
  } else if (p.categoryId !== undefined) {
    if (p.categoryId !== null && !(await d.categories.list(user.id)).some((c) => c.id === p.categoryId)) return err('VALIDATION', { field: 'categoryId' });
    patch.categoryId = p.categoryId === null ? null : asCategoryId(p.categoryId);
    edited.category = true;
  }
  if (p.tags !== undefined) {
    patch.tags = [...new Set(p.tags.map((t) => t.replace(/^#/u, '').replace(/\s+/gu, ' ').trim().slice(0, 30)).filter(Boolean))].slice(0, 12);
    edited.tags = true;
  }
  if (p.memo !== undefined) patch.memo = p.memo.slice(0, 5000);
  patch.userEdited = edited;
  await d.items.update(user.id, id, patch);
  return ok({ ...item, ...patch });
}

export async function trashItem(d: Pick<EditDeps, 'items' | 'clock'>, user: User, id: ItemId): Promise<Result<true>> {
  const item = await d.items.get(user.id, id);
  if (!item) return err('not_found');
  if (item.trashedAt === null) await d.items.update(user.id, id, { trashedAt: d.clock.now(), updatedAt: d.clock.now() });
  return ok(true);
}

export async function restoreItem(d: Pick<EditDeps, 'items' | 'clock'>, user: User, id: ItemId): Promise<Result<true>> {
  const item = await d.items.get(user.id, id);
  if (!item) return err('not_found');
  await d.items.update(user.id, id, { trashedAt: null, updatedAt: d.clock.now() });
  return ok(true);
}

/** 영구 삭제: D1(항목·조각·FTS)·벡터·KV 원본을 모두 지운다 */
export async function deleteItemForever(d: EditDeps, item: Item): Promise<void> {
  const chunks = await d.chunks.listByItem(item.userId, item.id);
  await d.vectors.removeItem(item.userId, item.id, [...chunks.map((c) => c.id as string), `item:${item.id}`]);
  await d.keywordIndex.remove(item.userId, item.id);
  await d.links.removeItem(item.userId, item.id);
  await d.comments?.removeByItem(item.userId, item.id);
  await d.career?.removeItem(item.userId, item.id);
  await d.chunks.deleteByItem(item.userId, item.id);
  if (item.blobKey) await d.blobs.delete(item.blobKey);
  await d.items.delete(item.userId, item.id);
}

/** 휴지통에서 바로 영구 삭제 (휴지통에 있는 것만) */
export async function purgeItem(d: EditDeps, user: User, id: ItemId): Promise<Result<true>> {
  const item = await d.items.get(user.id, id);
  if (!item) return err('not_found');
  if (item.trashedAt === null) return err('VALIDATION', { field: 'trashed' });
  await deleteItemForever(d, item);
  return ok(true);
}

/** Cron: 30일 지난 휴지통 항목을 모든 저장소에서 지운다 (한 번에 조금씩) */
export async function purgeOldTrash(d: EditDeps, limit = 20): Promise<number> {
  const old = await d.items.trashedBefore(d.clock.now() - LIMITS.trashTtlMs, limit);
  for (const it of old) await deleteItemForever(d, it);
  return old.length;
}
