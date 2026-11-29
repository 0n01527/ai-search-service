import { asCategoryId, asChunkId, asItemId, asShareId, asUserId } from '@dmi/core';
import type { Comment, CommentRepository, InboxEntry, InboxRepository, AnswerStore, StoredAnswer, CategoryRepository, ChunkRepository, InviteRepository, ItemRepository, SessionRepository, Share, ShareRepository, UserRepository } from '@dmi/core';
import { aCategory, aChunk, anItem, aUser } from '@dmi/core/testing';

const A = asUserId('u_a');
const B = asUserId('u_b');

export function userRepositoryContract(name: string, make: () => Promise<UserRepository>) {
  describe(`UserRepository 계약: ${name}`, () => {
    let r: UserRepository;
    beforeEach(async () => { r = await make(); });
    it('만들고 이메일·ID로 찾는다 (이메일은 대소문자 무시)', async () => {
      await r.create(aUser({ id: A, email: 'Do@Ex.com' }));
      expect((await r.findByEmail('do@ex.com'))?.id).toBe(A);
      expect((await r.findById(A))?.email.toLowerCase()).toBe('do@ex.com');
      expect(await r.findById(B)).toBeNull();
    });
    it('같은 이메일은 두 번 못 만든다', async () => {
      await r.create(aUser({ id: A, email: 'a@x.com' }));
      await expect(r.create(aUser({ id: B, email: 'A@x.com' }))).rejects.toThrow();
    });
    it('고치고 세고 지운다', async () => {
      await r.create(aUser({ id: A, email: 'a@x.com' }));
      await r.create(aUser({ id: B, email: 'b@x.com', role: 'member' }));
      await r.update(B, { status: 'suspended', displayName: '비' });
      expect((await r.findById(B))?.status).toBe('suspended');
      expect(await r.count()).toBe(2);
      expect((await r.list()).map((u) => u.id).sort()).toEqual([A, B]);
      await r.delete(B);
      expect(await r.count()).toBe(1);
    });
  });
}

export function sessionRepositoryContract(name: string, make: () => Promise<SessionRepository>) {
  describe(`SessionRepository 계약: ${name}`, () => {
    let r: SessionRepository;
    beforeEach(async () => { r = await make(); });
    it('만들고 찾고 지운다', async () => {
      await r.create({ idHash: 'h1', userId: A, createdAt: 1, expiresAt: 100 });
      expect((await r.find('h1'))?.userId).toBe(A);
      await r.delete('h1');
      expect(await r.find('h1')).toBeNull();
    });
    it('사용자의 다른 세션만 지울 수 있다', async () => {
      await r.create({ idHash: 'h1', userId: A, createdAt: 1, expiresAt: 100 });
      await r.create({ idHash: 'h2', userId: A, createdAt: 1, expiresAt: 100 });
      await r.create({ idHash: 'h3', userId: B, createdAt: 1, expiresAt: 100 });
      await r.deleteForUser(A, 'h1');
      expect(await r.find('h1')).not.toBeNull();
      expect(await r.find('h2')).toBeNull();
      expect(await r.find('h3')).not.toBeNull();
    });
  });
}

export function inviteRepositoryContract(name: string, make: () => Promise<InviteRepository>) {
  describe(`InviteRepository 계약: ${name}`, () => {
    let r: InviteRepository;
    beforeEach(async () => { r = await make(); });
    it('초대 코드는 한 번만 쓸 수 있다', async () => {
      await r.create({ code: 'C1', createdBy: A, createdAt: 1, expiresAt: 100, usedBy: null, usedAt: null });
      expect(await r.markUsed('C1', B, 5)).toBe(true);
      expect(await r.markUsed('C1', asUserId('u_c'), 6)).toBe(false);
      const inv = await r.find('C1');
      expect(inv?.usedBy).toBe(B);
      expect(await r.markUsed('NOPE', B, 5)).toBe(false);
      expect(await r.list()).toHaveLength(1);
    });
  });
}

