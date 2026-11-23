import { addComment, addShareComment, asCategoryId, asItemId, asUserId, cleanBody, COMMENT, createShare, deleteComment, listComments, listShareComments } from '@dmi/core';
import type { CommentDeps, ShareDeps } from '@dmi/core';
import { aCategory, anItem, aUser, fixedClock, sequentialIds, sequentialTokens } from '@dmi/core/testing';
import { memoryCategories, memoryComments, memoryItems, memoryRateLimiter, memoryShares, memoryUsers } from '@dmi/adapters-local';

const owner = aUser({ id: asUserId('u_o'), role: 'owner', displayName: '도윤' });
const mina = aUser({ id: asUserId('u_m'), role: 'member', displayName: '민아', email: 'm@ex.com' });
const net = asCategoryId('c1');

async function setup() {
  const items = memoryItems();
  const d: CommentDeps & ShareDeps = { items, categories: memoryCategories(items), shares: memoryShares(), users: memoryUsers(), comments: memoryComments(), ids: sequentialIds('c'), tokens: sequentialTokens(), rateLimiter: memoryRateLimiter(), clock: fixedClock() };
  for (const u of [owner, mina]) await d.users.create(u);
  await d.categories.create(aCategory({ id: net, userId: owner.id }));
  await items.create(anItem({ id: asItemId('i1'), userId: owner.id, categoryId: net }));
  await items.create(anItem({ id: asItemId('out'), userId: owner.id, categoryId: null }));
  const s = await createShare(d, owner, { scope: 'category', targetId: net, access: 'link', expires: '7d' });
  if (!s.ok) throw new Error();
  return { d, token: s.value.share.token };
}

describe('댓글 (FR-28)', () => {
  it('게스트 댓글이 주인 화면 목록에 보이고, 스크립트는 글자 그대로 남는다', async () => {
    const { d, token } = await setup();
    const evil = '<script>alert(1)</script><img src=x onerror=alert(2)>';
    const g = await addShareComment(d, token, null, asItemId('i1'), { body: evil, name: '손님' });
    expect(g).toMatchObject({ ok: true, value: { authorKind: 'guest', authorName: '손님', body: evil, authorUserId: null } });
    const m = await addShareComment(d, token, mina, asItemId('i1'), { body: '좋은 자료', name: '무시됨' });
    expect(m).toMatchObject({ ok: true, value: { authorKind: 'member', authorName: '민아' } });
    await addComment(d, owner, asItemId('i1'), '고마워요');
    const list = await listComments(d, owner, asItemId('i1'));
    expect(list.ok && list.value.map((c) => [c.authorKind, c.authorName, c.body])).toEqual([['guest', '손님', evil], ['member', '민아', '좋은 자료'], ['owner', '도윤', '고마워요']]);
    expect((await listShareComments(d, token, null, asItemId('i1'))).ok).toBe(true);
  });
  it('범위 밖 항목·빈 글·이름 없는 게스트는 거절, 주인만 지운다', async () => {
    const { d, token } = await setup();
    expect(await addShareComment(d, token, null, asItemId('out'), { body: '안녕', name: '손님' })).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(await listShareComments(d, token, null, asItemId('out'))).toEqual({ ok: false, error: { code: 'not_found' } });
    expect((await addShareComment(d, token, null, asItemId('i1'), { body: '   ', name: '손님' })).ok).toBe(false);
    expect((await addShareComment(d, token, null, asItemId('i1'), { body: '안녕' })).ok).toBe(false);
    const c = await addShareComment(d, token, null, asItemId('i1'), { body: '광고', name: '스팸' });
    if (!c.ok) throw new Error();
    expect(await deleteComment(d, mina, c.value.id)).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(await deleteComment(d, owner, c.value.id)).toEqual({ ok: true, value: true });
    expect(await listComments(d, mina, asItemId('i1'))).toEqual({ ok: false, error: { code: 'not_found' } });
  });
  it('보이지 않는 제어 문자 빼기·길이 자르기', () => {
    expect(cleanBody('a\u0000b‮c\n\n\n\n\nd\te')).toBe('abc\n\n\nd e');
    expect(cleanBody('x'.repeat(COMMENT.bodyMax + 10))).toHaveLength(COMMENT.bodyMax);
  });
});
