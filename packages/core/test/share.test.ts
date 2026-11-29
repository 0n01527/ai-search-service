import { asCategoryId, asItemId, asShareId, asUserId, createShare, listShares, resolveShare, revokeShare, SHARE, MS } from '@dmi/core';
import type { ShareDeps } from '@dmi/core';
import { aCategory, anItem, aUser, fixedClock, sequentialIds, sequentialTokens } from '@dmi/core/testing';
import { memoryCategories, memoryItems, memoryShares, memoryUsers } from '@dmi/adapters-local';

const NOW = Date.UTC(2026, 10, 23);
const owner = aUser({ id: asUserId('u_o'), email: 'o@ex.com', role: 'owner', displayName: '도윤' });
const mina = aUser({ id: asUserId('u_m'), email: 'mina@ex.com', role: 'member', displayName: '민아' });
const jun = aUser({ id: asUserId('u_j'), email: 'jun@ex.com', role: 'member', displayName: '준' });
const net = asCategoryId('c_net'), sock = asCategoryId('c_sock');

async function setup() {
  const items = memoryItems();
  const clock = fixedClock(NOW);
  const d: ShareDeps & { clock: ReturnType<typeof fixedClock> } = { shares: memoryShares(), users: memoryUsers(), items, categories: memoryCategories(items), tokens: sequentialTokens(), ids: sequentialIds('sh'), clock };
  for (const u of [owner, mina, jun]) await d.users.create(u);
  await d.categories.create(aCategory({ id: net, userId: owner.id, name: '네트워크' }));
  await d.categories.create(aCategory({ id: sock, userId: owner.id, name: '소켓', parentId: net }));
  await d.items.create(anItem({ id: asItemId('i1'), userId: owner.id, title: 'UDP 정리', categoryId: sock }));
  await d.items.create(anItem({ id: asItemId('i_gone'), userId: owner.id, title: '버린 것', trashedAt: 1 }));
  return d;
}

