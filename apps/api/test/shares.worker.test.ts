import { SELF, applyD1Migrations } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { createOwner } from '@dmi/core';
import { buildDeps } from '../src/container';

const e = env as unknown as { DB: D1Database; TEST_MIGRATIONS: D1Migration[] };
const BASE = 'https://dmi.test';
async function call(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  const res = await SELF.fetch(`${BASE}${path}`, { method: init.method ?? (init.body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', 'x-dmi-csrf': '1', ...(init.cookie ? { cookie: init.cookie } : {}) }, body: init.body ? JSON.stringify(init.body) : undefined });
  const sid = (res.headers.get('set-cookie') ?? '').match(/__Host-sid=([^;]*)/u)?.[1];
  const text = await res.text();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 테스트에서 응답을 자유롭게 들여다본다
  return { status: res.status, json: (text ? JSON.parse(text) : null) as any, cookie: sid ? `__Host-sid=${sid}` : undefined, headers: res.headers };
}

let owner = '', mina = '', jun = '';
let itemId = '';
async function member(email: string) {
  const code = (await call('/api/admin/invites', { method: 'POST', cookie: owner })).json.invite.code;
  return (await call('/api/auth/signup', { body: { code, email, password: 'password2', displayName: email.split('@')[0] } })).cookie!;
}
beforeAll(async () => {
  await applyD1Migrations(e.DB, e.TEST_MIGRATIONS);
  await createOwner(buildDeps(e as unknown as Record<string, unknown>), { email: 'o@ex.com', password: 'password1', displayName: '도윤', locale: 'ko' });
  owner = (await call('/api/auth/login', { body: { email: 'o@ex.com', password: 'password1' } })).cookie!;
  mina = await member('mina@ex.com');
  jun = await member('jun@ex.com');
  itemId = (await call('/api/items', { cookie: owner, body: { meta: { fileName: 'udp.txt', mime: 'text/plain', size: 10, sha256: 'a'.repeat(64), kind: 'text', textLength: 10 }, chunks: [{ text: 'UDP 소켓' }], storeOriginal: false } })).json.item.id;
});

describe('공유 링크 API (FR-26)', () => {
  it('링크가 있는 누구나: 로그인 없이 열리고, 회수하면 410', async () => {
    const r = await call('/api/shares', { cookie: owner, body: { scope: 'item', targetId: itemId, access: 'link', expires: '7d' } });
    expect(r.status).toBe(201);
    expect(r.json.share).toMatchObject({ scope: 'item', targetName: 'udp.txt', access: 'link', state: 'active' });
    const token = r.json.share.path.slice(3);
    expect(token.length).toBeGreaterThanOrEqual(22);
    const open = await call(`/api/s/${token}`);
    expect(open.status).toBe(200);
    expect(open.json.share).toMatchObject({ title: 'udp.txt', ownerName: '도윤', isOwner: false });
    expect(open.headers.get('referrer-policy')).toBe('no-referrer');
    expect(open.headers.get('cache-control')).toBe('no-store');
    expect((await call(`/api/shares/${r.json.share.id}`, { method: 'DELETE', cookie: owner })).status).toBe(204);
    const gone = await call(`/api/s/${token}`);
    expect([gone.status, gone.json.error.code]).toEqual([410, 'SHARE_REVOKED']);
    expect((await call('/api/shares', { cookie: owner })).json.shares[0].state).toBe('revoked');
  });
  it('지정한 회원만: 다른 회원은 404, 로그인 안 하면 401', async () => {
    const r = await call('/api/shares', { cookie: owner, body: { scope: 'item', targetId: itemId, access: 'members', emails: ['mina@ex.com'], expires: '30d' } });
    expect(r.json.share.recipients).toEqual([{ email: 'mina@ex.com', displayName: 'mina' }]);
    const token = r.json.share.path.slice(3);
    expect((await call(`/api/s/${token}`, { cookie: mina })).status).toBe(200);
    expect((await call(`/api/s/${token}`, { cookie: jun })).status).toBe(404);
    const anon = await call(`/api/s/${token}`);
    expect([anon.status, anon.json.error.code]).toEqual([401, 'SHARE_LOGIN_REQUIRED']);
    expect((await call(`/api/s/${token}`, { cookie: owner })).json.share.isOwner).toBe(true);
  });
  it('남의 공유는 회수·목록에 없고, 남의 항목은 공유할 수 없다', async () => {
    const r = await call('/api/shares', { cookie: owner, body: { scope: 'item', targetId: itemId, access: 'link', expires: 'never' } });
    expect((await call(`/api/shares/${r.json.share.id}`, { method: 'DELETE', cookie: mina })).status).toBe(404);
    expect((await call('/api/shares', { cookie: mina })).json.shares).toEqual([]);
    expect((await call('/api/shares', { cookie: mina, body: { scope: 'item', targetId: itemId, access: 'link', expires: '7d' } })).status).toBe(404);
  });
  it('없는 회원 이메일·잘못된 본문·로그인 없이 만들기는 거절', async () => {
    const bad = await call('/api/shares', { cookie: owner, body: { scope: 'item', targetId: itemId, access: 'members', emails: ['nobody@ex.com'], expires: '7d' } });
    expect([bad.status, bad.json.error]).toEqual([404, { code: 'SHARE_MEMBER_NOT_FOUND', params: { email: 'nobody@ex.com' } }]);
    expect((await call('/api/shares', { cookie: owner, body: { scope: 'universe', targetId: itemId, access: 'link', expires: '7d' } })).status).toBe(400);
    expect((await call('/api/shares', { body: { scope: 'item', targetId: itemId, access: 'link', expires: '7d' } })).status).toBe(401);
    expect((await call('/api/s/not-a-real-token-at-all-000')).status).toBe(404);
  });
});

describe('공유로 열기: 범위 밖 항목은 어디서도 안 보인다 (FR-26·33)', () => {
  let token = '', inId = '', outId = '', minaItem = '', shareId = '';
  beforeAll(async () => {
    const mk = async (cookie: string, sha: string, name: string, text: string) => (await call('/api/items', { cookie, body: { meta: { fileName: name, mime: 'text/plain', size: 10, sha256: sha.repeat(64), kind: 'text', textLength: text.length }, chunks: [{ text, locator: { page: 1 } }], storeOriginal: false } })).json.item.id as string;
    inId = await mk(owner, 'b', 'tcp.txt', 'TCP 소켓은 연결형이다');
    outId = await mk(owner, 'c', 'diary.txt', '일기: 소켓 공부하기 싫다');
    const trashId = await mk(owner, 'd', 'old.txt', '소켓 옛날 정리');
    minaItem = await mk(mina, 'e', 'mina.txt', '민아의 소켓 노트');
    const cat = (await call(`/api/items/${inId}`, { method: 'PATCH', cookie: owner, body: { newCategory: '네트워크' } })).json.item.categoryId;
    await call(`/api/items/${trashId}`, { method: 'PATCH', cookie: owner, body: { categoryId: cat } });
    await call(`/api/items/${trashId}/trash`, { method: 'POST', cookie: owner });
    await call(`/api/items/${outId}`, { method: 'PATCH', cookie: owner, body: { newCategory: '일기' } });
    const r = await call('/api/shares', { cookie: owner, body: { scope: 'category', targetId: cat, access: 'link', expires: '7d' } });
    token = r.json.share.path.slice(3);
    shareId = r.json.share.id;
  });
  it('목록·상세에는 범위 안 항목만, 주인의 메모는 빠진다', async () => {
    const list = await call(`/api/s/${token}/items`);
    expect(list.json.items.map((i: { fileName: string }) => i.fileName)).toEqual(['tcp.txt']);
    expect(list.json.items[0]).toMatchObject({ categoryName: '네트워크' });
    expect(list.json.items[0].memo).toBeUndefined();
    const one = await call(`/api/s/${token}/items/${inId}`);
    expect(one.json.chunks[0].text).toBe('TCP 소켓은 연결형이다');
  });
  it('범위 밖·휴지통·남의 항목은 상세·원본·검색 어디서도 404 또는 빠짐', async () => {
    for (const id of [outId, minaItem, itemId]) {
      expect((await call(`/api/s/${token}/items/${id}`)).status).toBe(404);
      expect((await call(`/api/s/${token}/items/${id}/file`)).status).toBe(404);
    }
    const found = await call(`/api/s/${token}/search?q=${encodeURIComponent('소켓')}`);
    expect(found.status).toBe(200);
    expect(found.json.results.map((h: { item: { fileName: string } }) => h.item.fileName)).toEqual(['tcp.txt']);
    expect((await call(`/api/s/${token}/search?q=`)).status).toBe(400);
  });
  it('댓글: 손님은 이름과 함께, 범위 밖엔 못 달고, 주인만 지운다 (FR-28)', async () => {
    const path = `/api/s/${token}/items/${inId}/comments`;
    expect((await call(path, { body: { body: '좋아요' } })).status).toBe(400);
    const g = await call(path, { body: { body: '<b>질문</b> 있어요', name: '민아' } });
    expect(g.status).toBe(201);
    expect(g.json.comment).toMatchObject({ authorKind: 'guest', authorName: '민아', body: '<b>질문</b> 있어요', mine: false });
    expect((await call(`/api/s/${token}/items/${outId}/comments`, { body: { body: 'x', name: '민아' } })).status).toBe(404);
    expect((await call(`/api/s/${token}/items/${outId}/comments`)).status).toBe(404);
    const m = await call(path, { cookie: jun, body: { body: '저도요', name: '가짜이름' } });
    expect(m.json.comment).toMatchObject({ authorKind: 'member', authorName: 'jun', mine: true });
    expect((await call(path)).json.comments.map((c: { body: string }) => c.body)).toEqual(['<b>질문</b> 있어요', '저도요']);
    const own = await call(`/api/items/${inId}/comments`, { cookie: owner });
    expect(own.json.comments).toHaveLength(2);
    expect((await call(`/api/items/${inId}/comments`, { cookie: mina })).status).toBe(404);
    expect((await call(`/api/items/${inId}/comments/${g.json.comment.id}`, { method: 'DELETE', cookie: mina })).status).toBe(404);
    expect((await call(`/api/items/${inId}/comments/${g.json.comment.id}`, { method: 'DELETE', cookie: owner })).status).toBe(204);
    expect((await call(path)).json.comments).toHaveLength(1);
  });
  it('회수하면 목록·검색도 바로 410', async () => {
    await call(`/api/shares/${shareId}`, { method: 'DELETE', cookie: owner });
    expect((await call(`/api/s/${token}/items`)).status).toBe(410);
    expect((await call(`/api/s/${token}/items/${inId}`)).status).toBe(410);
    expect((await call(`/api/s/${token}/search?q=x`)).status).toBe(410);
  });
});

describe('받은 자료함 API (FR-27)', () => {
  let token = '';
  beforeAll(async () => {
    const it = (await call('/api/items', { cookie: owner, body: { meta: { fileName: 'net.txt', mime: 'text/plain', size: 3, sha256: '9'.repeat(64), kind: 'text', textLength: 3 }, chunks: [{ text: '네트워크' }], storeOriginal: false } })).json.item.id;
    const cat = (await call(`/api/items/${it}`, { method: 'PATCH', cookie: owner, body: { newCategory: '받는곳' } })).json.item.categoryId;
    const s = await call('/api/shares', { cookie: owner, body: { scope: 'category', targetId: cat, access: 'link', expires: '7d', canUpload: true } });
    expect(s.json.share.canUpload).toBe(true);
    token = s.json.share.path.slice(3);
  });
  it('게스트가 보내면 승인 전엔 검색에 없고, 원본도 받고, 승인하면 처리 작업이 생긴다', async () => {
    const body = { meta: { fileName: 'hw.txt', mime: 'text/plain', size: 5, sha256: '8'.repeat(64), kind: 'text', textLength: 12 }, chunks: [{ text: '게스트가 보낸 멀티캐스트 과제' }], storeOriginal: true, guestName: '민아', note: '과제' };
    const r = await call(`/api/s/${token}/inbox`, { body });
    expect(r.status).toBe(201);
    const id = r.json.itemId;
    const put = await SELF.fetch(`${BASE}/api/s/${token}/inbox/${id}/file`, { method: 'PUT', headers: { 'content-type': 'text/plain', 'content-length': '5', 'x-dmi-csrf': '1' }, body: 'hello' });
    expect(put.status).toBe(204);
    expect((await call(`/api/search?q=${encodeURIComponent('멀티캐스트')}`, { cookie: owner })).json.results).toEqual([]);
    const box = await call('/api/inbox', { cookie: owner });
    expect(box.json.items.map((x: { item: { id: string }; guestName: string; filePending: boolean }) => [x.item.id, x.guestName, x.filePending])).toEqual([[id, '민아', false]]);
    expect((await call('/api/inbox', { cookie: mina })).json.items).toEqual([]);
    expect((await call(`/api/inbox/${id}/approve`, { method: 'POST', cookie: mina })).status).toBe(404);
    expect((await call(`/api/inbox/${id}/approve`, { method: 'POST', cookie: owner })).status).toBe(204);
    expect((await call(`/api/items/${id}`, { cookie: owner })).json.item.status).not.toBe('inbox');
    expect((await call('/api/inbox', { cookie: owner })).json.items).toEqual([]);
  });
  it('보내기를 켜지 않은 링크·이름 없는 본문은 거절', async () => {
    const plain = await call('/api/shares', { cookie: owner, body: { scope: 'item', targetId: itemId, access: 'link', expires: '7d' } });
    const t2 = plain.json.share.path.slice(3);
    const body = { meta: { fileName: 'x.txt', mime: 'text/plain', size: 1, sha256: '7'.repeat(64), kind: 'text', textLength: 1 }, chunks: [], storeOriginal: false, guestName: '민아' };
    expect((await call(`/api/s/${t2}/inbox`, { body })).json.error.code).toBe('INBOX_CLOSED');
    expect((await call(`/api/s/${token}/inbox`, { body: { ...body, guestName: '' } })).status).toBe(400);
  });
});