export interface ItemRepoBundle { items: ItemRepository; users?: UserRepository }
export function itemRepositoryContract(name: string, make: () => Promise<ItemRepository>) {
  describe(`ItemRepository 계약: ${name}`, () => {
    let r: ItemRepository;
    beforeEach(async () => { r = await make(); });
    it('사용자 범위 안에서만 읽힌다 (P9)', async () => {
      await r.create(anItem({ id: asItemId('i1'), userId: A }));
      expect(await r.get(A, asItemId('i1'))).not.toBeNull();
      expect(await r.get(B, asItemId('i1'))).toBeNull();
      expect(await r.getMany(B, [asItemId('i1')])).toEqual([]);
      await r.update(B, asItemId('i1'), { title: '남의 것' });
      expect((await r.get(A, asItemId('i1')))?.title).not.toBe('남의 것');
      await r.delete(B, asItemId('i1'));
      expect(await r.get(A, asItemId('i1'))).not.toBeNull();
    });
    it('필드를 그대로 돌려준다', async () => {
      const it0 = anItem({ id: asItemId('i1'), userId: A, tags: ['a', 'b'], entities: ['홍길동'], userEdited: { title: true }, layout: { x: 1, y: 2, z: 3, x2: 4, y2: 5 }, docDate: '2026-11-01', categoryId: asCategoryId('c1') });
      await r.create(it0);
      expect(await r.get(A, asItemId('i1'))).toEqual(it0);
    });
    it('sha256으로 중복을 찾는다 (사용자별)', async () => {
      await r.create(anItem({ id: asItemId('i1'), userId: A, sha256: 'x'.repeat(64) }));
      expect((await r.findBySha(A, 'x'.repeat(64)))?.id).toBe('i1');
      expect(await r.findBySha(B, 'x'.repeat(64))).toBeNull();
    });
    it('목록은 최신순·커서로 넘기고 휴지통·카테고리·종류로 거른다', async () => {
      for (let i = 1; i <= 5; i++) {
        await r.create(anItem({ id: asItemId(`i${i}`), userId: A, createdAt: i * 10, kind: i % 2 ? 'pdf' : 'text', categoryId: i <= 2 ? asCategoryId('c1') : null, trashedAt: i === 5 ? 99 : null, size: 100, tags: i === 3 ? ['중요'] : [] }));
      }
      await r.create(anItem({ id: asItemId('b1'), userId: B, createdAt: 1000 }));
      const p1 = await r.list(A, { limit: 2 });
      expect(p1.items.map((i) => i.id)).toEqual(['i4', 'i3']);
      const p2 = await r.list(A, { limit: 2, cursor: p1.nextCursor });
      expect(p2.items.map((i) => i.id)).toEqual(['i2', 'i1']);
      expect(p2.nextCursor).toBeNull();
      expect((await r.list(A, { trashed: true })).items.map((i) => i.id)).toEqual(['i5']);
      expect((await r.list(A, { categoryId: asCategoryId('c1') })).items).toHaveLength(2);
      expect((await r.list(A, { categoryId: null })).items.map((i) => i.id)).toEqual(['i4', 'i3']);
      expect((await r.list(A, { categoryIds: [asCategoryId('c1'), asCategoryId('zz')] })).items.map((i) => i.id)).toEqual(['i2', 'i1']);
      expect((await r.list(A, { categoryIds: [] })).items).toEqual([]);
      expect((await r.list(A, { kinds: ['pdf'] })).items.map((i) => i.id)).toEqual(['i3', 'i1']);
      expect((await r.list(A, { from: 20, to: 30 })).items.map((i) => i.id)).toEqual(['i3', 'i2']);
      expect((await r.list(A, { tag: '중요' })).items.map((i) => i.id)).toEqual(['i3']);
      expect(await r.stats(A)).toEqual({ count: 5, bytes: 500 });
      expect((await r.statsAll()).get(A)).toEqual({ count: 5, bytes: 500 });
      // 성공 지표: AI가 정리한 것 중 사람이 고친 것 (휴지통 빼고)
      await r.update(A, asItemId('i1'), { aiProvider: 'workers-ai', userEdited: { title: false, category: true, tags: false } });
      await r.update(A, asItemId('i2'), { aiProvider: 'runner' });
      await r.update(A, asItemId('i3'), { aiProvider: 'rules', userEdited: { title: true, category: false, tags: false } });
      expect(await r.correctionStats(A)).toEqual({ classified: 2, edited: 1 });
    });
    it('제목·태그·요약의 낱말로 찾는다 (휴지통·남의 것 제외, 많이 맞은 순)', async () => {
      await r.create(anItem({ id: asItemId('i1'), userId: A, title: 'UDP 소켓 정리', createdAt: 1 }));
      await r.create(anItem({ id: asItemId('i2'), userId: A, title: '메모', tags: ['소켓'], summaryShort: 'UDP 경계', createdAt: 2 }));
      await r.create(anItem({ id: asItemId('i3'), userId: A, title: '소켓 버린 것', trashedAt: 5 }));
      await r.create(anItem({ id: asItemId('b1'), userId: B, title: 'UDP 소켓' }));
      await r.create(anItem({ id: asItemId('i4'), userId: A, title: '100%_할인' }));
      expect(await r.matchMeta(A, ['소켓'], 10)).toEqual(['i2', 'i1']);
      expect((await r.matchMeta(A, ['udp', '소켓', '없는말'], 10))).toEqual(['i2', 'i1']);
      expect(await r.matchMeta(A, ['%'], 10)).toEqual(['i4']);
      expect(await r.matchMeta(A, [], 10)).toEqual([]);
    });
    it('받은 자료함(승인 전)은 목록·메타 검색·우주에 안 나온다', async () => {
      await r.create(anItem({ id: asItemId('ok'), userId: A, title: '소켓 정리' }));
      await r.create(anItem({ id: asItemId('in'), userId: A, title: '소켓 받은 것', status: 'inbox' }));
      expect((await r.list(A, {})).items.map((i) => i.id)).toEqual(['ok']);
      expect(await r.matchMeta(A, ['소켓'], 10)).toEqual(['ok']);
      expect((await r.universeRows(A)).map((x) => x.id)).toEqual(['ok']);
      expect((await r.get(A, asItemId('in')))?.status).toBe('inbox');
    });
    it('우주용 행: 휴지통 제외, 카테고리로 거르고, 좌표만 바꾼다', async () => {
      const c1 = asCategoryId('c1');
      await r.create(anItem({ id: asItemId('i1'), userId: A, title: '가', categoryId: c1, textLength: 900, createdAt: 2 }));
      await r.create(anItem({ id: asItemId('i2'), userId: A, title: '나', categoryId: null, createdAt: 1 }));
      await r.create(anItem({ id: asItemId('i3'), userId: A, categoryId: c1, trashedAt: 5 }));
      await r.create(anItem({ id: asItemId('b1'), userId: B, categoryId: c1 }));
      expect((await r.universeRows(A)).map((x) => x.id)).toEqual(['i2', 'i1']);
      expect(await r.universeRows(A, [c1])).toEqual([{ id: 'i1', title: '가', kind: 'text', categoryId: 'c1', textLength: 900, createdAt: 2, layout: null }]);
      expect((await r.universeRows(A, [null])).map((x) => x.id)).toEqual(['i2']);
      expect((await r.universeRows(A, [c1, null])).map((x) => x.id)).toEqual(['i2', 'i1']);
      expect(await r.universeRows(A, [])).toEqual([]);
      const before = (await r.get(A, asItemId('i1')))!.updatedAt;
      const L = { x: 1.5, y: -2, z: 3, x2: 0.25, y2: -0.5 };
      expect(await r.setLayouts(A, [{ id: asItemId('i1'), layout: L }, { id: asItemId('b1'), layout: L }])).toBe(1);
      expect((await r.get(A, asItemId('i1')))).toMatchObject({ layout: L, updatedAt: before });
      expect((await r.get(B, asItemId('b1')))?.layout).toBeNull();
    });
    it('오래된 휴지통 항목을 찾는다', async () => {
      await r.create(anItem({ id: asItemId('i1'), userId: A, trashedAt: 10 }));
      await r.create(anItem({ id: asItemId('i2'), userId: B, trashedAt: 50 }));
      await r.create(anItem({ id: asItemId('i3'), userId: A, trashedAt: null }));
      expect((await r.trashedBefore(30, 10)).map((i) => i.id)).toEqual(['i1']);
    });
  });
}

