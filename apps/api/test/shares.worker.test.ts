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
