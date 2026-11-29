import { asCategoryId, asItemId, asUserId, categoryTree, listLibrary, mergeCategory, renameCategory } from '@dmi/core';
import { aCategory, anItem, aUser } from '@dmi/core/testing';
import { memoryCategories, memoryItems } from '@dmi/adapters-local';

const U = asUserId('u1');
const me = aUser({ id: U });
async function setup() {
  const items = memoryItems();
  const d = { items, categories: memoryCategories(items) };
  await d.categories.create(aCategory({ id: asCategoryId('net'), userId: U, name: '네트워크', createdAt: 1 }));
  await d.categories.create(aCategory({ id: asCategoryId('hw'), userId: U, name: '과제', parentId: asCategoryId('net'), createdAt: 2 }));
  await d.categories.create(aCategory({ id: asCategoryId('memo'), userId: U, name: '메모', createdAt: 3 }));
  let k = 0;
  const add = async (cat: string | null, n: number) => { for (let i = 0; i < n; i++) await items.create(anItem({ id: asItemId(`i${++k}`), userId: U, categoryId: cat ? asCategoryId(cat) : null, createdAt: k })); };
  await add('net', 2); await add('hw', 3); await add('memo', 1); await add(null, 2);
  return d;
}

describe('라이브러리 (FR-17)', () => {
  it('트리와 개수: 부모는 자식까지 합쳐서', async () => {
    const d = await setup();
    const t = await categoryTree(d, me);
    expect(t.tree.map((n) => [n.name, n.count, n.total])).toEqual([['네트워크', 2, 5], ['메모', 1, 1]]);
    expect(t.tree[0]!.children.map((c) => c.name)).toEqual(['과제']);
    expect(t).toMatchObject({ uncategorized: 2, all: 8 });
  });
  it('부모 카테고리를 고르면 자식 항목까지, 커서로 넘긴다', async () => {
    const d = await setup();
    const p1 = await listLibrary(d, me, { category: 'net', limit: 3 });
    expect(p1.items).toHaveLength(3);
    const p2 = await listLibrary(d, me, { category: 'net', limit: 3, cursor: p1.nextCursor });
    expect(p2.items).toHaveLength(2);
    expect((await listLibrary(d, me, { category: 'none' })).items).toHaveLength(2);
  });
  it('이름 바꾸기(같은 단계 중복 거절)와 합치기(자식까지)', async () => {
    const d = await setup();
    expect((await renameCategory(d, me, asCategoryId('memo'), '네트워크')).ok).toBe(false);
    expect((await renameCategory(d, me, asCategoryId('memo'), '잡동사니')).ok).toBe(true);
    expect(await mergeCategory(d, me, asCategoryId('net'), asCategoryId('memo'))).toEqual({ ok: true, value: { moved: 5 } });
    const t = await categoryTree(d, me);
    expect(t.tree.map((n) => [n.name, n.total])).toEqual([['잡동사니', 6]]);
  });
});

describe('카테고리 관리 (FR-22, Day 42)', () => {
  it('합친 뒤 항목 수·검색 필터·우주 성단이 함께 바뀐다', async () => {
    const { createQuotaPolicy, getUniverse, searchItems } = await import('@dmi/core');
    const { aChunk, fixedClock, hashEmbedder } = await import('@dmi/core/testing');
    const { memoryChunks, memoryDailyCounters, memoryItemLinks, memoryKeywordIndex, memorySettings, memoryVectorIndex } = await import('@dmi/adapters-local');
    const base = await setup();
    const d = { ...base, chunks: memoryChunks(), keywordIndex: memoryKeywordIndex(), vectors: memoryVectorIndex(), embedder: hashEmbedder(64), counters: memoryDailyCounters(), quota: createQuotaPolicy(), clock: fixedClock(), links: memoryItemLinks(), settings: memorySettings() };
    // 메모(i6)에 "소켓"이 들어 있다
    const c = aChunk({ id: 'i6:0' as never, itemId: asItemId('i6'), userId: U, text: '소켓 메모' });
    await d.chunks.insertMany([c]);
    await d.keywordIndex.index(U, [{ id: c.id, itemId: c.itemId, text: c.text }]);
    const before = await getUniverse(d, me, { level: 'universe' });
    expect(before && before.clusters.map((x) => [x.id, x.count])).toEqual(expect.arrayContaining([['net', 5], ['memo', 1]]));
    expect((await searchItems(d, me, '소켓', { categoryId: asCategoryId('net') })).hits).toHaveLength(0);

    await mergeCategory(d, me, asCategoryId('memo'), asCategoryId('net'));

    const t = await categoryTree(d, me);
    expect(t.tree.map((n) => [n.name, n.total])).toEqual([['네트워크', 6]]);
    expect((await searchItems(d, me, '소켓', { categoryId: asCategoryId('net') })).hits.map((h) => h.item.id)).toEqual(['i6']);
    const after = await getUniverse(d, me, { level: 'universe' });
    expect(after!.clusters.map((x) => [x.id, x.count])).toEqual([['net', 6], ['none', 2]]);
  });
  it('고른 항목 다시 분류: 카테고리·태그 고정을 풀고 재분류 작업을 넣는다 (처리 중·휴지통·남의 것은 건너뜀)', async () => {
    const { reclassifyItems, RECLASSIFY_MAX } = await import('@dmi/core');
    const { fixedClock } = await import('@dmi/core/testing');
    const { memoryJobs } = await import('@dmi/adapters-local');
    const base = await setup();
    const d = { ...base, jobs: memoryJobs(), clock: fixedClock() };
    await d.items.update(U, asItemId('i1'), { userEdited: { title: true, category: true, tags: true }, status: 'ready' });
    await d.items.update(U, asItemId('i2'), { status: 'ready' });
    await d.items.update(U, asItemId('i3'), { status: 'processing' });
    await d.items.update(U, asItemId('i4'), { trashedAt: 1, status: 'ready' });
    await d.items.create(anItem({ id: asItemId('other'), userId: asUserId('u2'), status: 'ready' }));
    const r = await reclassifyItems(d, me, [asItemId('i1'), asItemId('i2'), asItemId('i3'), asItemId('i4'), asItemId('other'), asItemId('i1')]);
    expect(r).toEqual({ ok: true, value: { queued: 2, skipped: 3 } });
    expect((await d.items.get(U, asItemId('i1')))).toMatchObject({ status: 'processing', userEdited: { title: true, category: false, tags: false } });
    expect((await d.jobs.list(U, 10)).map((j) => [j.kind, j.itemId]).sort()).toEqual([['reclassify', 'i1'], ['reclassify', 'i2']]);
    expect((await reclassifyItems(d, me, [])).ok).toBe(false);
    expect((await reclassifyItems(d, me, Array.from({ length: RECLASSIFY_MAX + 1 }, (_, k) => asItemId(`x${k}`)))).ok).toBe(false);
  });
});