export function chunkRepositoryContract(name: string, make: () => Promise<ChunkRepository>) {
  describe(`ChunkRepository 계약: ${name}`, () => {
    let r: ChunkRepository;
    beforeEach(async () => { r = await make(); });
    it('항목별로 순서대로 읽고, 사용자 범위를 지킨다', async () => {
      await r.insertMany([
        aChunk({ id: asChunkId('c2'), itemId: asItemId('i1'), userId: A, ord: 1, text: '둘', locator: { page: 2 } }),
        aChunk({ id: asChunkId('c1'), itemId: asItemId('i1'), userId: A, ord: 0, text: '하나', locator: { page: 1 } }),
        aChunk({ id: asChunkId('c3'), itemId: asItemId('i9'), userId: B, ord: 0, text: '남' }),
      ]);
      expect((await r.listByItem(A, asItemId('i1'))).map((c) => c.text)).toEqual(['하나', '둘']);
      expect((await r.listByItem(A, asItemId('i1')))[1]?.locator).toEqual({ page: 2 });
      expect(await r.getMany(A, [asChunkId('c3')])).toEqual([]);
      expect(await r.listByItem(B, asItemId('i1'))).toEqual([]);
      await r.deleteByItem(B, asItemId('i1'));
      expect(await r.listByItem(A, asItemId('i1'))).toHaveLength(2);
      await r.deleteByItem(A, asItemId('i1'));
      expect(await r.listByItem(A, asItemId('i1'))).toEqual([]);
    });
  });
}

