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
