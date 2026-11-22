import { SELF, applyD1Migrations } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { createOwner } from '@dmi/core';
import { buildDeps } from '../src/container';

const e = env as unknown as { DB: D1Database; BLOBS: KVNamespace; TEST_MIGRATIONS: D1Migration[] };
const BASE = 'https://dmi.test';
let cookie = '';
async function call(path: string, init: { method?: string; body?: unknown; raw?: BodyInit; headers?: Record<string, string> } = {}) {
  const res = await SELF.fetch(`${BASE}${path}`, {
    method: init.method ?? (init.body || init.raw ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', 'x-dmi-csrf': '1', cookie, ...init.headers },
    body: init.raw ?? (init.body ? JSON.stringify(init.body) : undefined),
  });
  const sid = (res.headers.get('set-cookie') ?? '').match(/__Host-sid=([^;]*)/u)?.[1];
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, sid };
}
const sha = (c: string) => c.repeat(64);
const meta = (over: Record<string, unknown> = {}) => ({ fileName: 'udp.pdf', mime: 'application/pdf', size: 5, sha256: sha('1'), kind: 'pdf', textLength: 30, ...over });

beforeAll(async () => {
  await applyD1Migrations(e.DB, e.TEST_MIGRATIONS);
  await createOwner(buildDeps(e as unknown as Record<string, unknown>), { email: 'o@ex.com', password: 'password1', displayName: 'O', locale: 'ko' });
  const l = await call('/api/auth/login', { body: { email: 'o@ex.com', password: 'password1' } });
  cookie = `__Host-sid=${l.sid}`;
});

describe('업로드 API (Day 12)', () => {
  it('항목을 만들면 202, 원본은 PUT으로 KV에, 같은 파일은 기존 항목', async () => {
    const r = await call('/api/items', { body: { meta: meta(), chunks: [{ text: 'UDP 소켓 경계', locator: { page: 1 } }] } });
    expect(r.status).toBe(202);
    expect(r.json).toMatchObject({ duplicate: false, needsFile: true, item: { status: 'processing', hasFile: true } });
    const id = r.json.item.id;
    const put = await call(`/api/items/${id}/file`, { method: 'PUT', raw: new Uint8Array([1, 2, 3, 4, 5]), headers: { 'content-type': 'application/pdf', 'content-length': '5' } });
    expect(put.status).toBe(204);
    const kv = await e.BLOBS.getWithMetadata<{ mime: string }>(`blob/${(await call('/api/me')).json.user.id}/${sha('1')}`, 'arrayBuffer');
    expect(new Uint8Array(kv.value!)).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
    expect(kv.metadata?.mime).toBe('application/pdf');
    const again = await call('/api/items', { body: { meta: meta({ fileName: 'copy.pdf' }), chunks: [] } });
    expect(again.status).toBe(200);
    expect(again.json).toMatchObject({ duplicate: true, item: { id } });
    const pre = await call('/api/items/precheck', { body: { sha256: sha('1'), size: 5 } });
    expect(pre.json.duplicate.id).toBe(id);
  });
  it('조각은 바로 FTS5 색인에 들어간다 (트리거)', async () => {
    const { results } = await e.DB.prepare("SELECT c.id FROM chunks_fts f JOIN chunks c ON c.rowid = f.rowid WHERE chunks_fts MATCH '\"소켓 경\"'").all();
    expect(results.length).toBeGreaterThan(0);
  });
  it('25MiB 초과는 413 FILE_TOO_LARGE', async () => {
    const r = await call('/api/items', { body: { meta: meta({ sha256: sha('2'), size: 25 * 1024 * 1024 + 1 }), chunks: [] } });
    expect(r.status).toBe(413);
    expect(r.json.error.code).toBe('FILE_TOO_LARGE');
  });
  it('조각 200개 초과는 스키마에서 거절, 나머지 조각은 이어 받는다', async () => {
    const many = Array.from({ length: 201 }, (_, i) => ({ text: `조각 ${i}` }));
    expect((await call('/api/items', { body: { meta: meta({ sha256: sha('3') }), chunks: many } })).status).toBe(400);
    const r = await call('/api/items', { body: { meta: meta({ sha256: sha('3'), kind: 'text' }), chunks: many.slice(0, 200), storeOriginal: false } });
    const more = await call(`/api/items/${r.json.item.id}/chunks`, { body: { start: 200, chunks: many.slice(200) } });
    expect(more.json).toEqual({ count: 1 });
    const n = await e.DB.prepare('SELECT COUNT(*) AS n FROM chunks WHERE item_id = ?').bind(r.json.item.id).first<{ n: number }>();
    expect(n?.n).toBe(201);
  });
  it('목록은 최신순, 로그인 안 하면 401', async () => {
    const r = await call('/api/items?limit=1');
    expect(r.json.items).toHaveLength(1);
    expect((await call(`/api/items?limit=5&cursor=${encodeURIComponent(r.json.nextCursor)}`)).json.items).toHaveLength(1);
    expect(r.json.nextCursor).toBeTruthy();
    const save = cookie;
    cookie = '';
    expect((await call('/api/items')).status).toBe(401);
    cookie = save;
  });
});
