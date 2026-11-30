import { SELF, applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import type { D1Migration } from 'cloudflare:test';
import { createOwner } from '@dmi/core';
import { buildDeps } from '../src/container';

/** API 통합 테스트: 실제 Worker + 로컬 D1 (설계서 12장) */
const e = env as unknown as { DB: D1Database; TEST_MIGRATIONS: D1Migration[] };
const BASE = 'https://dmi.test';
const H = { 'content-type': 'application/json', 'x-dmi-csrf': '1' };

async function call(path: string, init: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {}) {
  const res = await SELF.fetch(`${BASE}${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: { ...H, ...(init.cookie ? { cookie: init.cookie } : {}), ...init.headers },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const set = res.headers.get('set-cookie') ?? '';
  const sid = set.match(/__Host-sid=([^;]*)/u)?.[1];
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, cookie: sid ? `__Host-sid=${sid}` : undefined, setCookie: set, headers: res.headers };
}

beforeAll(async () => {
  await applyD1Migrations(e.DB, e.TEST_MIGRATIONS);
  const d = buildDeps(e as unknown as Record<string, unknown>);
  await createOwner(d, { email: 'owner@ex.com', password: 'password1', displayName: '도윤', locale: 'ko' });
});

describe('로그인 API', () => {
  it('가입 라우트는 없다: 계정은 처음 실행할 때 서버가 만든다', async () => {
    const r = await call('/api/auth/signup', { body: { code: 'X', email: 'a@ex.com', password: 'password2' } });
    expect(r.status).toBe(404);
  });
  it('로그인하면 __Host-sid 쿠키(HttpOnly·Secure·Lax)가 오고 /me가 된다', async () => {
    const r = await call('/api/auth/login', { body: { email: 'owner@ex.com', password: 'password1' } });
    expect(r.status).toBe(200);
    expect(r.setCookie).toMatch(/HttpOnly/u);
    expect(r.setCookie).toMatch(/Secure/u);
    expect(r.setCookie).toMatch(/SameSite=Lax/u);
    const me = await call('/api/me', { cookie: r.cookie });
    expect(me.json.user).toMatchObject({ email: 'owner@ex.com', role: 'owner' });
    expect(me.json.user.passwordHash).toBeUndefined();
  });
  it('같은 와이파이의 휴대폰(http://192.168.x.x)에서도 로그인된다: Secure 없는 dmi-sid 쿠키', async () => {
    const lan = 'http://192.168.0.10:8787';
    const res = await SELF.fetch(`${lan}/api/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ email: 'owner@ex.com', password: 'password1' }) });
    expect(res.status).toBe(200);
    const set = res.headers.get('set-cookie') ?? '';
    expect(set).toMatch(/^dmi-sid=/u);
    expect(set).not.toMatch(/Secure/u);
    expect(set).toMatch(/HttpOnly/u);
    const sid = set.match(/dmi-sid=([^;]*)/u)?.[1];
    const me = await SELF.fetch(`${lan}/api/me`, { headers: { ...H, cookie: `dmi-sid=${sid}` } });
    expect(me.status).toBe(200);
  });
  it('localhost(http)는 브라우저가 안전한 주소로 보므로 __Host-sid·Secure 그대로', async () => {
    const res = await SELF.fetch('http://localhost:8787/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ email: 'owner@ex.com', password: 'password1' }) });
    expect(res.headers.get('set-cookie') ?? '').toMatch(/^__Host-sid=.*Secure/u);
  });
  it('CSRF 헤더가 없거나 다른 사이트 Origin이면 403', async () => {
    const a = await call('/api/auth/login', { body: { email: 'owner@ex.com', password: 'password1' }, headers: { 'x-dmi-csrf': '' } });
    expect(a.json.error.code).toBe('CSRF_REJECTED');
    const b = await call('/api/auth/login', { body: { email: 'owner@ex.com', password: 'password1' }, headers: { origin: 'https://evil.example' } });
    expect(b.status).toBe(403);
    const ok = await call('/api/auth/login', { body: { email: 'owner@ex.com', password: 'password1' }, headers: { origin: BASE } });
    expect(ok.status).toBe(200);
  });
  it('로그인 → 언어 바꾸기 → 로그아웃하면 세션이 끝난다', async () => {
    const l = await call('/api/auth/login', { body: { email: 'owner@ex.com', password: 'password1' } });
    const p = await call('/api/me', { method: 'PATCH', body: { locale: 'en' }, cookie: l.cookie });
    expect(p.json.user.locale).toBe('en');
    const bad = await call('/api/me', { method: 'PATCH', body: { role: 'owner' }, cookie: l.cookie });
    expect(bad.json.error).toEqual({ code: 'VALIDATION', params: { field: 'body' } });
    const out = await call('/api/auth/logout', { method: 'POST', cookie: l.cookie });
    expect(out.status).toBe(204);
    expect((await call('/api/me', { cookie: l.cookie })).status).toBe(401);
  });
  it('세션이 만료되면 401', async () => {
    const l = await call('/api/auth/login', { body: { email: 'owner@ex.com', password: 'password1' } });
    await e.DB.prepare('UPDATE sessions SET expires_at = 1').run();
    expect((await call('/api/me', { cookie: l.cookie })).status).toBe(401);
  });
  it('같은 이메일로 5번 넘게 틀리면 429와 Retry-After', async () => {
    let last = { status: 0, headers: new Headers() };
    for (let i = 0; i < 6; i++) last = await call('/api/auth/login', { body: { email: 'friend@ex.com', password: 'wrong-pass' } });
    expect(last.status).toBe(429);
    expect(Number(last.headers.get('retry-after'))).toBeGreaterThan(0);
  });
  it('잘못된 JSON은 VALIDATION', async () => {
    const res = await SELF.fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: H, body: '{' });
    expect(res.status).toBe(400);
  });
});
