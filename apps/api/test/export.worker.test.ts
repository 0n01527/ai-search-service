import { SELF, applyD1Migrations } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { createOwner } from '@dmi/core';
import { exportManifestDto } from '@dmi/api-contract';
import { buildDeps } from '../src/container';

const e = env as unknown as { DB: D1Database; TEST_MIGRATIONS: D1Migration[] };
const BASE = 'https://dmi.test';
async function call(path: string, init: { method?: string; body?: unknown; raw?: BodyInit; cookie?: string } = {}) {
  const res = await SELF.fetch(`${BASE}${path}`, { method: init.method ?? (init.body || init.raw ? 'POST' : 'GET'), headers: { 'content-type': init.raw ? 'text/plain' : 'application/json', 'x-dmi-csrf': '1', ...(init.cookie ? { cookie: init.cookie } : {}) }, body: init.raw ?? (init.body ? JSON.stringify(init.body) : undefined) });
  const sid = (res.headers.get('set-cookie') ?? '').match(/__Host-sid=([^;]*)/u)?.[1];
  return { res, cookie: sid ? `__Host-sid=${sid}` : undefined };
}
const hex = async (b: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');

let owner = '';
beforeAll(async () => {
  await applyD1Migrations(e.DB, e.TEST_MIGRATIONS);
  await createOwner(buildDeps(e as unknown as Record<string, unknown>), { email: 'o@ex.com', password: 'password1', displayName: '도윤', locale: 'ko' });
  owner = (await call('/api/auth/login', { body: { email: 'o@ex.com', password: 'password1' } })).cookie!;
});

describe('내보내기 목록 API (FR-31)', () => {
  it('형식 검사를 통과하고, 원본을 받으면 목록의 sha256과 같다. 휴지통·로그인 없음은 빠진다', async () => {
    const bodies = ['UDP 소켓 정리', 'TCP 스트림'];
    const ids: string[] = [];
    for (const b of bodies) {
      const bytes = new TextEncoder().encode(b);
      const sha = await hex(bytes.buffer as ArrayBuffer);
      const it = await (await call('/api/items', { cookie: owner, body: { meta: { fileName: `${b}.txt`, mime: 'text/plain', size: bytes.length, sha256: sha, kind: 'text', textLength: b.length }, chunks: [{ text: b }], storeOriginal: true } })).res.json() as { item: { id: string } };
      await call(`/api/items/${it.item.id}/file`, { method: 'PUT', cookie: owner, raw: b });
      ids.push(it.item.id);
    }
    await call(`/api/items/${ids[0]}`, { method: 'PATCH', cookie: owner, body: { newCategory: '네트워크' } });
    const gone = await (await call('/api/items', { cookie: owner, body: { meta: { fileName: 'old.txt', mime: 'text/plain', size: 1, sha256: '9'.repeat(64), kind: 'text', textLength: 1 }, chunks: [{ text: 'x' }], storeOriginal: false } })).res.json() as { item: { id: string } };
    await call(`/api/items/${gone.item.id}/trash`, { method: 'POST', cookie: owner });

    const { res } = await call('/api/export', { cookie: owner });
    expect(res.headers.get('cache-control')).toBe('no-store');
    const m = exportManifestDto.parse(await res.json());
    expect(m.items.map((i) => i.id).sort()).toEqual([...ids].sort());
    expect(m.categories).toEqual([{ path: ['네트워크'], color: expect.any(String) }]);
    expect(m.items.find((i) => i.id === ids[0])!.category).toEqual(['네트워크']);
    for (const it of m.items) {
      expect(it.hasFile).toBe(true);
      const f = await call(`/api/items/${it.id}/file`, { cookie: owner });
      expect(await hex(await f.res.arrayBuffer())).toBe(it.sha256);
    }
    expect((await call('/api/export')).res.status).toBe(401);
  });
});

describe('공유 대상 대체 경로 (Web Share Target)', () => {
  it('서비스 워커가 없을 때 온 공유는 본문을 받지 않고 /share로 돌려보낸다', async () => {
    const form = new FormData();
    form.append('files', new Blob(['비밀 메모']), 'memo.txt');
    const res = await SELF.fetch(`${BASE}/share-target`, { method: 'POST', body: form, redirect: 'manual' });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/share?error=nosw');
  });
});

describe('보안 헤더 (Day 58)', () => {
  it('API 응답은 sandbox CSP·no-referrer·nosniff·same-origin 자원', async () => {
    const r = await SELF.fetch(`${BASE}/api/health`);
    expect(r.headers.get('content-security-policy')).toMatch(/^sandbox; default-src 'none'/u);
    expect(r.headers.get('referrer-policy')).toBe('no-referrer');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('cross-origin-resource-policy')).toBe('same-origin');
  });
});
