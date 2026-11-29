import type { CategoryId, Chunk, Item, ItemId, ItemKind, Locale, User } from '../domain/types';
import type { Clock } from '../ports/system';
import type { Embedder } from '../ports/ai';
import type { CategoryRepository, ChunkRepository, DailyCounters, ItemRepository } from '../ports/storage';
import type { KeywordIndex, VectorIndex } from '../ports/search';
import type { QuotaPolicy } from '../policy/quota';
import { parseQuery } from '../search/query-parser';
import type { ParsedQuery } from '../search/query-parser';
import { rankFusion } from '../search/rank-fusion';
import type { RankList } from '../search/rank-fusion';
import { highlight } from '../search/highlighter';
import type { Range } from '../search/highlighter';
import { utcDay } from '../domain/util';

export interface SearchDeps {
  items: ItemRepository;
  chunks: ChunkRepository;
  categories: CategoryRepository;
  keywordIndex: KeywordIndex;
  vectors: VectorIndex;
  embedder: Embedder;
  counters: DailyCounters;
  quota: QuotaPolicy;
  clock: Clock;
  /** 의미 검색 최소 유사도 (모델마다 분포가 달라 설정으로, Day 21 평가로 조정). 기본 0.3 */
  minVectorScore?: number;
  /** RRF 가중치·k (Day 21 평가로 조정) */
  weights?: { keyword?: number; vector?: number; title?: number; k?: number };
}

export interface SearchFilters {
  kinds?: ItemKind[];
  from?: number;
  to?: number;
  categoryId?: CategoryId;
  tag?: string;
  /** 공유 범위 (OpenShare): 이 카테고리들 또는 이 항목들 안에서만 */
  scope?: { categoryIds?: CategoryId[]; itemIds?: ItemId[] };
}
export interface SearchHit {
  item: Item;
  score: number;
  ranks: Partial<Record<RankList['name'], number>>;
  evidence: { chunkId: string; locator: Chunk['locator']; snippet: string; ranges: Range[]; prefix: boolean; suffix: boolean } | null;
}
export interface SearchResult {
  parsed: Omit<ParsedQuery, 'raw'>;
  hits: SearchHit[];
  /** 의미 검색을 쓰지 못했으면 이유 (예산 소진 등) */
  semantic: 'used' | 'budget' | 'error' | 'empty';
}

const PAGE = 20;

/** 기간은 문서 날짜가 있으면 그것으로, 없으면 저장한 날로 (FR-15) */
function inRange(i: Item, from?: number, to?: number): boolean {
  if (from === undefined && to === undefined) return true;
  const docAt = i.docDate ? Date.parse(`${i.docDate}T00:00:00+09:00`) : NaN;
  const at = Number.isFinite(docAt) ? docAt : i.createdAt;
  return (from === undefined || at >= from) && (to === undefined || at <= to);
}

/**
 * 하이브리드 검색 (FR-13·14·15·16·18): LLM 없이 키워드(FTS5 + 짧은 말 보완) + 의미(벡터) + 제목을 RRF로 합친다.
 * 휴지통은 빼고, 항목마다 가장 좋은 조각을 근거로 형광펜 위치와 함께 돌려준다.
 */
