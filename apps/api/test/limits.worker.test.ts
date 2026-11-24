import { applyD1Migrations } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { createOwner, LIMITS, estimateNeurons } from '@dmi/core';
import { createApp } from '../src/app';
import { buildDeps } from '../src/container';
import { runCloudJobs } from '../src/jobs';

/**
 * 무료 한도 리허설 (Day 58, NFR-05~07). 진짜 D1 어댑터를 세는 프록시로 감싸
 * 요청 한 번(= Worker 호출 한 번)마다 D1 질의 수·쓴 행·읽은 행, KV 쓰기를 잰다.
 * 결과 숫자는 docs/eval/free-limits.md에 옮겼다.
 */
const e = env as unknown as { DB: D1Database; BLOBS: KVNamespace; TEST_MIGRATIONS: D1Migration[] } & Record<string, unknown>;

const meter = { queries: 0, written: 0, read: 0, kvPut: 0, kvDel: 0 };
const reset = () => Object.assign(meter, { queries: 0, written: 0, read: 0, kvPut: 0, kvDel: 0 });
function count(r: unknown) {
  const m = (r as { meta?: { rows_written?: number; rows_read?: number } } | null)?.meta;
  if (m) { meter.written += m.rows_written ?? 0; meter.read += m.rows_read ?? 0; }
  return r;
}
function wrapStmt(s: D1PreparedStatement): D1PreparedStatement {
  return new Proxy(s, {
    get(t, k) {
      if (k === 'bind') return (...a: unknown[]) => wrapStmt(t.bind(...a));
      if (k === 'run' || k === 'all') return async () => { meter.queries++; return count(await (t[k] as () => Promise<unknown>).call(t)); };
      if (k === 'first') return async (col?: string) => { meter.queries++; const r = await t.all(); count(r); const row = r.results[0] ?? null; return col && row ? (row as Record<string, unknown>)[col] : row; };
      if (k === 'raw') return async () => { meter.queries++; return t.raw(); };
      const v = Reflect.get(t, k) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
    },
  });
}
const db = new Proxy(e.DB, {
  get(t, k) {
    if (k === 'prepare') return (sql: string) => wrapStmt(t.prepare(sql));
    if (k === 'batch') return async (stmts: D1PreparedStatement[]) => { meter.queries += stmts.length; const rs = await t.batch(stmts.map((s) => ((s as unknown as { __target?: D1PreparedStatement }).__target ?? s))); rs.forEach(count); return rs; };
    const v = Reflect.get(t, k) as unknown;
    return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
  },
});
const kv = new Proxy(e.BLOBS, {
  get(t, k) {
    if (k === 'put') return async (...a: Parameters<KVNamespace['put']>) => { meter.kvPut++; return t.put(...a); };
    if (k === 'delete') return async (key: string) => { meter.kvDel++; return t.delete(key); };
    const v = Reflect.get(t, k) as unknown;
    return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
  },
});
const metered = { ...e, DB: db, BLOBS: kv };
const app = createApp(() => buildDeps(metered));
let cookie = '';
async function call(path: string, init: { method?: string; body?: unknown; raw?: BodyInit } = {}) {
  const res = await app.fetch(new Request(`https://dmi.test${path}`, {
    method: init.method ?? (init.body || init.raw ? 'POST' : 'GET'),
    headers: { 'content-type': init.raw ? 'application/octet-stream' : 'application/json', 'x-dmi-csrf': '1', ...(cookie ? { cookie } : {}), ...(init.raw instanceof Uint8Array ? { 'content-length': String(init.raw.byteLength) } : {}) },
    body: init.raw ?? (init.body ? JSON.stringify(init.body) : undefined),
  }), metered);
  const sid = (res.headers.get('set-cookie') ?? '').match(/__Host-sid=([^;]+)/u)?.[1];
  if (sid) cookie = `__Host-sid=${sid}`;
  const t = await res.text();
  return { status: res.status, json: t ? JSON.parse(t) : null };
}
const snap = () => ({ ...meter });

const results: Record<string, ReturnType<typeof snap>> = {};
beforeAll(async () => {
  await applyD1Migrations(e.DB, e.TEST_MIGRATIONS);
  await createOwner(buildDeps(e), { email: 'o@ex.com', password: 'password1', displayName: '도윤', locale: 'ko' });
  await call('/api/auth/login', { body: { email: 'o@ex.com', password: 'password1' } });
  // 소유자도 클라우드로 분류하게 (러너 없이 Cron이 처리)
  await call('/api/me/ai-mode', { method: 'PUT', body: { mode: 'workers-ai' } });
});

const bytesSha = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');

