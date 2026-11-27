import { SELF, applyD1Migrations } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { asUserId, createOwner } from '@dmi/core';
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

/** 두 번째 사용자(격리 확인용): 가입 라우트가 없으므로 저장소로 직접 만든다 */
async function makeUser(email: string, password: string, role: 'owner' | 'member' = 'member') {
  const d = buildDeps(e as unknown as Record<string, unknown>);
  await d.users.create({ id: asUserId(`u_${email.split('@')[0]}`), email, displayName: email.split('@')[0]!, role, locale: 'ko', status: 'active', passwordHash: await d.passwords.hash(password), createdAt: Date.now() });
}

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

describe('항목 상세 API (Day 26)', () => {
  it('원본은 inline·attachment로 내려받고, 한글 파일 이름을 지킨다', async () => {
    const r = await call('/api/items', { body: { meta: meta({ sha256: sha('9'), fileName: '소켓 강의.pdf', size: 3 }), chunks: [{ text: '본문' }] } });
    const id = r.json.item.id;
    await call(`/api/items/${id}/file`, { method: 'PUT', raw: new Uint8Array([7, 8, 9]), headers: { 'content-type': 'application/pdf', 'content-length': '3' } });
    const res = await SELF.fetch(`${BASE}/api/items/${id}/file?download=1`, { headers: { cookie } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain("filename*=UTF-8''%EC%86%8C%EC%BC%93%20%EA%B0%95%EC%9D%98.pdf");
    expect(res.headers.get('cache-control')).toBe('private, max-age=300');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([7, 8, 9]));
    const chunks = await call(`/api/items/${id}/chunks`);
    expect(chunks.json.chunks[0].text).toBe('본문');
    expect((await call(`/api/items/${id}/related`)).json.related).toBeInstanceOf(Array);
  });
  it('HTML 원본은 sandbox로 가두고, 다른 사용자는 404', async () => {
    const r = await call('/api/items', { body: { meta: meta({ sha256: sha('8'), fileName: 'evil.html', mime: 'text/html', size: 8, kind: 'text' }), chunks: [{ text: 'x' }] } });
    const id = r.json.item.id;
    await call(`/api/items/${id}/file`, { method: 'PUT', raw: '<b>x</b>', headers: { 'content-type': 'text/html', 'content-length': '8' } });
    const res = await SELF.fetch(`${BASE}/api/items/${id}/file`, { headers: { cookie } });
    expect(res.headers.get('content-security-policy')).toMatch(/^sandbox/u);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    await res.arrayBuffer();
    const save = cookie;
    await makeUser('other@ex.com', 'password2');
    const other = await call('/api/auth/login', { body: { email: 'other@ex.com', password: 'password2' } });
    cookie = `__Host-sid=${other.sid}`;
    expect((await call(`/api/items/${id}`)).status).toBe(404);
    expect((await SELF.fetch(`${BASE}/api/items/${id}/file`, { headers: { cookie } })).status).toBe(404);
    expect((await call(`/api/items/${id}/chunks`)).status).toBe(404);
    cookie = save;
  });
});

describe('편집·휴지통 API (Day 27)', () => {
  it('고치고, 버리고, 영구 삭제하면 D1·FTS·KV에서 사라진다', async () => {
    const r = await call('/api/items', { body: { meta: meta({ sha256: sha('7'), size: 2 }), chunks: [{ text: '교착 상태 회피' }] } });
    const id = r.json.item.id;
    await call(`/api/items/${id}/file`, { method: 'PUT', raw: new Uint8Array([1, 2]), headers: { 'content-type': 'application/pdf', 'content-length': '2' } });
    const p = await call(`/api/items/${id}`, { method: 'PATCH', body: { title: '고친 제목', tags: ['시험'], newCategory: '운영체제' } });
    expect(p.json.item).toMatchObject({ title: '고친 제목', tags: ['시험'] });
    expect((await call(`/api/items/${id}`, { method: 'DELETE' })).status).toBe(400);
    expect((await call(`/api/items/${id}/trash`, { method: 'POST' })).status).toBe(204);
    expect((await call('/api/items?trashed=1')).json.items.map((i: { id: string }) => i.id)).toContain(id);
    expect((await call(`/api/items/${id}`, { method: 'DELETE' })).status).toBe(204);
    expect(await e.DB.prepare('SELECT COUNT(*) AS n FROM chunks WHERE item_id = ?').bind(id).first('n')).toBe(0);
    expect((await e.DB.prepare("SELECT COUNT(*) AS n FROM chunks_fts WHERE chunks_fts MATCH '\"교착 상\"'").first('n'))).toBe(0);
    const me = (await call('/api/me')).json.user.id;
    expect(await e.BLOBS.get(`blob/${me}/${sha('7')}`)).toBeNull();
  });
});

describe('POST /api/items/reclassify (FR-22)', () => {
  it('고른 항목을 재분류 작업으로, 잘못된 본문은 400', async () => {
    const list = await call('/api/items');
    const ids = (list.json.items as { id: string; status: string }[]).filter((i) => i.status === 'ready').map((i) => i.id).slice(0, 2);
    const r = await call('/api/items/reclassify', { method: 'POST', body: { ids: [...ids, 'nope'] } });
    expect(r.status).toBe(200);
    expect(r.json.queued + r.json.skipped).toBe(ids.length + 1);
    expect((await call('/api/items/reclassify', { method: 'POST', body: { ids: [] } })).status).toBe(400);
  });
});
