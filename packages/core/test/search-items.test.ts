import { asCategoryId, asChunkId, asItemId, asUserId, createQuotaPolicy, searchItems, LIMITS } from '@dmi/core';
import type { Embedder, SearchDeps } from '@dmi/core';
import { aCategory, aChunk, anItem, aUser, fixedClock, hashEmbedder } from '@dmi/core/testing';
import { memoryCategories, memoryChunks, memoryDailyCounters, memoryItems, memoryKeywordIndex, memoryVectorIndex } from '@dmi/adapters-local';

const U = asUserId('u1');
const OTHER = asUserId('u2');
// 2026-11-25(수) 15:00 KST
const NOW = Date.UTC(2026, 10, 25, 6);

/** 다국어 임베딩 흉내: 한국어·영어 같은 뜻 낱말을 같은 토큰으로 바꾼 뒤 해시 */
const SYN: Record<string, string> = { 소켓: 'socket', 경계: 'boundary', 데이터: 'data' };
function multilingual(): Embedder {
  const h = hashEmbedder(256);
  const norm = (t: string) => t.toLowerCase().split(/\s+/u).map((w) => Object.entries(SYN).find(([k]) => w.startsWith(k))?.[1] ?? w).join(' ');
  return { space: h.space, embed: (ts, p, o) => h.embed(ts.map(norm), p, o) };
}

async function setup() {
  const items = memoryItems();
  const d: SearchDeps = { items, chunks: memoryChunks(), categories: memoryCategories(items), keywordIndex: memoryKeywordIndex(), vectors: memoryVectorIndex(), embedder: multilingual(), counters: memoryDailyCounters(), quota: createQuotaPolicy(), clock: fixedClock(NOW), minVectorScore: 0.05 };
  const add = async (id: string, title: string, texts: string[], over: Parameters<typeof anItem>[0] = {}, user = U) => {
    const item = anItem({ id: asItemId(id), userId: user, title, ...over });
    await d.items.create(item);
    const cs = texts.map((t, k) => aChunk({ id: asChunkId(`${id}:${k}`), itemId: item.id, userId: user, ord: k, text: t, locator: { page: k + 1 } }));
    await d.chunks.insertMany(cs);
    await d.keywordIndex.index(user, cs.map((c) => ({ id: c.id, itemId: item.id, text: c.text })));
    const { vectors } = await d.embedder.embed(texts, 'document');
    await d.vectors.upsert(user, cs.map((c, k) => ({ id: c.id, itemId: item.id, vector: vectors[k]!, kind: 'chunk' as const })));
  };
  await d.categories.create(aCategory({ id: asCategoryId('net'), userId: U, name: '네트워크' }));
  await add('udp', 'UDP 강의', ['서론입니다', 'UDP 소켓은 데이터 경계가 있다. sendto 세 번은 recvfrom 세 번.'], { createdAt: Date.UTC(2026, 10, 18), categoryId: asCategoryId('net'), kind: 'pdf' });
  await add('en', 'Socket notes', ['A socket keeps data boundary in UDP datagrams.'], { createdAt: Date.UTC(2026, 9, 1), kind: 'doc' });
  await add('lunch', '점심 메뉴', ['김치찌개 된장찌개'], { createdAt: Date.UTC(2026, 10, 24) });
  await add('trash', '소켓 지운 것', ['소켓 소켓'], { trashedAt: NOW - 1000 });
  await add('other', '남의 소켓', ['소켓 경계'], {}, OTHER);
  return d;
}
const me = aUser({ id: U, locale: 'ko' });

