import { SELF, applyD1Migrations } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { createInvite, createOwner } from '@dmi/core';
import { buildDeps } from '../src/container';
import { runCloudJobs } from '../src/jobs';

const e = env as unknown as { DB: D1Database; TEST_MIGRATIONS: D1Migration[] };
const deps = () => buildDeps(e as unknown as Record<string, unknown>);
async function call(path: string, body: unknown, cookie = '', method = 'POST') {
  const res = await SELF.fetch(`https://dmi.test${path}`, { method, headers: { 'content-type': 'application/json', 'x-dmi-csrf': '1', cookie }, body: JSON.stringify(body) });
  return { json: (await res.json()) as { item?: { id: string } }, sid: (res.headers.get('set-cookie') ?? '').match(/__Host-sid=([^;]*)/u)?.[1] };
}
/** 응답 뒤 waitUntil로 도는 작업을 기다린다 */
async function until<T>(f: () => Promise<T>, ok: (v: T) => boolean, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  let v = await f();
  while (!ok(v) && Date.now() < end) { await new Promise((r) => setTimeout(r, 30)); v = await f(); }
  return v;
}
const item = (s: string) => ({ meta: { fileName: '2026-11-03 회의록.txt', mime: 'text/plain', size: 5, sha256: s.repeat(64), kind: 'text', textLength: 5 }, chunks: [{ text: '스터디 회의 회의 결정' }], storeOriginal: false });

beforeAll(async () => {
  await applyD1Migrations(e.DB, e.TEST_MIGRATIONS);
  const r = await createOwner(deps(), { email: 'o@ex.com', password: 'password1', displayName: 'O', locale: 'ko' });
  if (!r.ok) throw new Error();
  await e.DB.prepare("INSERT INTO invites (code, created_by, created_at, expires_at) VALUES ('MEMB-ER01', ?, 0, 9999999999999)").bind(r.value.id).run();
  void createInvite;
});

describe('분류 파이프라인 통합 (로컬 규칙 모델 + D1 작업 큐)', () => {
  it('회원 자료는 드롭 직후 임베딩·분류까지 끝나 "완료"가 되고 카테고리가 생긴다', async () => {
    const s = await call('/api/auth/signup', { code: 'MEMB-ER01', email: 'm@ex.com', password: 'password2' });
    const r = await call('/api/items', item('a'), `__Host-sid=${s.sid}`);
    const row = await until(() => e.DB.prepare('SELECT status, ai_provider, category_id, doc_date FROM items WHERE id = ?').bind(r.json.item!.id).first<Record<string, unknown>>(), (x) => x?.status === 'ready');
    expect(row).toMatchObject({ status: 'ready', ai_provider: 'rules', doc_date: '2026-11-03' });
    expect(row?.category_id).toBeTruthy();
    const jobs = await e.DB.prepare('SELECT kind, status FROM jobs WHERE item_id = ? ORDER BY kind').bind(r.json.item!.id).all();
    expect(jobs.results).toEqual([{ kind: 'classify', status: 'done' }, { kind: 'embed', status: 'done' }]);
  });
  it('소유자 자료는 러너가 꺼져 있으면 "AI 정리 대기", Cron은 소유자 분류를 건드리지 않는다', async () => {
    const l = await call('/api/auth/login', { email: 'o@ex.com', password: 'password1' });
    const r = await call('/api/items', item('b'), `__Host-sid=${l.sid}`);
    const id = r.json.item!.id;
    expect((await until(() => e.DB.prepare('SELECT status FROM items WHERE id = ?').bind(id).first<{ status: string }>(), (x) => x?.status === 'awaiting_ai'))?.status).toBe('awaiting_ai');
    const stats = await runCloudJobs(deps());
    expect(Object.keys(stats).some((k) => k.startsWith('classify'))).toBe(false);
  });
  it('Cron은 임대가 끝난 작업을 풀어 다시 처리한다', async () => {
    const s = await call('/api/auth/login', { email: 'm@ex.com', password: 'password2' });
    const r = await call('/api/items', item('c'), `__Host-sid=${s.sid}`);
    const id = r.json.item!.id;
    await until(() => e.DB.prepare('SELECT status FROM items WHERE id = ?').bind(id).first<{ status: string }>(), (x) => x?.status === 'ready');
    // 처리 도중 Worker가 죽은 상황: 끝난 작업을 다시 임대 상태로 되돌려 둔다
    await e.DB.prepare("UPDATE jobs SET status = 'leased', lease_until = 1 WHERE item_id = ? AND kind = 'classify'").bind(id).run();
    await e.DB.prepare("UPDATE items SET status = 'processing' WHERE id = ?").bind(id).run();
    const stats = await runCloudJobs(deps());
    expect(stats.released).toBeGreaterThanOrEqual(1);
    expect((await e.DB.prepare('SELECT status FROM items WHERE id = ?').bind(id).first<{ status: string }>())?.status).toBe('ready');
  });
  it('처리 방식을 "끄기"로 바꾸면 새 드롭은 규칙으로만 정리된다 (FR-30)', async () => {
    const s = await call('/api/auth/login', { email: 'm@ex.com', password: 'password2' });
    const cookie = `__Host-sid=${s.sid}`;
    await call('/api/me/ai-mode', { mode: 'off' }, cookie, 'PUT');
    const count = async () => (await e.DB.prepare("SELECT COUNT(*) AS n FROM ai_usage WHERE purpose = 'classify'").first<{ n: number }>())?.n ?? 0;
    const before = await count();
    const r = await call('/api/items', item('d'), cookie);
    // 저장 호출에서 D1 질의가 모자라면 분류는 다음 Cron이 한다 (Day 58)
    await runCloudJobs(deps());
    const row = await until(() => e.DB.prepare('SELECT status, ai_provider FROM items WHERE id = ?').bind(r.json.item!.id).first<{ status: string; ai_provider: string }>(), (x) => x?.status === 'ready');
    expect(row).toEqual({ status: 'ready', ai_provider: 'rules' });
    expect(await count()).toBe(before);
  });
});
