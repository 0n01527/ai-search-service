import { SELF, applyD1Migrations } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { createOwner } from '@dmi/core';
import { buildDeps } from '../src/container';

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

beforeAll(async () => {
  await applyD1Migrations(e.DB, e.TEST_MIGRATIONS);
  await createOwner(buildDeps(e as unknown as Record<string, unknown>), { email: 'o@ex.com', password: 'password1', displayName: 'O', locale: 'ko' });
  cookie = `__Host-sid=${(await call('/api/auth/login', { email: 'o@ex.com', password: 'password1' })).sid}`;
  const mk = (s: string, fileName: string, chunks: string[]) => call('/api/items', { meta: { fileName, mime: 'text/plain', size: 10, sha256: sha(s), kind: 'text', textLength: 10 }, chunks: chunks.map((text, k) => ({ text, locator: { page: k + 1 } })), storeOriginal: false });
  await mk('1', 'udp.txt', ['서론', 'UDP 소켓은 데이터 경계가 있다']);
  await mk('2', 'pipe.txt', ['pipe 함수는 파일 디스크립터 두 개를 만든다']);
});

describe('GET /api/search (실제 D1 FTS5 + d1-brute 벡터)', () => {
  it('2글자 "소켓"을 찾고 근거 쪽·형광펜 범위를 준다', async () => {
    const r = await call(`/api/search?q=${encodeURIComponent('소켓 찾아줘')}`);
    expect(r.status).toBe(200);
    expect(r.json.parsed.words).toEqual(['소켓']);
    const top = r.json.results[0];
    expect(top.item.fileName).toBe('udp.txt');
    expect(top.evidence.locator).toEqual({ page: 2 });
    expect(top.evidence.snippet.slice(top.evidence.ranges[0].start, top.evidence.ranges[0].end)).toBe('소켓');
    expect(top.matched.keyword).toBe(1);
  });
  it('3글자 이상은 FTS5로, 근거가 다른 문서는 섞이지 않는다', async () => {
    const r = await call(`/api/search?q=${encodeURIComponent('디스크립터')}`);
    expect(r.json.results.map((x: { item: { fileName: string } }) => x.item.fileName)[0]).toBe('pipe.txt');
  });
  it('검색어가 없으면 VALIDATION, 로그인 안 하면 401', async () => {
    expect((await call('/api/search?q=')).json.error.code).toBe('VALIDATION');
    const save = cookie; cookie = '';
    expect((await call('/api/search?q=x')).status).toBe(401);
    cookie = save;
  });
});

describe('POST /api/answer (FR-20, 로컬 규칙 모델)', () => {
  it('찾은 근거로 답하고 같은 질문은 캐시로', async () => {
    const r = await call('/api/answer', { q: 'UDP 소켓 경계 정리해줘' });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ status: 'done', cached: false, provider: 'rules', citations: [1] });
    expect(r.json.sources[0]).toMatchObject({ n: 1, title: 'udp.txt', locator: { page: 2 } });
    const again = await call('/api/answer', { q: 'UDP 소켓 경계 정리해줘?' });
    expect(again.json).toMatchObject({ status: 'done', cached: true });
  });
  it('근거가 없으면 no_sources, 잘못된 본문은 400', async () => {
    expect((await call('/api/answer', { q: '양자역학 파동함수' })).json).toEqual({ status: 'no_sources', sources: [] });
    expect((await call('/api/answer', { q: '' })).status).toBe(400);
    expect((await call('/api/jobs/nope')).status).toBe(404);
  });
});
