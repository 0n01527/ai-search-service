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
  return { status: res.status, json: text ? JSON.parse(text) : null, cookie: sid ? `__Host-sid=${sid}` : undefined };
}

let owner = '';
beforeAll(async () => {
  await applyD1Migrations(e.DB, e.TEST_MIGRATIONS);
  await createOwner(buildDeps(e as unknown as Record<string, unknown>), { email: 'admin@ex.com', password: 'password1', displayName: '관리자', locale: 'ko' });
  owner = (await call('/api/auth/login', { body: { email: 'admin@ex.com', password: 'password1' } })).cookie!;
});

describe('관리자 API', () => {
  it('초대 코드를 만들어 가입하고, 정지하면 로그인이 거절된다', async () => {
    const inv = await call('/api/admin/invites', { method: 'POST', cookie: owner });
    expect(inv.status).toBe(201);
    const code = inv.json.invite.code as string;
    const s = await call('/api/auth/signup', { body: { code, email: 'm@ex.com', password: 'password2' } });
    expect(s.status).toBe(201);
    const members = (await call('/api/admin/members', { cookie: owner })).json.members as { id: string; email: string }[];
    const m = members.find((x) => x.email === 'm@ex.com')!;
    expect((await call(`/api/admin/members/${m.id}`, { method: 'PATCH', body: { status: 'suspended' }, cookie: owner })).json.member.status).toBe('suspended');
    expect((await call('/api/me', { cookie: s.cookie })).status).toBe(401);
    expect((await call('/api/auth/login', { body: { email: 'm@ex.com', password: 'password2' } })).json.error.code).toBe('ACCOUNT_SUSPENDED');
    const list = (await call('/api/admin/invites', { cookie: owner })).json.invites;
    expect(list[0]).toMatchObject({ code, state: 'used', usedByEmail: 'm@ex.com' });
  });
  it('관리자가 아니면 403, 로그인 안 했으면 401', async () => {
    const inv = (await call('/api/admin/invites', { method: 'POST', cookie: owner })).json.invite.code;
    const m = await call('/api/auth/signup', { body: { code: inv, email: 'm2@ex.com', password: 'password2' } });
    expect((await call('/api/admin/members', { cookie: m.cookie })).status).toBe(403);
    expect((await call('/api/admin/invites', { method: 'POST', cookie: m.cookie })).status).toBe(403);
    expect((await call('/api/admin/members')).status).toBe(401);
  });
  it('새 가입을 막으면 맞는 초대 코드여도 거절', async () => {
    const inv = (await call('/api/admin/invites', { method: 'POST', cookie: owner })).json.invite.code;
    expect((await call('/api/admin/settings', { method: 'PATCH', body: { signupOpen: false }, cookie: owner })).json.settings.signupOpen).toBe(false);
    const r = await call('/api/auth/signup', { body: { code: inv, email: 'm3@ex.com', password: 'password2' } });
    expect(r.json.error.code).toBe('SIGNUP_CLOSED');
    await call('/api/admin/settings', { method: 'PATCH', body: { signupOpen: true }, cookie: owner });
    expect((await call('/api/auth/signup', { body: { code: inv, email: 'm3@ex.com', password: 'password2' } })).status).toBe(201);
  });
  it('소유자 자신은 정지할 수 없다', async () => {
    const me = (await call('/api/me', { cookie: owner })).json.user.id;
    expect((await call(`/api/admin/members/${me}`, { method: 'PATCH', body: { status: 'suspended' }, cookie: owner })).status).toBe(403);
  });
});
