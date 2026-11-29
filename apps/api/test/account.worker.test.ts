import { SELF, applyD1Migrations } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { createOwner } from '@dmi/core';
import { buildDeps } from '../src/container';

const e = env as unknown as { DB: D1Database; BLOBS: KVNamespace; TEST_MIGRATIONS: D1Migration[] };
const BASE = 'https://dmi.test';
async function call(path: string, init: { method?: string; body?: unknown; raw?: BodyInit; type?: string; cookie?: string } = {}) {
  const res = await SELF.fetch(`${BASE}${path}`, {
    method: init.method ?? (init.body || init.raw ? 'POST' : 'GET'),
    headers: { 'content-type': init.type ?? 'application/json', 'x-dmi-csrf': '1', ...(init.cookie ? { cookie: init.cookie } : {}) },
    body: init.raw ?? (init.body ? JSON.stringify(init.body) : undefined),
  });
  const sid = (res.headers.get('set-cookie') ?? '').match(/__Host-sid=([^;]*)/u)?.[1];
  const text = await res.text();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 테스트에서 응답을 자유롭게 들여다본다
  return { status: res.status, json: (text ? JSON.parse(text) : null) as any, cookie: sid ? `__Host-sid=${sid}` : undefined, setCookie: res.headers.get('set-cookie') ?? '' };
}

let owner = '';
beforeAll(async () => {
  await applyD1Migrations(e.DB, e.TEST_MIGRATIONS);
  await createOwner(buildDeps(e as unknown as Record<string, unknown>), { email: 'o@ex.com', password: 'password1', displayName: '도윤', locale: 'ko' });
  owner = (await call('/api/auth/login', { body: { email: 'o@ex.com', password: 'password1' } })).cookie!;
});

describe('계정 관리 API (FR-37)', () => {
  it('비밀번호 바꾸기: 틀리면 403(세션 유지), 맞으면 다른 기기 세션이 끊긴다', async () => {
    const other = (await call('/api/auth/login', { body: { email: 'o@ex.com', password: 'password1' } })).cookie!;
    const wrong = await call('/api/me/password', { cookie: owner, body: { current: 'nope', next: 'password3' } });
    expect([wrong.status, wrong.json.error.code]).toEqual([403, 'WRONG_PASSWORD']);
    expect((await call('/api/me', { cookie: owner })).status).toBe(200);
    expect((await call('/api/me/password', { cookie: owner, body: { current: 'password1', next: 'password3' } })).status).toBe(204);
    expect((await call('/api/me', { cookie: owner })).status).toBe(200);
    expect((await call('/api/me', { cookie: other })).status).toBe(401);
    expect((await call('/api/auth/login', { body: { email: 'o@ex.com', password: 'password3' } })).status).toBe(200);
  });
});