export function categoryRepositoryContract(name: string, make: () => Promise<{ categories: CategoryRepository; items: ItemRepository }>) {
  describe(`CategoryRepository 계약: ${name}`, () => {
    let r: { categories: CategoryRepository; items: ItemRepository };
    beforeEach(async () => { r = await make(); });
    it('만들고 이름 바꾸고 세고 옮기고 지운다, 사용자별로', async () => {
      const c1 = asCategoryId('c1'), c2 = asCategoryId('c2');
      await r.categories.create(aCategory({ id: c1, userId: A, name: '수업' }));
      await r.categories.create(aCategory({ id: c2, userId: A, name: '메모' }));
      await r.categories.create(aCategory({ id: asCategoryId('cb'), userId: B, name: '남' }));
      await r.items.create(anItem({ id: asItemId('i1'), userId: A, categoryId: c1 }));
      await r.items.create(anItem({ id: asItemId('i2'), userId: A, categoryId: c1 }));
      expect((await r.categories.list(A)).map((c) => c.name).sort()).toEqual(['메모', '수업']);
      await r.categories.rename(B, c1, '해킹');
      await r.categories.rename(A, c1, '강의');
      expect((await r.categories.list(A)).find((c) => c.id === c1)?.name).toBe('강의');
      expect((await r.categories.counts(A)).get(c1)).toBe(2);
      expect(await r.categories.moveItems(A, c1, c2)).toBe(2);
      expect((await r.categories.counts(A)).get(c2)).toBe(2);
      await r.categories.delete(A, c1);
      expect(await r.categories.list(A)).toHaveLength(1);
      expect(await r.categories.list(B)).toHaveLength(1);
    });
  });
}

export function shareRepositoryContract(name: string, make: () => Promise<ShareRepository>) {
  describe(`ShareRepository 계약: ${name}`, () => {
    let r: ShareRepository;
    beforeEach(async () => { r = await make(); });
    const S = (over: Partial<Share>): Share => ({ id: asShareId('s1'), token: 'tok-1'.padEnd(22, 'x'), ownerId: A, scope: 'category', targetId: 'c1', access: 'link', memberIds: [], canUpload: false, expiresAt: null, createdAt: 1, revokedAt: null, ...over });
    it('토큰으로 찾고, 주인 범위로만 목록·조회한다', async () => {
      await r.create(S({}));
      await r.create(S({ id: asShareId('s2'), token: 'tok-2'.padEnd(22, 'x'), access: 'members', memberIds: [B], expiresAt: 99, createdAt: 2, scope: 'item', targetId: 'i9' }));
      await r.create(S({ id: asShareId('s3'), token: 'tok-3'.padEnd(22, 'x'), ownerId: B }));
      expect(await r.byToken('tok-2'.padEnd(22, 'x'))).toEqual(S({ id: asShareId('s2'), token: 'tok-2'.padEnd(22, 'x'), access: 'members', memberIds: [B], expiresAt: 99, createdAt: 2, scope: 'item', targetId: 'i9' }));
      expect(await r.byToken('nope')).toBeNull();
      expect((await r.listByOwner(A)).map((s) => s.id)).toEqual(['s2', 's1']);
      expect(await r.get(B, asShareId('s1'))).toBeNull();
    });
    it('토큰은 겹칠 수 없다', async () => {
      await r.create(S({}));
      await expect(r.create(S({ id: asShareId('s9') }))).rejects.toThrow();
    });
    it('회수는 한 번만, 주인만', async () => {
      await r.create(S({}));
      expect(await r.revoke(B, asShareId('s1'), 5)).toBe(false);
      expect(await r.revoke(A, asShareId('s1'), 5)).toBe(true);
      expect(await r.revoke(A, asShareId('s1'), 6)).toBe(false);
      expect((await r.get(A, asShareId('s1')))?.revokedAt).toBe(5);
      await r.deleteByOwner(A);
      expect(await r.listByOwner(A)).toEqual([]);
    });
  });
}