describe('공유 링크 만들기 (FR-26)', () => {
  it('카테고리를 링크가 있는 누구나에게, 7일 뒤 만료', async () => {
    const d = await setup();
    const r = await createShare(d, owner, { scope: 'category', targetId: net, access: 'link', expires: '7d' });
    if (!r.ok) throw new Error(r.error.code);
    expect(r.value).toMatchObject({ targetName: '네트워크', state: 'active', recipients: [], share: { scope: 'category', access: 'link', expiresAt: NOW + 7 * MS.day, revokedAt: null } });
    expect(r.value.share.token.length).toBeGreaterThanOrEqual(22);
  });
  it('지정한 회원에게: 이메일로 찾고, 없는 회원·나 자신은 거절', async () => {
    const d = await setup();
    const r = await createShare(d, owner, { scope: 'item', targetId: 'i1', access: 'members', emails: [' MINA@ex.com ', 'mina@ex.com'], expires: 'never' });
    if (!r.ok) throw new Error(r.error.code);
    expect(r.value.recipients).toEqual([{ id: 'u_m', email: 'mina@ex.com', displayName: '민아' }]);
    expect(r.value.share.expiresAt).toBeNull();
    expect(await createShare(d, owner, { scope: 'item', targetId: 'i1', access: 'members', emails: ['who@ex.com'], expires: '7d' })).toEqual({ ok: false, error: { code: 'SHARE_MEMBER_NOT_FOUND', params: { email: 'who@ex.com' } } });
    expect((await createShare(d, owner, { scope: 'item', targetId: 'i1', access: 'members', emails: ['o@ex.com'], expires: '7d' })).ok).toBe(false);
    expect(await createShare(d, owner, { scope: 'item', targetId: 'i1', access: 'members', emails: [], expires: '7d' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });
  it('남의 것·휴지통 항목·없는 카테고리는 공유할 수 없다', async () => {
    const d = await setup();
    expect(await createShare(d, mina, { scope: 'category', targetId: net, access: 'link', expires: '7d' })).toEqual({ ok: false, error: { code: 'not_found' } });
    expect((await createShare(d, owner, { scope: 'item', targetId: 'i_gone', access: 'link', expires: '7d' })).ok).toBe(false);
    expect((await createShare(d, owner, { scope: 'category', targetId: 'nope', access: 'link', expires: '7d' })).ok).toBe(false);
  });
  it(`열린 링크는 ${SHARE.maxActive}개까지`, async () => {
    const d = await setup();
    for (let k = 0; k < SHARE.maxActive; k++) await createShare(d, owner, { scope: 'item', targetId: 'i1', access: 'link', expires: '7d' });
    expect(await createShare(d, owner, { scope: 'item', targetId: 'i1', access: 'link', expires: '7d' })).toEqual({ ok: false, error: { code: 'SHARE_LIMIT', params: { limit: SHARE.maxActive } } });
  });
});

describe('공유 링크 열기·목록·회수', () => {
  it('만료·회수된 링크는 거절한다', async () => {
    const d = await setup();
    const a = await createShare(d, owner, { scope: 'category', targetId: net, access: 'link', expires: '7d' });
    const b = await createShare(d, owner, { scope: 'category', targetId: net, access: 'link', expires: '30d' });
    if (!a.ok || !b.ok) throw new Error();
    expect((await resolveShare(d, a.value.share.token, null)).ok).toBe(true);
    d.clock.set(NOW + 7 * MS.day);
    expect(await resolveShare(d, a.value.share.token, null)).toEqual({ ok: false, error: { code: 'SHARE_EXPIRED' } });
    expect((await revokeShare(d, owner, b.value.share.id)).ok).toBe(true);
    expect(await resolveShare(d, b.value.share.token, null)).toEqual({ ok: false, error: { code: 'SHARE_REVOKED' } });
    expect((await listShares(d, owner)).map((v) => v.state)).toEqual(['revoked', 'expired']);
  });
  it('지정하지 않은 회원은 열 수 없고, 로그인하지 않았으면 로그인하라고 한다', async () => {
    const d = await setup();
    const r = await createShare(d, owner, { scope: 'item', targetId: 'i1', access: 'members', emails: ['mina@ex.com'], expires: '7d' });
    if (!r.ok) throw new Error();
    const t = r.value.share.token;
    expect((await resolveShare(d, t, mina)).ok).toBe(true);
    expect(await resolveShare(d, t, jun)).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(await resolveShare(d, t, null)).toEqual({ ok: false, error: { code: 'SHARE_LOGIN_REQUIRED' } });
    expect((await resolveShare(d, t, owner)).ok).toBe(true);
  });
  it('카테고리 공유는 자식 카테고리까지, 없는 토큰·이상한 토큰은 404', async () => {
    const d = await setup();
    const r = await createShare(d, owner, { scope: 'category', targetId: net, access: 'link', expires: '7d' });
    if (!r.ok) throw new Error();
    const o = await resolveShare(d, r.value.share.token, null);
    if (!o.ok) throw new Error();
    expect(o.value).toMatchObject({ title: '네트워크', categoryIds: [net, sock], item: null, owner: { id: 'u_o' } });
    expect(await resolveShare(d, 'x'.repeat(30), null)).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(await resolveShare(d, "' OR 1=1 --", null)).toEqual({ ok: false, error: { code: 'not_found' } });
  });
  it('공유한 항목을 휴지통에 넣거나 주인이 정지되면 열리지 않는다', async () => {
    const d = await setup();
    const r = await createShare(d, owner, { scope: 'item', targetId: 'i1', access: 'link', expires: '7d' });
    if (!r.ok) throw new Error();
    await d.items.update(owner.id, asItemId('i1'), { trashedAt: NOW });
    expect((await resolveShare(d, r.value.share.token, null)).ok).toBe(false);
    expect((await listShares(d, owner))[0]!.targetName).toBeNull();
    await d.items.update(owner.id, asItemId('i1'), { trashedAt: null });
    await d.users.update(owner.id, { status: 'suspended' });
    expect(await resolveShare(d, r.value.share.token, null)).toEqual({ ok: false, error: { code: 'not_found' } });
  });
  it('남의 링크는 회수할 수 없다', async () => {
    const d = await setup();
    const r = await createShare(d, owner, { scope: 'item', targetId: 'i1', access: 'link', expires: '7d' });
    if (!r.ok) throw new Error();
    expect(await revokeShare(d, mina, r.value.share.id)).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(await revokeShare(d, owner, asShareId('nope'))).toEqual({ ok: false, error: { code: 'not_found' } });
  });
});

describe('공유 범위 안에서 읽기 (OpenShare)', () => {
  it('카테고리 공유: 자식 카테고리 항목까지, 다른 카테고리·휴지통은 밖', async () => {
    const { getShareItem, inShare, listShareItems } = await import('@dmi/core');
    const d = await setup();
    await d.items.create(anItem({ id: asItemId('i_out'), userId: owner.id, title: '요리', categoryId: null }));
    await d.items.create(anItem({ id: asItemId('i_trash'), userId: owner.id, title: '버림', categoryId: net, trashedAt: 5 }));
    const r = await createShare(d, owner, { scope: 'category', targetId: net, access: 'link', expires: '7d' });
    if (!r.ok) throw new Error();
    const o = await resolveShare(d, r.value.share.token, null);
    if (!o.ok) throw new Error();
    expect((await listShareItems(d, o.value, {})).items.map((i) => i.id)).toEqual(['i1']);
    expect(await getShareItem(d, o.value, asItemId('i1'))).not.toBeNull();
    expect(await getShareItem(d, o.value, asItemId('i_out'))).toBeNull();
    expect(await getShareItem(d, o.value, asItemId('i_trash'))).toBeNull();
    // 다른 사람의 같은 id는 주인 범위로만 찾으므로 닿지 않는다
    expect(inShare(o.value, anItem({ id: asItemId('i1'), userId: mina.id, categoryId: net }))).toBe(false);
  });
  it('항목 공유: 그 항목 하나만', async () => {
    const { getShareItem, listShareItems } = await import('@dmi/core');
    const d = await setup();
    await d.items.create(anItem({ id: asItemId('i2'), userId: owner.id, categoryId: sock }));
    const r = await createShare(d, owner, { scope: 'item', targetId: 'i1', access: 'link', expires: '7d' });
    if (!r.ok) throw new Error();
    const o = await resolveShare(d, r.value.share.token, null);
    if (!o.ok) throw new Error();
    expect((await listShareItems(d, o.value, {})).items.map((i) => i.id)).toEqual(['i1']);
    expect(await getShareItem(d, o.value, asItemId('i2'))).toBeNull();
  });
});