export async function searchItems(d: SearchDeps, user: User, q: string, filters: SearchFilters = {}, locale: Locale = user.locale): Promise<SearchResult> {
  const cats = await d.categories.list(user.id);
  const parsed = parseQuery(q.slice(0, 300), { locale, now: d.clock.now(), categories: cats });
  const words = parsed.words.slice(0, 8);
  const lists: RankList[] = [];

  // 범위가 좁으면 더 많이 가져와 거른다 (전체 상위에 범위 안 항목이 묻히지 않게)
  const wide = filters.scope ? 3 : 1;
  const keyword = words.length ? d.keywordIndex.search(user.id, words, 100 * wide) : Promise.resolve([]);
  const meta = words.length ? d.items.matchMeta(user.id, words, 50 * wide) : Promise.resolve([]);
  let semantic: SearchResult['semantic'] = 'empty';
  const vector = (async () => {
    if (!parsed.semantic.trim()) return [];
    const today = await d.counters.get(utcDay(d.clock.now()), '*');
    if (d.quota.degradation(today.neurons) === 'keyword-only') { semantic = 'budget'; return []; }
    try {
      const { vectors, neurons } = await d.embedder.embed([parsed.semantic], 'query');
      semantic = 'used';
      // 질문 임베딩도 무료 뉴런을 쓴다: 서비스 예산에 넣는다 (LLM 호출은 아니다)
      if (neurons) await d.counters.add(utcDay(d.clock.now()), '*', { neurons });
      return await d.vectors.query(user.id, vectors[0]!, { topK: filters.scope ? 100 : 50, kind: 'chunk' });
    } catch {
      semantic = 'error';
      return [];
    }
  })();
  const counted = d.counters.add(utcDay(d.clock.now()), user.id, { searches: 1 });
  const [kw, mt, vc] = await Promise.all([keyword, meta, vector, counted]);
  const w = { keyword: 1, vector: 1, title: 1.2, k: 60, ...d.weights };
  lists.push({ name: 'keyword', hits: kw.map((h) => ({ itemId: h.itemId, chunkId: h.chunkId })), weight: w.keyword });
  // 의미 검색은 점수가 너무 낮은 것(관련 없음)은 버린다
  const floor = d.minVectorScore ?? 0.3;
  lists.push({ name: 'vector', hits: vc.filter((h) => h.score >= floor).map((h) => ({ itemId: h.itemId, chunkId: h.id })), weight: w.vector });
  lists.push({ name: 'title', hits: mt.map((id) => ({ itemId: id, chunkId: null })), weight: w.title });

  const fused = rankFusion(lists, { k: w.k });
  const scope = filters.scope;
  const inScope = (i: Item) => !scope || (scope.itemIds?.includes(i.id) ?? false) || (!!i.categoryId && (scope.categoryIds?.includes(i.categoryId) ?? false));
  const items = new Map((await d.items.getMany(user.id, fused.slice(0, 150 * wide).map((f) => f.itemId))).map((i) => [i.id, i]));
  const kinds = filters.kinds?.length ? filters.kinds : parsed.kinds;
  const from = filters.from ?? parsed.from;
  const to = filters.to ?? parsed.to;
  const hint = parsed.categoryHint;
  const kept = fused
    .map((f) => ({ f, item: items.get(f.itemId) }))
    .filter((x): x is { f: typeof x.f; item: Item } => !!x.item && x.item.trashedAt === null && x.item.status !== 'inbox' && inScope(x.item))
    .filter(({ item }) => (!kinds?.length || kinds.includes(item.kind)) && inRange(item, from, to)
      && (!filters.categoryId || item.categoryId === filters.categoryId) && (!filters.tag || item.tags.includes(filters.tag)))
    .map(({ f, item }) => ({ f, item, score: f.score * (hint && item.categoryId === hint ? 1.2 : 1) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, PAGE);

  // 근거 조각: 합친 순위에서 고른 조각, 없으면 항목의 첫 조각
  const chunkIds = kept.map((k) => k.f.bestChunkId).filter((x): x is string => !!x);
  const chunks = new Map((await d.chunks.getMany(user.id, chunkIds as Chunk['id'][])).map((c) => [c.id as string, c]));
  const hits: SearchHit[] = [];
  for (const k of kept) {
    let c = k.f.bestChunkId ? chunks.get(k.f.bestChunkId) : undefined;
    if (!c) c = (await d.chunks.listByItem(user.id, k.item.id))[0];
    // 발췌는 Markdown 표시(제목 #, 굵게 **)를 걷어낸 글로 (범위도 이 글 기준)
    const h = c ? highlight(plainForSnippet(c.text), words, 180) : null;
    hits.push({ item: k.item, score: k.score, ranks: k.f.ranks, evidence: c && h ? { chunkId: c.id, locator: c.locator, ...h } : null });
  }
  const { raw: _raw, ...rest } = parsed;
  return { parsed: rest, hits, semantic };
}

/** 발췌용 글: Markdown 제목 표시와 굵게 표시를 걷어낸다 */
export function plainForSnippet(md: string): string {
  return md.replace(/^#{1,6}\s+/gmu, '').replace(/\*\*([^*\n]+)\*\*/gu, '$1').replace(/^\|\s*-{3}.*$/gmu, '').replace(/\n{2,}/gu, '\n');
}
