import { Hono } from 'hono';
import type { CategoryDto } from '@dmi/api-contract';
import type { AppEnv } from '../env';
import { requireUser } from '../session';

/** GET /api/categories: 사용자 카테고리와 항목 수 (이름 변경·합치기는 Day 28) */
export const categoryRoutes = new Hono<AppEnv>().get('/categories', requireUser, async (c) => {
  const d = c.get('deps');
  const u = c.get('user')!;
  const [cats, counts] = await Promise.all([d.categories.list(u.id), d.categories.counts(u.id)]);
  const body: CategoryDto[] = cats.map((x) => ({ id: x.id, name: x.name, parentId: x.parentId, color: x.color, count: counts.get(x.id) ?? 0 }));
  return c.json({ categories: body });
});
