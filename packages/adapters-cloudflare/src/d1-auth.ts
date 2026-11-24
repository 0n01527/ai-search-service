import { asUserId, DELETED_USER } from '@dmi/core';
import type { Invite, InviteRepository, RateLimiter, Session, SessionRepository, SettingsStore, User, UserRepository } from '@dmi/core';

type Row = Record<string, unknown>;
const userFrom = (r: Row): User => ({
  id: asUserId(String(r.id)), email: String(r.email), displayName: String(r.display_name), passwordHash: String(r.password_hash),
  role: r.role as User['role'], locale: r.locale as User['locale'], status: r.status as User['status'], createdAt: Number(r.created_at),
});
const USER_COLS: Record<string, string> = { email: 'email', displayName: 'display_name', passwordHash: 'password_hash', role: 'role', locale: 'locale', status: 'status' };

export function d1Users(db: D1Database): UserRepository {
  return {
    async create(u) {
      await db.prepare('INSERT INTO users (id, email, display_name, password_hash, role, locale, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(u.id, u.email, u.displayName, u.passwordHash, u.role, u.locale, u.status, u.createdAt).run();
    },
    async findByEmail(e) { const r = await db.prepare('SELECT * FROM users WHERE email = ?').bind(e).first<Row>(); return r ? userFrom(r) : null; },
    async findById(id) { const r = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<Row>(); return r ? userFrom(r) : null; },
    async update(id, p) {
      const sets: string[] = [], vals: unknown[] = [];
      for (const [k, v] of Object.entries(p)) { const c = USER_COLS[k]; if (c && v !== undefined) { sets.push(`${c} = ?`); vals.push(v); } }
      if (sets.length) await db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
    },
    async list() { const { results } = await db.prepare('SELECT * FROM users ORDER BY created_at').all<Row>(); return results.map(userFrom); },
    async count() { return Number((await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>())?.n ?? 0); },
    async delete(id) { await db.prepare('DELETE FROM users WHERE id = ?').bind(id).run(); },
  };
}

export function d1Sessions(db: D1Database): SessionRepository {
  const from = (r: Row): Session => ({ idHash: String(r.id_hash), userId: asUserId(String(r.user_id)), createdAt: Number(r.created_at), expiresAt: Number(r.expires_at) });
  return {
    async create(s) { await db.prepare('INSERT OR REPLACE INTO sessions (id_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(s.idHash, s.userId, s.createdAt, s.expiresAt).run(); },
    async find(h) { const r = await db.prepare('SELECT * FROM sessions WHERE id_hash = ?').bind(h).first<Row>(); return r ? from(r) : null; },
    async delete(h) { await db.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(h).run(); },
    async deleteForUser(u, except) {
      if (except) await db.prepare('DELETE FROM sessions WHERE user_id = ? AND id_hash <> ?').bind(u, except).run();
      else await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u).run();
    },
  };
}

export function d1Invites(db: D1Database): InviteRepository {
  const from = (r: Row): Invite => ({ code: String(r.code), createdBy: asUserId(String(r.created_by)), createdAt: Number(r.created_at), expiresAt: Number(r.expires_at), usedBy: r.used_by ? asUserId(String(r.used_by)) : null, usedAt: r.used_at === null ? null : Number(r.used_at) });
  return {
    async create(i) { await db.prepare('INSERT INTO invites (code, created_by, created_at, expires_at, used_by, used_at) VALUES (?, ?, ?, ?, ?, ?)').bind(i.code, i.createdBy, i.createdAt, i.expiresAt, i.usedBy, i.usedAt).run(); },
    async find(c) { const r = await db.prepare('SELECT * FROM invites WHERE code = ?').bind(c).first<Row>(); return r ? from(r) : null; },
    async markUsed(c, u, at) {
      const r = await db.prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE code = ? AND used_by IS NULL').bind(u, at, c).run();
      return (r.meta.changes ?? 0) > 0;
    },
    async list() { const { results } = await db.prepare('SELECT * FROM invites ORDER BY created_at DESC').all<Row>(); return results.map(from); },
    async forgetUser(u) { await db.prepare('UPDATE invites SET used_by = ? WHERE used_by = ?').bind(DELETED_USER, u).run(); },
  };
}

/** 고정 창 횟수 제한: 한 문장으로 올리고 결과를 읽는다 */
export function d1RateLimiter(db: D1Database): RateLimiter {
  return {
    async hit(key, { windowMs, max, now }) {
      const r = await db.prepare(
        `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
         ON CONFLICT(key) DO UPDATE SET
           count = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE count + 1 END,
           window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END
         RETURNING window_start, count`,
      ).bind(key, now, windowMs).first<{ window_start: number; count: number }>();
      const count = Number(r?.count ?? 1), start = Number(r?.window_start ?? now);
      return count <= max ? { allowed: true, retryAfterMs: 0 } : { allowed: false, retryAfterMs: start + windowMs - now };
    },
    async reset(key) { await db.prepare('DELETE FROM rate_limits WHERE key = ?').bind(key).run(); },
  };
}

export function d1Settings(db: D1Database): SettingsStore {
  return {
    async get(k) { return (await db.prepare('SELECT value FROM settings WHERE key = ?').bind(k).first<{ value: string }>())?.value ?? null; },
    async set(k, v) { await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, v).run(); },
    async delete(k) { await db.prepare('DELETE FROM settings WHERE key = ?').bind(k).run(); },
    async listPrefix(p) {
      // LIKE의 %·_는 키에 없지만 혹시 몰라 substr로 비교
      const { results } = await db.prepare('SELECT key, value FROM settings WHERE substr(key, 1, ?) = ?').bind(p.length, p).all<{ key: string; value: string }>();
      return Object.fromEntries(results.map((r) => [r.key, r.value]));
    },
  };
}