describe('하이브리드 검색 (설계서 12장 검색 케이스)', () => {
  it('2글자 한국어 "소켓"도 찾고, 근거 쪽과 형광펜 위치를 준다', async () => {
    const d = await setup();
    const r = await searchItems(d, me, '소켓');
    const top = r.hits[0]!;
    expect(top.item.id).toBe('udp');
    expect(top.evidence?.locator.page).toBe(2);
    const { snippet, ranges } = top.evidence!;
    expect(snippet.slice(ranges[0]!.start, ranges[0]!.end)).toBe('소켓');
  });
  it('공유 범위가 있으면 그 안에서만 찾는다 (OpenShare)', async () => {
    const d = await setup();
    expect((await searchItems(d, me, '소켓', { scope: { categoryIds: [asCategoryId('net')] } })).hits.map((h) => h.item.id)).toEqual(['udp']);
    expect((await searchItems(d, me, '소켓', { scope: { itemIds: [asItemId('en')] } })).hits.map((h) => h.item.id)).toEqual(['en']);
    expect((await searchItems(d, me, '소켓', { scope: { categoryIds: [], itemIds: [] } })).hits).toEqual([]);
  });
  it('휴지통과 다른 사용자 항목은 빠진다', async () => {
    const d = await setup();
    const ids = (await searchItems(d, me, '소켓')).hits.map((h) => h.item.id);
    expect(ids).not.toContain('trash');
    expect(ids).not.toContain('other');
  });
  it('"지난주"는 고정 시계 기준 기간 필터가 된다', async () => {
    const d = await setup();
    const r = await searchItems(d, me, '지난주 소켓');
    expect(r.parsed.from).toBe(Date.UTC(2026, 10, 16) - 9 * 3600_000);
    expect(r.hits.map((h) => h.item.id)).toEqual(['udp']);
  });
  it('한국어 질문으로 영어 문서를 찾는다 (의미 검색)', async () => {
    const d = await setup();
    const r = await searchItems(d, me, '데이터 경계');
    expect(r.semantic).toBe('used');
    expect(r.hits.map((h) => h.item.id)).toContain('en');
    expect(r.hits.find((h) => h.item.id === 'en')?.ranks.vector).toBeDefined();
  });
  it('키워드와 의미 결과가 RRF로 합쳐진다 (둘 다 맞은 항목이 위)', async () => {
    const d = await setup();
    const r = await searchItems(d, me, '소켓 경계');
    expect(r.hits[0]!.item.id).toBe('udp');
    expect(Object.keys(r.hits[0]!.ranks).sort()).toEqual(['keyword', 'vector']);
  });
  it('종류 말("발표자료")과 필터 인자로 거른다', async () => {
    const d = await setup();
    expect((await searchItems(d, me, '소켓', { kinds: ['doc'] })).hits.map((h) => h.item.id)).toEqual(['en']);
    expect((await searchItems(d, me, '소켓 발표자료')).hits).toEqual([]);
    expect((await searchItems(d, me, '소켓', { categoryId: asCategoryId('net') })).hits.map((h) => h.item.id)).toEqual(['udp']);
  });
  it('뉴런 예산을 다 쓰면 키워드만으로 검색된다', async () => {
    const d = await setup();
    await d.counters.add('2026-11-25', '*', { neurons: LIMITS.neuronBudget });
    const r = await searchItems(d, me, '소켓');
    expect(r.semantic).toBe('budget');
    expect(r.hits[0]!.item.id).toBe('udp');
  });
  it('임베딩이 실패해도 키워드 결과는 나온다', async () => {
    const d = await setup();
    d.embedder = { space: { model: 'x', dimensions: 256 }, embed: async () => { throw new Error('down'); } };
    const r = await searchItems(d, me, '소켓');
    expect(r.semantic).toBe('error');
    expect(r.hits.length).toBeGreaterThan(0);
  });
});

describe('발췌용 글', () => {
  it('Markdown 표시를 걷어낸다', async () => {
    const { plainForSnippet } = await import('@dmi/core');
    expect(plainForSnippet('# 제목\n\n과제는 **11월 28일**까지\n| a | b |\n| --- | --- |')).toBe('제목\n과제는 11월 28일까지\n| a | b |\n');
  });
});