export function answerStoreContract(name: string, make: () => Promise<AnswerStore>) {
  describe(`AnswerStore 계약: ${name}`, () => {
    it('키로 저장·조회하고, 다른 사용자 것은 보이지 않는다', async () => {
      const s = await make();
      const a: StoredAnswer = { key: 'ans:1', userId: A, answer: 'UDP는 경계가 있다 [1]', citations: [1], chunkIds: ['c1', 'c2'], locale: 'ko', provider: 'runner', model: 'sonnet', inputTokens: 900, outputTokens: 120, createdAt: 5 };
      await s.put(a);
      expect(await s.get(A, 'ans:1')).toEqual(a);
      expect(await s.get(B, 'ans:1')).toBeNull();
      await s.put({ ...a, answer: '바뀐 답' });
      expect((await s.get(A, 'ans:1'))?.answer).toBe('바뀐 답');
      await s.deleteByUser(A);
      expect(await s.get(A, 'ans:1')).toBeNull();
    });
  });
}

export function inboxRepositoryContract(name: string, make: () => Promise<InboxRepository>) {
  describe(`InboxRepository 계약: ${name}`, () => {
    it('추가·조회·목록(최근 것부터)·원본 대기 표시·지우기, 다른 사용자는 못 본다', async () => {
      const r = await make();
      const e = (id: string, at: number, u = A): InboxEntry => ({ itemId: asItemId(id), userId: u, shareId: asShareId('s1'), guestName: '민아', note: '과제 자료', needsExtraction: false, filePending: true, createdAt: at });
      await r.add(e('i1', 1)); await r.add(e('i2', 2)); await r.add(e('b1', 3, B));
      expect((await r.list(A)).map((x) => x.itemId)).toEqual(['i2', 'i1']);
      expect(await r.get(B, asItemId('i1'))).toBeNull();
      await r.setFilePending(A, asItemId('i1'), false);
      expect(await r.get(A, asItemId('i1'))).toEqual({ ...e('i1', 1), filePending: false });
      await r.remove(B, asItemId('i1'));
      expect(await r.get(A, asItemId('i1'))).not.toBeNull();
      await r.remove(A, asItemId('i1'));
      expect((await r.list(A)).map((x) => x.itemId)).toEqual(['i2']);
    });
  });
}

export function commentRepositoryContract(name: string, make: () => Promise<CommentRepository>) {
  describe(`CommentRepository 계약: ${name}`, () => {
    it('항목별 오래된 순, 주인만 지우고, 항목째 지운다', async () => {
      const r = await make();
      const c = (id: string, at: number, over: Partial<Comment> = {}): Comment => ({ id, userId: A, itemId: asItemId('i1'), authorKind: 'guest', authorName: '민아', authorUserId: null, shareId: asShareId('s1'), body: '좋아요', createdAt: at, ...over });
      await r.add(c('c2', 2)); await r.add(c('c1', 1, { authorKind: 'owner', authorUserId: A, shareId: null })); await r.add(c('c3', 3, { itemId: asItemId('i2') })); await r.add(c('b1', 1, { userId: B }));
      expect((await r.list(A, asItemId('i1'))).map((x) => x.id)).toEqual(['c1', 'c2']);
      expect((await r.list(A, asItemId('i1')))[0]).toEqual(c('c1', 1, { authorKind: 'owner', authorUserId: A, shareId: null }));
      expect(await r.remove(B, 'c2')).toBe(false);
      expect(await r.remove(A, 'c2')).toBe(true);
      await r.removeByItem(A, asItemId('i2'));
      expect(await r.list(A, asItemId('i2'))).toEqual([]);
      expect(await r.list(B, asItemId('i1'))).toHaveLength(1);
    });
  });
}
