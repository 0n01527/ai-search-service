import { Hono } from 'hono';
import { asCategoryId, searchItems } from '@dmi/core';
import type { ItemKind } from '@dmi/core';
import { itemKind, searchQuery } from '@dmi/api-contract';
import type { SearchResponse } from '@dmi/api-contract';
import type { AppEnv } from '../env';
import { fail } from '../http';
import { requireUser } from '../session';
import { toItemDto } from './items';

/** GET /api/search: 하이브리드 검색 (LLM 없음) */
export const searchRoutes = new Hono<AppEnv>().get('/search', requireUser, async (c) => {
  const p = searchQuery.safeParse(c.req.query());
  if (!p.success) return fail(c, { code: 'VALIDATION', params: { field: p.error.issues[0]?.path.join('.') || 'q' } });
  const t0 = Date.now();
  const d = c.get('deps');
  const kinds = (p.data.kind ?? '').split(',').filter((k) => itemKind.safeParse(k).success) as ItemKind[];
  const r = await searchItems(d, c.get('user')!, p.data.q, {
    kinds: kinds.length ? kinds : undefined, from: p.data.from, to: p.data.to,
    categoryId: p.data.category ? asCategoryId(p.data.category) : undefined, tag: p.data.tag,
  }, p.data.locale);
  const body: SearchResponse = {
    parsed: { ...r.parsed, categoryHint: r.parsed.categoryHint },
    results: r.hits.map((h) => ({ item: toItemDto(h.item), score: h.score, matched: h.ranks, evidence: h.evidence })),
    semantic: r.semantic,
    tookMs: Date.now() - t0,
  };
  return c.json(body);
});