describe('무료 한도 리허설 (NFR-05~07)', () => {
  it('조각 200개 문서도 요청 한 번에 D1 질의 50번 안: 남은 처리는 Cron이 50번 안에서 이어 받는다', async () => {
    const text = '긴 문서의 한 조각. TCP 혼잡 제어와 흐름 제어. '.repeat(8);
    reset();
    const r = await call('/api/items', { body: { meta: { fileName: 'book.txt', mime: 'text/plain', size: 10, sha256: await bytesSha(new TextEncoder().encode('book')), kind: 'text', textLength: text.length * 200 }, chunks: Array.from({ length: 200 }, (_, i) => ({ text: `${i} ${text}`, locator: { page: i + 1 } })), storeOriginal: false } });
    expect([201, 202]).toContain(r.status);
    results.create200 = snap();
    expect(results.create200!.queries).toBeLessThanOrEqual(50);
    for (let k = 0; k < 6; k++) {
      reset();
      await runCloudJobs(buildDeps(metered));
      expect(meter.queries, `cron ${k}`).toBeLessThanOrEqual(50);
      results[`cron200-${k}`] = snap();
      if ((await call(`/api/items/${r.json.item.id}`)).json.item.status === 'ready') break;
    }
    expect((await call(`/api/items/${r.json.item.id}`)).json.item.status).toBe('ready');
  });
  it('저장 1건(조각 12개·원본 있음) = 요청 3번 + Cron, 요청마다 D1 질의 50번 안', async () => {
    const text = 'UDP 소켓은 데이터그램 경계를 지킨다. '.repeat(20);
    const bytes = new Uint8Array(30_000).map((_, i) => i % 251);
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('');
    reset();
    const r = await call('/api/items', { body: { meta: { fileName: 'lecture.pdf', mime: 'application/pdf', size: 30_000, sha256: sha, kind: 'pdf', textLength: text.length * 12 }, chunks: Array.from({ length: 12 }, (_, i) => ({ text, locator: { page: i + 1 } })), storeOriginal: true } });
    expect([201, 202]).toContain(r.status);
    results.create = snap();
    reset();
    const up = await call(`/api/items/${r.json.item.id}/file`, { method: 'PUT', raw: bytes });
    expect(up.status, JSON.stringify(up.json)).toBeLessThan(300);
    results.upload = snap();
    reset();
    await runCloudJobs(buildDeps(metered), { max: 8 });
    results.cron = snap();
    const item = (await call(`/api/items/${r.json.item.id}`)).json.item;
    expect(item.status).toBe('ready');
    for (const k of ['create', 'upload', 'cron'] as const) expect(results[k]!.queries, k).toBeLessThanOrEqual(50);
    expect(results.upload!.kvPut).toBe(1);
    expect(results.create!.kvPut + results.cron!.kvPut).toBe(0);
  });
  it('검색 1번·요약 답 1번·목록 1번도 D1 질의 50번 안, 검색은 쓰기가 거의 없다(하루 합계 1행)', async () => {
    reset(); await call(`/api/search?q=${encodeURIComponent('UDP 경계')}`); results.search = snap();
    reset(); await call('/api/answer', { body: { q: 'UDP 경계', locale: 'ko', prefer: 'workers-ai' } }); results.answer = snap();
    reset(); await call('/api/items?limit=50'); results.list = snap();
    reset(); await call('/api/universe?level=stars'); results.universe = snap();
    for (const [k, v] of Object.entries(results)) expect(v.queries, k).toBeLessThanOrEqual(50);
    expect(results.search!.written).toBeLessThanOrEqual(4);
    // 리허설 결과 (문서로 옮김)
    const perItemWrites = results.create!.written + results.upload!.written + results.cron!.written;
    const neuronsPerItem = estimateNeurons('@cf/qwen/qwen3-30b-a3b-fp8', LIMITS.classifyInputTokens, LIMITS.outputTokens) + estimateNeurons('embeddinggemma', 12 * 300, 0);
    console.log('[limits]', JSON.stringify({ results, perItemWrites, neuronsPerItemWorst: Math.round(neuronsPerItem * 10) / 10 }));
    // 무료 D1 쓰기 10만 행/일 ÷ 항목당 쓰기 > 하루 올리기 한도(900)
    expect(Math.floor(100_000 / perItemWrites)).toBeGreaterThan(LIMITS.uploadsPerDay);
  });
});

describe('뉴런 예산 리허설 (NFR-06)', () => {
  it('하루 8,000을 넘으면 LLM 대신 규칙 분류, 9,000이면 검색도 키워드만 (AI 호출 0)', async () => {
    const d = buildDeps(metered);
    const day = new Date().toISOString().slice(0, 10);
    const now = await d.counters.get(day, '*');
    await d.counters.add(day, '*', { neurons: 8_100 - now.neurons });
    const bytes = new TextEncoder().encode('예산 넘은 날의 메모');
    const r = await call('/api/items', { body: { meta: { fileName: 'late.txt', mime: 'text/plain', size: bytes.length, sha256: await bytesSha(bytes), kind: 'text', textLength: 12 }, chunks: [{ text: '예산 넘은 날의 메모: 소켓 과제' }], storeOriginal: false } });
    await runCloudJobs(buildDeps(metered));
    const it = (await call(`/api/items/${r.json.item.id}`)).json.item;
    expect(it.status).toBe('ready');
    expect(it.aiProvider).toBe('rules');
    await d.counters.add(day, '*', { neurons: 1_000 });
    const s = await call(`/api/search?q=${encodeURIComponent('소켓 과제')}`);
    expect(s.json.semantic).toBe('budget');
    expect(s.json.results.length).toBeGreaterThan(0);
  });
});
