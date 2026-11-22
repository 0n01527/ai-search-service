import { Hono } from 'hono';
import { asCategoryId, categoryTree, listLibrary, mergeCategory, renameCategory } from '@dmi/core';
import type { CategoryNode, ItemKind } from '@dmi/core';
import { itemKind, mergeCategoryBody, renameCategoryBody } from '@dmi/api-contract';
import type { CategoryDto, CategoryNodeDto } from '@dmi/api-contract';
import type { AppEnv } from '../env';
import { body, fail } from '../http';
import { requireUser } from '../session';
import { toItemDto } from './items';

const nodeDto = (n: CategoryNode): CategoryNodeDto => ({ id: n.id, name: n.name, color: n.color, count: n.count, total: n.total, children: n.children.map(nodeDto) });

/** 카테고리와 라이브러리 (FR-17) */
export const categoryRoutes = new Hono<AppEnv>()
  .use('/categories', requireUser).use('/categories/*', requireUser).use('/library', requireUser)
  .get('/categories', async (c) => {
    const d = c.get('deps');
    const u = c.get('user')!;
    const [cats, counts] = await Promise.all([d.categories.list(u.id), d.categories.counts(u.id)]);
    const body: CategoryDto[] = cats.map((x) => ({ id: x.id, name: x.name, parentId: x.parentId, color: x.color, count: counts.get(x.id) ?? 0 }));
    return c.json({ categories: body });
  })
  .get('/categories/tree', async (c) => {
    const t = await categoryTree(c.get('deps'), c.get('user')!);
    return c.json({ tree: t.tree.map(nodeDto), uncategorized: t.uncategorized, all: t.all });
  })
  .patch('/categories/:id', async (c) => {
    const b = await body(c, renameCategoryBody);
    if (!b.ok) return b.res;
    const r = await renameCategory(c.get('deps'), c.get('user')!, asCategoryId(c.req.param('id')), b.data.name);
    return r.ok ? c.body(null, 204) : fail(c, r.error);
  })
  .post('/categories/:id/merge', async (c) => {
    const b = await body(c, mergeCategoryBody);
    if (!b.ok) return b.res;
    const r = await mergeCategory(c.get('deps'), c.get('user')!, asCategoryId(c.req.param('id')), asCategoryId(b.data.into));
    return r.ok ? c.json(r.value) : fail(c, r.error);
  })
  .get('/library', async (c) => {
    const q = c.req.query();
    const kinds = (q.kind ?? '').split(',').filter((k) => itemKind.safeParse(k).success) as ItemKind[];
    const r = await listLibrary(c.get('deps'), c.get('user')!, { category: q.category || undefined, kinds: kinds.length ? kinds : undefined, cursor: q.cursor ?? null, limit: Number(q.limit ?? 40) || 40 });
    return c.json({ items: r.items.map(toItemDto), nextCursor: r.nextCursor });
  });
