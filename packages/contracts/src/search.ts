import { asChunkId, asItemId, asUserId } from '@dmi/core';
import type { ItemLinks, KeywordIndex, VectorIndex } from '@dmi/core';
import { hashVector } from '@dmi/core/testing';

const A = asUserId('u_a');
const B = asUserId('u_b');

export function keywordIndexContract(name: string, make: () => Promise<KeywordIndex>) {
  describe(`KeywordIndex 계약: ${name}`, () => {
    let k: KeywordIndex;
    beforeEach(async () => {
      k = await make();
      await k.index(A, [
        { id: asChunkId('c1'), itemId: asItemId('i1'), text: '소벨 필터로 경계를 검출한다' },
        { id: asChunkId('c2'), itemId: asItemId('i1'), text: '캐니 경계 검출은 두 단계 임계값을 쓴다' },
        { id: asChunkId('c3'), itemId: asItemId('i2'), text: 'Kubernetes cluster setup guide' },
      ]);
      await k.index(B, [{ id: asChunkId('cb'), itemId: asItemId('ib'), text: '남의 경계 검출 노트' }]);
    });
    it('2글자 한국어도 찾고, 다른 사용자 것은 안 나온다 (P9)', async () => {
      const hits = await k.search(A, ['경계'], 10);
      expect(hits.map((h) => h.chunkId).sort()).toEqual(['c1', 'c2']);
      expect(hits.every((h) => h.score > 0)).toBe(true);
    });
    it('낱말을 더 많이 담은 조각이 앞선다', async () => {
      const hits = await k.search(A, ['캐니', '경계'], 10);
      expect(hits[0]?.chunkId).toBe('c2');
    });
    it('영어는 대소문자를 무시한다', async () => {
      expect((await k.search(A, ['kubernetes'], 10)).map((h) => h.itemId)).toEqual(['i2']);
    });
    it('없는 말은 빈 결과, 빈 질문도 빈 결과', async () => {
      expect(await k.search(A, ['파이썬'], 10)).toEqual([]);
      expect(await k.search(A, [], 10)).toEqual([]);
    });
    it('항목을 빼면 사라진다', async () => {
      await k.remove(A, asItemId('i1'));
      expect(await k.search(A, ['경계'], 10)).toEqual([]);
      expect(await k.search(B, ['경계'], 10)).toHaveLength(1);
    });
    it('limit를 지킨다', async () => {
      expect(await k.search(A, ['경계'], 1)).toHaveLength(1);
    });
  });
}

export function vectorIndexContract(name: string, make: () => Promise<VectorIndex>, dimensions = 256) {
  const v = (t: string) => hashVector(t, dimensions);
  describe(`VectorIndex 계약: ${name}`, () => {
    let x: VectorIndex;
    beforeEach(async () => {
      x = await make();
      await x.upsert(A, [
        { id: 'c1', itemId: asItemId('i1'), vector: v('경계 검출 소벨 필터'), kind: 'chunk' },
        { id: 'c2', itemId: asItemId('i2'), vector: v('점심 메뉴 김치찌개'), kind: 'chunk' },
        { id: 'item:i1', itemId: asItemId('i1'), vector: v('영상처리 경계 검출'), kind: 'item' },
      ]);
      await x.upsert(B, [{ id: 'cb', itemId: asItemId('ib'), vector: v('경계 검출 소벨 필터'), kind: 'chunk' }]);
    });
    it('가까운 것이 먼저, 다른 사용자 것은 안 나온다 (P9)', async () => {
      const hits = await x.query(A, v('소벨 경계'), { topK: 5, kind: 'chunk' });
      expect(hits.map((h) => h.id)).toEqual(['c1', 'c2']);
      expect(hits[0]!.score).toBeGreaterThan(hits[1]!.score);
    });
    it('kind로 거른다', async () => {
      expect((await x.query(A, v('경계'), { topK: 5, kind: 'item' })).map((h) => h.id)).toEqual(['item:i1']);
    });
    it('같은 id를 다시 넣으면 덮는다', async () => {
      await x.upsert(A, [{ id: 'c2', itemId: asItemId('i2'), vector: v('소벨 경계 검출 필터'), kind: 'chunk' }]);
      const hits = await x.query(A, v('소벨 경계'), { topK: 5, kind: 'chunk' });
      expect(hits).toHaveLength(2);
    });
    it('항목 벡터를 꺼낸다', async () => {
      const m = await x.getItemVectors(A, [asItemId('i1'), asItemId('i2')]);
      expect(m.size).toBe(1);
      expect(m.get(asItemId('i1'))?.length).toBe(dimensions);
      expect((await x.getItemVectors(B, [asItemId('i1')])).size).toBe(0);
    });
    it('사용자별 개수를 센다', async () => {
      expect(await x.count(A)).toBe(3);
      expect(await x.count(B)).toBe(1);
    });
    it('항목 삭제와 사용자 삭제', async () => {
      await x.removeItem(A, asItemId('i1'), ['c1', 'item:i1']);
      expect((await x.query(A, v('경계'), { topK: 5 })).map((h) => h.id)).toEqual(['c2']);
      await x.removeUser(A);
      expect(await x.query(A, v('경계'), { topK: 5 })).toEqual([]);
      expect(await x.query(B, v('경계'), { topK: 5 })).toHaveLength(1);
    });
  });
}

export function itemLinksContract(name: string, make: () => Promise<ItemLinks>) {
  describe(`ItemLinks 계약: ${name}`, () => {
    it('항목의 연결선을 바꿔 끼우고, 항목을 지우면 양쪽 연결이 사라진다', async () => {
      const l = await make();
      await l.set(A, asItemId('i1'), [{ otherId: asItemId('i2'), score: 0.9 }, { otherId: asItemId('i3'), score: 0.8 }]);
      await l.set(A, asItemId('i1'), [{ otherId: asItemId('i2'), score: 0.91 }]);
      await l.set(B, asItemId('b1'), [{ otherId: asItemId('b2'), score: 0.9 }]);
      expect(await l.list(A)).toEqual([{ itemId: 'i1', otherId: 'i2', score: 0.91 }]);
      await l.set(A, asItemId('i4'), [{ otherId: asItemId('i2'), score: 0.8 }]);
      await l.removeItem(A, asItemId('i2'));
      expect(await l.list(A)).toEqual([]);
      expect(await l.list(B)).toHaveLength(1);
    });
  });
}
