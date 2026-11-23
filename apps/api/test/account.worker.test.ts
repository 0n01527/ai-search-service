import { SELF, applyD1Migrations } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { createOwner } from '@dmi/core';
import { buildDeps } from '../src/container';
import { runCloudJobs } from '../src/jobs';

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

/** 사용자 id를 담는 모든 열: 새 표가 생겨도 이 검사에서 빠지지 않는다 */
async function rowsFor(userId: string): Promise<Record<string, number>> {
  const { results: tables } = await e.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'").all<{ name: string }>();
  const out: Record<string, number> = {};
  for (const { name } of tables) {
    const { results: cols } = await e.DB.prepare(`PRAGMA table_info(${name})`).all<{ name: string }>();
    const userCols = cols.map((c) => c.name).filter((c) => /^(user_id|owner_id|author_user_id|used_by|id)$/u.test(c));
    for (const c of userCols) {
      const r = await e.DB.prepare(`SELECT COUNT(*) AS n FROM ${name} WHERE ${c} = ?`).bind(userId).first<{ n: number }>();
      if (r!.n) out[`${name}.${c}`] = r!.n;
    }
    // 공유 받는 사람 목록(JSON)
    if (cols.some((c) => c.name === 'member_ids')) {
      const r = await e.DB.prepare(`SELECT COUNT(*) AS n FROM ${name}, json_each(${name}.member_ids) WHERE json_each.value = ?`).bind(userId).first<{ n: number }>();
      if (r!.n) out[`${name}.member_ids`] = r!.n;
    }
  }
  return out;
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
  it('탈퇴하면 D1의 모든 표·KV 원본·공유 링크에서 그 사용자 것이 0건, 다른 사람 것은 그대로', async () => {
    const code = (await call('/api/admin/invites', { method: 'POST', cookie: owner })).json.invite.code;
    const s = await call('/api/auth/signup', { body: { code, email: 'mina@ex.com', password: 'password2', displayName: '민아' } });
    const mina = s.cookie!;
    const me = (await call('/api/me', { cookie: mina })).json.user.id as string;

    // 민아의 자료: 원본 있는 파일 3개, 카테고리, 공유 링크, 댓글, 검색·사용량
    const ids: string[] = [];
    for (const k of [1, 2, 3]) {
      const it = (await call('/api/items', { cookie: mina, body: { meta: { fileName: `m${k}.txt`, mime: 'text/plain', size: 5, sha256: String(k).repeat(64), kind: 'text', textLength: 5 }, chunks: [{ text: `민아 소켓 ${k}` }], storeOriginal: true } })).json.item;
      expect((await call(`/api/items/${it.id}/file`, { method: 'PUT', cookie: mina, raw: `file${k}`, type: 'text/plain' })).status).toBeLessThan(300);
      ids.push(it.id);
    }
    await call(`/api/items/${ids[0]}`, { method: 'PATCH', cookie: mina, body: { newCategory: '내 노트' } });
    const share = (await call('/api/shares', { cookie: mina, body: { scope: 'item', targetId: ids[0], access: 'link', expires: '7d' } })).json.share;
    await call(`/api/items/${ids[0]}/comments`, { cookie: mina, body: { body: '메모' } });
    await call(`/api/search?q=${encodeURIComponent('소켓')}`, { cookie: mina });
    await call('/api/me/ai-mode', { method: 'PUT', cookie: mina, body: { mode: 'off' } });
    // 소유자가 민아에게 준 공유와, 민아가 거기에 단 댓글
    const ownItem = (await call('/api/items', { cookie: owner, body: { meta: { fileName: 'o.txt', mime: 'text/plain', size: 5, sha256: 'f'.repeat(64), kind: 'text', textLength: 5 }, chunks: [{ text: '소유자 소켓' }], storeOriginal: false } })).json.item.id;
    const toMina = (await call('/api/shares', { cookie: owner, body: { scope: 'item', targetId: ownItem, access: 'members', emails: ['mina@ex.com'], expires: '7d' } })).json.share;
    await call(`/api/s/${toMina.path.slice(3)}/items/${ownItem}/comments`, { cookie: mina, body: { body: '고마워요' } });

    const before = await rowsFor(me);
    expect(Object.keys(before).length).toBeGreaterThan(8);
    expect((await e.BLOBS.list({ prefix: `blob/${me}/` })).keys).toHaveLength(3);
    const ownerBefore = await rowsFor((await call('/api/me', { cookie: owner })).json.user.id);

    // 확인이 틀리면 아무 일도 없다
    expect((await call('/api/me/delete', { cookie: mina, body: { password: 'password2', email: 'x@ex.com' } })).status).toBe(400);
    expect((await call('/api/me/delete', { cookie: mina, body: { password: 'nope', email: 'mina@ex.com' } })).status).toBe(403);
    expect((await call('/api/me/delete', { cookie: owner, body: { password: 'password3', email: 'o@ex.com' } })).json.error.code).toBe('OWNER_CANNOT_LEAVE');

    const del = await call('/api/me/delete', { cookie: mina, body: { password: 'password2', email: 'mina@ex.com' } });
    expect([del.status, del.json]).toEqual([200, { finished: true }]);
    expect(del.setCookie).toMatch(/__Host-sid=;|Max-Age=0/u);
    await runCloudJobs(buildDeps(e as unknown as Record<string, unknown>));

    expect(await rowsFor(me)).toEqual({});
    expect((await e.BLOBS.list({ prefix: `blob/${me}/` })).keys).toHaveLength(0);
    expect((await call('/api/me', { cookie: mina })).status).toBe(401);
    expect((await call(`/api/s/${share.path.slice(3)}`)).status).toBe(404);
    expect((await call('/api/auth/login', { body: { email: 'mina@ex.com', password: 'password2' } })).status).toBe(401);
    // 소유자 쪽은 민아 댓글만 빠지고 그대로
    const ownerAfter = await rowsFor((await call('/api/me', { cookie: owner })).json.user.id);
    const { 'comments.user_id': mineOnOwner, ...ownerRest } = ownerBefore;
    expect(mineOnOwner).toBe(1);
    expect(ownerAfter).toEqual(ownerRest);
    expect((await call(`/api/items/${ownItem}/comments`, { cookie: owner })).json.comments).toEqual([]);
  });
});
