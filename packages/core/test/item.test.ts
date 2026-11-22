import { asCategoryId, asChunkId, asItemId, asUserId, getItem, getItemChunks, getRelatedItems } from '@dmi/core';
import { aChunk, anItem, aUser, hashVector } from '@dmi/core/testing';
import { memoryChunks, memoryItems, memoryVectorIndex } from '@dmi/adapters-local';

const U = asUserId('u1'), O = asUserId('u2');
async function setup() {
  const d = { items: memoryItems(), chunks: memoryChunks(), vectors: memoryVectorIndex() };
  const add = async (id: string, text: string, user = U, over = {}) => {
    await d.items.create(anItem({ id: asItemId(id), userId: user, ...over }));
    await d.vectors.upsert(user, [{ id: `item:${id}`, itemId: asItemId(id), vector: hashVector(text, 256), kind: 'item' }]);
  };
  await add('a', 'UDP 소켓 경계 데이터그램');
  await add('b', 'UDP 소켓 데이터그램 sendto');
  await add('c', '김치찌개 점심 메뉴');
  await add('t', 'UDP 소켓 경계', U, { trashedAt: 5 });
  await add('x', 'UDP 소켓 경계 데이터그램', O);
  return d;
}

describe('항목 상세 (FR-19)', () => {
  it('비슷한 자료는 항목 벡터로, 자기 자신·휴지통·남의 것은 빼고', async () => {
    const d = await setup();
    const r = await getRelatedItems(d, aUser({ id: U }), asItemId('a'));
    expect(r.map((x) => x.item.id)[0]).toBe('b');
    expect(r.map((x) => x.item.id)).not.toContain('a');
    expect(r.map((x) => x.item.id)).not.toContain('t');
    expect(r.map((x) => x.item.id)).not.toContain('x');
  });
  it('벡터가 없으면 같은 카테고리의 최근 항목', async () => {
    const d = await setup();
    await d.items.create(anItem({ id: asItemId('n1'), userId: U, categoryId: asCategoryId('k'), createdAt: 1 }));
    await d.items.create(anItem({ id: asItemId('n2'), userId: U, categoryId: asCategoryId('k'), createdAt: 2 }));
    expect((await getRelatedItems(d, aUser({ id: U }), asItemId('n1'))).map((x) => x.item.id)).toEqual(['n2']);
  });
  it('다른 사용자 항목·조각은 null (404)', async () => {
    const d = await setup();
    await d.chunks.insertMany([aChunk({ id: asChunkId('x:0'), itemId: asItemId('x'), userId: O })]);
    expect(await getItem(d, aUser({ id: U }), asItemId('x'))).toBeNull();
    expect(await getItemChunks(d, aUser({ id: U }), asItemId('x'))).toBeNull();
    expect(await getRelatedItems(d, aUser({ id: U }), asItemId('x'))).toEqual([]);
  });
});
