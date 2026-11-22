import { SELF, applyD1Migrations } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { createOwner, dequantize } from '@dmi/core';
import { buildDeps } from '../src/container';
import { runCloudJobs } from '../src/jobs';

const e = env as unknown as { DB: D1Database; TEST_MIGRATIONS: D1Migration[] };
const BASE = 'https://dmi.test';
let cookie = '';
async function call(path: string, body?: unknown) {
  const res = await SELF.fetch(`${BASE}${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-dmi-csrf': '1', cookie }, body: body ? JSON.stringify(body) : undefined });
  const sid = (res.headers.get('set-cookie') ?? '').match(/__Host-sid=([^;]*)/u)?.[1];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 테스트에서 응답을 자유롭게 들여다본다
  return { status: res.status, json: (await res.json()) as any, sid };
}
const sha = (c: string) => c.repeat(64);
const deps = () => buildDeps(e as unknown as Record<string, unknown>);

beforeAll(async () => {
  await applyD1Migrations(e.DB, e.TEST_MIGRATIONS);
  await createOwner(deps(), { email: 'o@ex.com', password: 'password1', displayName: 'O', locale: 'ko' });
  cookie = `__Host-sid=${(await call('/api/auth/login', { email: 'o@ex.com', password: 'password1' })).sid}`;
  const mk = (s: string, fileName: string, text: string) => call('/api/items', { meta: { fileName, mime: 'text/plain', size: 10, sha256: sha(s), kind: 'text', textLength: text.length }, chunks: [{ text, locator: {} }], storeOriginal: false });
  await mk('1', 'udp.txt', 'UDP 소켓은 데이터 경계가 있다 소켓 프로그래밍');
  await mk('2', 'tcp.txt', 'TCP 소켓은 연결형이다 소켓 프로그래밍');
  await mk('3', 'pasta.txt', '파스타 면은 소금물에 삶는다');
  for (let k = 0; k < 4; k++) await runCloudJobs(deps());
});

describe('GET /api/universe (FR-23)', () => {
  it('우주 단계는 성단 중심만, 임베딩한 항목은 모두 자리가 있다', async () => {
    const r = await call('/api/universe');
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ level: 'universe', total: 3, laidOut: 3 });
    expect(r.json.stars).toBeUndefined();
    expect(r.json.clusters.reduce((s: number, c: { count: number }) => s + c.count, 0)).toBe(3);
  });
  it('전체 별 단계는 좌표·크기·밝기를 준다', async () => {
    const r = await call('/api/universe?level=stars');
    expect(r.json.stars).toHaveLength(3);
    for (const s of r.json.stars) {
      expect(s.provisional).toBe(false);
      expect(Math.hypot(s.pos.x, s.pos.y, s.pos.z)).toBeLessThanOrEqual(110);
      expect(s.brightness).toBe(1);
    }
  });
  it('성단 단계: 없는 성단은 404, id가 없으면 VALIDATION', async () => {
    const u = await call('/api/universe');
    const id = u.json.clusters[0].id;
    const r = await call(`/api/universe?level=cluster&id=${id}`);
    expect(r.json.stars.every((s: { clusterId: string }) => s.clusterId === id)).toBe(true);
    expect((await call('/api/universe?level=cluster&id=nope')).status).toBe(404);
    expect((await call('/api/universe?level=cluster')).json.error.code).toBe('VALIDATION');
    expect((await call('/api/universe?level=galaxy')).json.error.code).toBe('VALIDATION');
  });
  it('재배치용 벡터는 int8 base64로 쪽 단위', async () => {
    const r = await call('/api/universe/vectors?limit=2');
    expect(r.json).toMatchObject({ dim: 256, nextCursor: 2 });
    expect(r.json.items).toHaveLength(2);
    const bytes = Uint8Array.from(atob(r.json.items[0].q8), (ch) => ch.charCodeAt(0));
    const v = dequantize(new Int8Array(bytes.buffer));
    expect(v.length).toBe(256);
    expect(Math.hypot(...v)).toBeCloseTo(1, 3);
    expect((await call('/api/universe/vectors?cursor=2')).json.nextCursor).toBeNull();
  });
  it('PUT /api/universe/layout: 좌표를 저장하고 재배치 기록을 남긴다', async () => {
    const put = async (b: unknown) => {
      const res = await SELF.fetch(`${BASE}/api/universe/layout`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-dmi-csrf': '1', cookie }, body: JSON.stringify(b) });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 테스트
      return { status: res.status, json: (await res.json()) as any };
    };
    const stars = (await call('/api/universe?level=stars')).json.stars as { id: string }[];
    const layouts = stars.map((s, k) => ({ id: s.id, layout: { x: k * 10, y: 1, z: 2, x2: -k, y2: 3 } }));
    const r = await put({ basedOn: 3, method: 'umap', layouts: [...layouts, { id: 'someone-else', layout: layouts[0]!.layout }] });
    expect(r.json).toEqual({ saved: 3 });
    const after = (await call('/api/universe?level=stars')).json.stars as { id: string; pos: { x: number }; pos2: { x: number } }[];
    expect(after.find((s) => s.id === stars[1]!.id)).toMatchObject({ pos: { x: 10 }, pos2: { x: -1 } });
    expect((await call('/api/universe')).json.relayout).toMatchObject({ basedOn: 3, method: 'umap', suggested: false });
    expect((await put({ basedOn: 3, method: 'tsne', layouts })).status).toBe(400);
    expect((await put({ basedOn: 3, method: 'umap', layouts: [{ id: 'x', layout: { x: Number.MAX_VALUE, y: 0, z: 0, x2: 0, y2: 0 } }] })).status).toBe(400);
  });
  it('로그인 안 하면 401', async () => {
    const save = cookie; cookie = '';
    expect((await call('/api/universe')).status).toBe(401);
    cookie = save;
  });
});
