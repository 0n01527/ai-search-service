import { applyClassification, asCategoryId, asChunkId, asItemId, asUserId, purgeItem, purgeOldTrash, restoreItem, trashItem, updateItemMeta, LIMITS } from '@dmi/core';
import type { EditDeps } from '@dmi/core';
import { aCategory, aChunk, anItem, aUser, fixedClock, hashVector, sequentialIds } from '@dmi/core/testing';
import { memoryItemLinks, memoryBlobs, memoryCategories, memoryChunks, memoryItems, memoryKeywordIndex, memoryVectorIndex } from '@dmi/adapters-local';

const U = asUserId('u1');
const me = aUser({ id: U });
async function setup() {
  const items = memoryItems();
  const d: EditDeps = { items, chunks: memoryChunks(), categories: memoryCategories(items), keywordIndex: memoryKeywordIndex(), vectors: memoryVectorIndex(), links: memoryItemLinks(), blobs: memoryBlobs(), ids: sequentialIds('c'), clock: fixedClock() };
  await d.categories.create(aCategory({ id: asCategoryId('net'), userId: U, name: '네트워크' }));
  await items.create(anItem({ id: asItemId('i1'), userId: U, title: 'AI 제목', blobKey: 'blob/u1/x', tags: ['a'] }));
  const cs = [aChunk({ id: asChunkId('i1:0'), itemId: asItemId('i1'), userId: U, text: '소켓 경계' })];
  await d.chunks.insertMany(cs);
  await d.keywordIndex.index(U, cs.map((c) => ({ id: c.id, itemId: c.itemId, text: c.text })));
  await d.vectors.upsert(U, [{ id: 'i1:0', itemId: asItemId('i1'), vector: hashVector('소켓', 256), kind: 'chunk' }, { id: 'item:i1', itemId: asItemId('i1'), vector: hashVector('소켓', 256), kind: 'item' }]);
  await d.blobs.put('blob/u1/x', new Uint8Array([1]), { mime: 'x' });
  return d;
}

describe('메타데이터 편집 (FR-21)', () => {
  it('고친 카테고리·제목·태그는 재처리 뒤에도 유지된다', async () => {
    const d = await setup();
    const r = await updateItemMeta(d, me, asItemId('i1'), { title: '  내 제목 ', categoryId: 'net', tags: ['#소켓', '소켓', ' UDP '], memo: '시험 범위' });
    expect(r.ok && r.value).toMatchObject({ title: '내 제목', categoryId: 'net', tags: ['소켓', 'UDP'], memo: '시험 범위', userEdited: { title: true, category: true, tags: true } });
    const item = (await d.items.get(U, asItemId('i1')))!;
    const after = await applyClassification(d, item, { title: 'AI가 다시 지은 제목', summaryShort: 's', summaryLong: '', docType: '', category: '다른 곳', tags: ['x'], docDate: null, entities: [] }, 'workers-ai');
    expect(after).toMatchObject({ title: '내 제목', categoryId: 'net', tags: ['소켓', 'UDP'], summaryShort: 's' });
  });
  it('새 카테고리 이름은 같은 이름이 있으면 그것을, 없으면 만든다', async () => {
    const d = await setup();
    await updateItemMeta(d, me, asItemId('i1'), { newCategory: '네트워크' });
    expect((await d.items.get(U, asItemId('i1')))?.categoryId).toBe('net');
    await updateItemMeta(d, me, asItemId('i1'), { newCategory: '운영체제/과제' });
    expect((await d.categories.list(U)).map((c) => c.name).sort()).toEqual(['과제', '네트워크', '운영체제']);
  });
  it('빈 제목·없는 카테고리·남의 항목은 거절', async () => {
    const d = await setup();
    expect((await updateItemMeta(d, me, asItemId('i1'), { title: ' ' })).ok).toBe(false);
    expect((await updateItemMeta(d, me, asItemId('i1'), { categoryId: 'nope' })).ok).toBe(false);
    expect((await updateItemMeta(d, aUser({ id: asUserId('u2') }), asItemId('i1'), { title: 'x' })).ok).toBe(false);
  });
});

describe('휴지통', () => {
  it('버리면 목록에서 빠지고, 되살리면 돌아온다', async () => {
    const d = await setup();
    await trashItem(d, me, asItemId('i1'));
    expect((await d.items.list(U, {})).items).toHaveLength(0);
    expect((await d.items.list(U, { trashed: true })).items).toHaveLength(1);
    await restoreItem(d, me, asItemId('i1'));
    expect((await d.items.list(U, {})).items).toHaveLength(1);
  });
  it('30일 지난 항목은 D1·키워드·벡터·KV 모든 저장소에서 사라진다', async () => {
    const d = await setup();
    await trashItem(d, me, asItemId('i1'));
    expect(await purgeOldTrash(d)).toBe(0);
    (d.clock as ReturnType<typeof fixedClock>).advance(LIMITS.trashTtlMs + 1);
    expect(await purgeOldTrash(d)).toBe(1);
    expect(await d.items.get(U, asItemId('i1'))).toBeNull();
    expect(await d.chunks.listByItem(U, asItemId('i1'))).toEqual([]);
    expect(await d.keywordIndex.search(U, ['소켓'], 5)).toEqual([]);
    expect(await d.vectors.count(U)).toBe(0);
    expect(await d.blobs.get('blob/u1/x')).toBeNull();
  });
  it('휴지통에 없는 항목은 영구 삭제할 수 없다', async () => {
    const d = await setup();
    expect((await purgeItem(d, me, asItemId('i1'))).ok).toBe(false);
    await trashItem(d, me, asItemId('i1'));
    expect((await purgeItem(d, me, asItemId('i1'))).ok).toBe(true);
  });
});
