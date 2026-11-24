/** 메모리 어댑터: 테스트·로컬 시연용. 모든 계약을 통과해야 한다 (P4) */
import { classifyByRules, cosine, decodeCursor, encodeCursor, keywordScoreText, utcDay } from '@dmi/core';
import { DAILY_FIELDS, DELETED_USER } from '@dmi/core';
import type {
  Comment, CommentRepository, InboxEntry, InboxRepository, AnswerStore, StoredAnswer, BlobStorage, Share, ShareRepository, Category, CategoryId, CategoryRepository, Chunk, ChunkRepository, Invite, InviteRepository, Item, ItemId, ItemQuery,
  ItemRepository, Job, JobQueue, KeywordHit, KeywordIndex, Session, SessionRepository, UsageLedger, UsageRecord, User, UserId,
  UserRepository, VectorHit, VectorIndex, VectorRecord, RunnerPresence, ItemLink, ItemLinks, RateLimiter, SettingsStore, DailyCounters, DailyField, LanguageModel, UsageRow, ItemKind,
} from '@dmi/core';

const clone = <T>(v: T): T => structuredClone(v);

export function memoryUsers(): UserRepository {
  const m = new Map<string, User>();
  return {
    async create(u) {
      if ([...m.values()].some((x) => x.email.toLowerCase() === u.email.toLowerCase())) throw new Error('email_taken');
      m.set(u.id, clone(u));
    },
    async findByEmail(e) { const u = [...m.values()].find((x) => x.email.toLowerCase() === e.toLowerCase()); return u ? clone(u) : null; },
    async findById(id) { const u = m.get(id); return u ? clone(u) : null; },
    async update(id, p) { const u = m.get(id); if (u) m.set(id, { ...u, ...clone(p) }); },
    async list() { return [...m.values()].map(clone).sort((a, b) => a.createdAt - b.createdAt); },
    async count() { return m.size; },
    async delete(id) { m.delete(id); },
  };
}

export function memorySessions(): SessionRepository {
  const m = new Map<string, Session>();
  return {
    async create(s) { m.set(s.idHash, clone(s)); },
    async find(h) { const s = m.get(h); return s ? clone(s) : null; },
    async delete(h) { m.delete(h); },
    async deleteForUser(u, except) { for (const [k, s] of m) if (s.userId === u && k !== except) m.delete(k); },
  };
}

export function memoryInvites(): InviteRepository {
  const m = new Map<string, Invite>();
  return {
    async create(i) { m.set(i.code, clone(i)); },
    async find(c) { const i = m.get(c); return i ? clone(i) : null; },
    async markUsed(c, u, at) { const i = m.get(c); if (!i || i.usedBy) return false; m.set(c, { ...i, usedBy: u, usedAt: at }); return true; },
    async list() { return [...m.values()].map(clone).sort((a, b) => b.createdAt - a.createdAt); },
    async forgetUser(u) { for (const i of m.values()) if (i.usedBy === u) i.usedBy = DELETED_USER; },
  };
}

export function matchesItemQuery(i: Item, q: ItemQuery): boolean {
  if (Boolean(q.trashed) !== (i.trashedAt !== null)) return false;
  if (q.categoryId !== undefined && i.categoryId !== q.categoryId) return false;
  if (q.categoryIds && !(i.categoryId && q.categoryIds.includes(i.categoryId))) return false;
  if (q.kinds && q.kinds.length && !q.kinds.includes(i.kind)) return false;
  if (q.from !== undefined && i.createdAt < q.from) return false;
  if (q.to !== undefined && i.createdAt > q.to) return false;
  if (q.tag && !i.tags.includes(q.tag)) return false;
  return true;
}

export function memoryItems(): ItemRepository & { _all(): Item[] } {
  const m = new Map<string, Item>();
  const mine = (u: UserId, id: ItemId) => { const i = m.get(id); return i && i.userId === u ? i : null; };
  return {
    async removeUser(u) { for (const [k, i] of m) if (i.userId === u) m.delete(k); },
    async blobKeys(u, after, limit) { return [...m.values()].filter((i) => i.userId === u && i.blobKey && i.blobKey > after).map((i) => i.blobKey!).sort().slice(0, limit); },
    _all: () => [...m.values()],
    async create(i) { m.set(i.id, clone(i)); },
    async get(u, id) { const i = mine(u, id); return i ? clone(i) : null; },
    async getMany(u, ids) { return ids.map((id) => mine(u, id)).filter((i): i is Item => !!i).map(clone); },
    async findBySha(u, sha) { const i = [...m.values()].find((x) => x.userId === u && x.sha256 === sha && x.trashedAt === null) ?? [...m.values()].find((x) => x.userId === u && x.sha256 === sha); return i ? clone(i) : null; },
    async update(u, id, p) { const i = mine(u, id); if (i) m.set(id, { ...i, ...clone(p) }); },
    async delete(u, id) { if (mine(u, id)) m.delete(id); },
    async list(u, q) {
      const limit = q.limit ?? 50;
      const cur = decodeCursor(q.cursor);
      const all = [...m.values()].filter((i) => i.userId === u && i.status !== 'inbox' && matchesItemQuery(i, q))
        .sort((a, b) => b.createdAt - a.createdAt || (b.id < a.id ? -1 : b.id > a.id ? 1 : 0))
        .filter((i) => !cur || i.createdAt < cur.createdAt || (i.createdAt === cur.createdAt && i.id < cur.id));
      const items = all.slice(0, limit).map(clone);
      const last = items[items.length - 1];
      return { items, nextCursor: all.length > limit && last ? encodeCursor(last.createdAt, last.id) : null };
    },
    async stats(u) { const xs = [...m.values()].filter((i) => i.userId === u); return { count: xs.length, bytes: xs.reduce((s, i) => s + i.size, 0) }; },
    async correctionStats(u) {
      const xs = [...m.values()].filter((i) => i.userId === u && (i.aiProvider === 'runner' || i.aiProvider === 'workers-ai'));
      return { classified: xs.length, edited: xs.filter((i) => i.userEdited.category || i.userEdited.title).length };
    },
    async statsAll() {
      const out = new Map<string, { count: number; bytes: number }>();
      for (const i of m.values()) { const a = out.get(i.userId) ?? { count: 0, bytes: 0 }; a.count++; a.bytes += i.size; out.set(i.userId, a); }
      return out;
    },
    async trashedBefore(at, limit) { return [...m.values()].filter((i) => i.trashedAt !== null && i.trashedAt < at).slice(0, limit).map(clone); },
    async matchMeta(u, words, limit) {
      const ws = words.map((w) => w.toLowerCase()).filter(Boolean);
      if (!ws.length) return [];
      return [...m.values()].filter((i) => i.userId === u && i.trashedAt === null && i.status !== 'inbox')
        .map((i) => ({ id: i.id, at: i.createdAt, n: ws.filter((w) => `${i.title}\n${i.fileName}\n${i.tags.join(' ')}\n${i.summaryShort}`.toLowerCase().includes(w)).length }))
        .filter((x) => x.n > 0).sort((a, b) => b.n - a.n || b.at - a.at).slice(0, limit).map((x) => x.id);
    },
    async universeRows(u, cats) {
      return [...m.values()].filter((i) => i.userId === u && i.trashedAt === null && i.status !== 'inbox' && (!cats || cats.includes(i.categoryId)))
        .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
        .map((i) => ({ id: i.id, title: i.title, kind: i.kind, categoryId: i.categoryId, textLength: i.textLength, createdAt: i.createdAt, layout: i.layout ? { ...i.layout } : null }));
    },
    async setLayouts(u, ls) {
      let n = 0;
      for (const l of ls) { const i = m.get(l.id); if (i && i.userId === u) { m.set(i.id, { ...i, layout: { ...l.layout } }); n++; } }
      return n;
    },
  };
}

export function memoryChunks(): ChunkRepository {
  const m = new Map<string, Chunk>();
  return {
    async removeUser(u) { for (const [k, c] of m) if (c.userId === u) m.delete(k); },
    async insertMany(cs) { for (const c of cs) m.set(c.id, clone(c)); },
    async listByItem(u, it) { return [...m.values()].filter((c) => c.userId === u && c.itemId === it).sort((a, b) => a.ord - b.ord).map(clone); },
    async getMany(u, ids) { return ids.map((id) => m.get(id)).filter((c): c is Chunk => !!c && c.userId === u).map(clone); },
    async deleteByItem(u, it) { for (const [k, c] of m) if (c.userId === u && c.itemId === it) m.delete(k); },
  };
}

export function memoryCategories(items: ReturnType<typeof memoryItems>): CategoryRepository {
  const m = new Map<string, Category>();
  return {
    async removeUser(u) { for (const [k, c] of m) if (c.userId === u) m.delete(k); },
    async list(u) { return [...m.values()].filter((c) => c.userId === u).map(clone).sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name)); },
    async create(c) { m.set(c.id, clone(c)); },
    async rename(u, id, name) { const c = m.get(id); if (c && c.userId === u) m.set(id, { ...c, name }); },
    async delete(u, id) {
      const c = m.get(id);
      if (!c || c.userId !== u) return;
      m.delete(id);
      for (const i of items._all()) if (i.userId === u && i.categoryId === id) await items.update(u, i.id, { categoryId: null });
    },
    async counts(u) {
      const r = new Map<CategoryId, number>();
      for (const i of items._all()) if (i.userId === u && i.categoryId && i.trashedAt === null && i.status !== 'inbox') r.set(i.categoryId, (r.get(i.categoryId) ?? 0) + 1);
      return r;
    },
    async moveItems(u, from, to) {
      let n = 0;
      for (const i of items._all()) if (i.userId === u && i.categoryId === from) { await items.update(u, i.id, { categoryId: to }); n++; }
      return n;
    },
  };
}

export function memoryBlobs(): BlobStorage {
  const m = new Map<string, { data: Uint8Array; mime: string }>();
  return {
    async put(k, d, meta) {
      if (d instanceof Uint8Array) { m.set(k, { data: new Uint8Array(d), mime: meta.mime }); return; }
      const parts: Uint8Array[] = [];
      const r = d.getReader();
      for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); }
      const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
      let o = 0;
      for (const p of parts) { out.set(p, o); o += p.length; }
      m.set(k, { data: out, mime: meta.mime });
    },
    async get(k) { const v = m.get(k); return v ? { data: new Uint8Array(v.data), mime: v.mime } : null; },
    async delete(k) { m.delete(k); },
  };
}

export function memoryJobs(): JobQueue {
  const m = new Map<string, Job>();
  const swap = (id: string, version: number, patch: Partial<Job>) => {
    const j = m.get(id);
    if (!j || j.version !== version) return false;
    m.set(id, { ...j, ...patch, version: j.version + 1 });
    return true;
  };
  return {
    async removeUser(u, except) { for (const [k, j] of m) if (j.userId === u && j.id !== except) m.delete(k); },
    async enqueue(j) { m.set(j.id, clone(j)); },
    async lease({ kinds, userIds, now, leaseMs, by, limit }) {
      const ready = [...m.values()]
        .filter((j) => (j.status === 'queued' || j.status === 'deferred') && j.runAfter <= now && kinds.includes(j.kind) && (!userIds || userIds.includes(j.userId)))
        .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
        .slice(0, limit);
      return ready.map((j) => {
        const n: Job = { ...j, status: 'leased', attempts: j.attempts + 1, leaseUntil: now + leaseMs, leasedBy: by, version: j.version + 1 };
        m.set(j.id, n);
        return clone(n);
      });
    },
    async claim(id, { now, leaseMs, by }) {
      const j = m.get(id);
      if (!j || !(j.status === 'queued' || j.status === 'deferred')) return null;
      const n: Job = { ...j, status: 'leased', attempts: j.attempts + 1, leaseUntil: now + leaseMs, leasedBy: by, version: j.version + 1 };
      m.set(id, n);
      return clone(n);
    },
    async complete(id, v) { return swap(id, v, { status: 'done', leaseUntil: null }); },
    async fail(id, v, error, retryAt) { return swap(id, v, retryAt === null ? { status: 'failed', error, leaseUntil: null } : { status: 'queued', error, runAfter: retryAt, leaseUntil: null, leasedBy: null }); },
    async defer(id, v, runAfter) { return swap(id, v, { status: 'deferred', runAfter, leaseUntil: null, leasedBy: null }); },
    async releaseExpired(now) {
      let n = 0;
      for (const j of m.values()) if (j.status === 'leased' && (j.leaseUntil ?? 0) < now) { m.set(j.id, { ...j, status: 'queued', leaseUntil: null, version: j.version + 1 }); n++; }
      return n;
    },
    async get(id) { const j = m.get(id); return j ? clone(j) : null; },
    async list(u, limit) { return [...m.values()].filter((j) => j.userId === u).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map(clone); },
  };
}

export function memoryUsage(): UsageLedger {
  const rows: UsageRecord[] = [];
  return {
    async removeUser(u) { for (let i = rows.length - 1; i >= 0; i--) if (rows[i]!.userId === u) rows.splice(i, 1); },
    async record(r) { rows.push(clone(r)); },
    async daily(day, u) {
      const xs = rows.filter((r) => utcDay(r.at) === day && (!u || r.userId === u));
      return { calls: xs.length, neurons: xs.reduce((s, r) => s + r.neurons, 0), inputTokens: xs.reduce((s, r) => s + r.inputTokens, 0), outputTokens: xs.reduce((s, r) => s + r.outputTokens, 0) };
    },
    async range(u, from, to) {
      const g = new Map<string, UsageRow>();
      for (const r of rows) {
        const day = utcDay(r.at);
        if (day < from || day > to || (u && r.userId !== u)) continue;
        const k = `${day}|${r.provider}|${r.purpose}`;
        const a = g.get(k) ?? { day, provider: r.provider, purpose: r.purpose, calls: 0, inputTokens: 0, outputTokens: 0, neurons: 0 };
        a.calls++; a.inputTokens += r.inputTokens; a.outputTokens += r.outputTokens; a.neurons += r.neurons;
        g.set(k, a);
      }
      return [...g.values()].sort((a, b) => a.day.localeCompare(b.day) || a.provider.localeCompare(b.provider) || a.purpose.localeCompare(b.purpose));
    },
  };
}

export function memoryKeywordIndex(): KeywordIndex {
  const m = new Map<string, { userId: UserId; itemId: ItemId; text: string }>();
  return {
    async removeUser(u) { for (const [k, c] of m) if (c.userId === u) m.delete(k); },
    async index(u, cs) { for (const c of cs) m.set(c.id, { userId: u, itemId: c.itemId, text: c.text }); },
    async remove(u, it) { for (const [k, c] of m) if (c.userId === u && c.itemId === it) m.delete(k); },
    async search(u, words, limit) {
      if (!words.length) return [];
      const hits: KeywordHit[] = [];
      for (const [id, c] of m) {
        if (c.userId !== u) continue;
        const score = keywordScoreText(c.text, words);
        if (score > 0) hits.push({ chunkId: id as KeywordHit['chunkId'], itemId: c.itemId, score });
      }
      return hits.sort((a, b) => b.score - a.score || (a.chunkId < b.chunkId ? -1 : 1)).slice(0, limit);
    },
  };
}

export function memoryVectorIndex(): VectorIndex {
  const ns = new Map<UserId, Map<string, VectorRecord>>();
  const space = (u: UserId) => { let s = ns.get(u); if (!s) { s = new Map(); ns.set(u, s); } return s; };
  return {
    async upsert(u, rs) { const s = space(u); for (const r of rs) s.set(r.id, { ...r, vector: new Float32Array(r.vector) }); },
    async removeItem(u, it, ids) { const s = space(u); for (const id of ids) s.delete(id); for (const [k, r] of s) if (r.itemId === it) s.delete(k); },
    async removeUser(u) { ns.delete(u); },
    async query(u, vec, { topK, kind }) {
      const hits: VectorHit[] = [];
      for (const r of space(u).values()) if (!kind || r.kind === kind) hits.push({ id: r.id, itemId: r.itemId, kind: r.kind, score: cosine(vec, r.vector) });
      return hits.sort((a, b) => b.score - a.score).slice(0, topK);
    },
    async count(u) { return space(u).size; },
    async getItemVectors(u, ids) {
      const s = space(u);
      const out = new Map<ItemId, Float32Array>();
      for (const id of ids) { const r = s.get(`item:${id}`); if (r) out.set(id, new Float32Array(r.vector)); }
      return out;
    },
  };
}

export function memoryPresence(windowMs = 90_000): RunnerPresence {
  let last = -Infinity;
  return {
    async heartbeat(_id, at) { last = at; },
    async isOnline(now) { return now - last <= windowMs; },
  };
}

export function memoryRateLimiter(): RateLimiter {
  const m = new Map<string, { start: number; count: number }>();
  return {
    async hit(key, { windowMs, max, now }) {
      let w = m.get(key);
      if (!w || now - w.start >= windowMs) { w = { start: now, count: 0 }; m.set(key, w); }
      w.count++;
      return w.count <= max ? { allowed: true, retryAfterMs: 0 } : { allowed: false, retryAfterMs: w.start + windowMs - now };
    },
    async reset(key) { m.delete(key); },
  };
}

export function memorySettings(initial: Record<string, string> = {}): SettingsStore {
  const m = new Map(Object.entries(initial));
  return { async get(k) { return m.get(k) ?? null; }, async set(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); }, async listPrefix(p) { return Object.fromEntries([...m].filter(([k]) => k.startsWith(p))); } };
}

export function memoryDailyCounters(): DailyCounters {
  const m = new Map<string, Record<DailyField, number>>();
  const zero = (): Record<DailyField, number> => Object.fromEntries(DAILY_FIELDS.map((f) => [f, 0])) as Record<DailyField, number>;
  return {
    async removeUser(u) { for (const k of [...m.keys()]) if (k.endsWith(`|${u}`)) m.delete(k); },
    async add(day, u, inc) {
      const k = `${day}|${u}`;
      const r = m.get(k) ?? zero();
      for (const [f, n] of Object.entries(inc) as [DailyField, number][]) r[f] += n;
      m.set(k, r);
    },
    async get(day, u) { return { ...(m.get(`${day}|${u}`) ?? zero()) }; },
    async range(u, from, to) {
      return [...m.entries()].map(([k, v]) => { const [day, userId] = k.split('|') as [string, string]; return { day, userId, ...v }; })
        .filter((r) => r.day >= from && r.day <= to && (u === null ? r.userId !== '*' : r.userId === u))
        .sort((a, b) => a.day.localeCompare(b.day) || a.userId.localeCompare(b.userId));
    },
  };
}

export { hashEmbedder } from '@dmi/core/testing';

/**
 * 로컬 개발용 "모델": 프롬프트에서 파일 이름·본문을 꺼내 규칙 분류 결과를 JSON으로 돌려준다.
 * AI 없이도 화면 흐름(정리 → 완료)을 그대로 볼 수 있다.
 */
export function rulesModel(): LanguageModel {
  return {
    provider: 'rules',
    async complete(req) {
      const file = req.prompt.match(/^file: (.*)$/mu)?.[1] ?? 'memo.txt';
      const kind = (req.prompt.match(/^kind: (.*)$/mu)?.[1] ?? 'text') as ItemKind;
      const body = req.prompt.split('<document>\n')[1]?.split('\n</document>')[0] ?? req.prompt;
      if (req.purpose === 'answer') {
        const first = req.prompt.match(/<source n="1"[^>]*>\n([\s\S]*?)\n<\/source>/u)?.[1] ?? '';
        return { text: JSON.stringify({ answer: `${first.slice(0, 200)} [1]`, citations: [1] }), inputTokens: 0, outputTokens: 0, neurons: 0, model: 'rules', provider: 'rules' };
      }
      const o = classifyByRules({ fileName: file, kind, text: body, locale: req.locale });
      return { text: JSON.stringify({ title: o.title, summary_short: o.summaryShort, summary_long: o.summaryLong, doc_type: o.docType, category: o.category, tags: o.tags, doc_date: o.docDate, entities: o.entities }), inputTokens: 0, outputTokens: 0, neurons: 0, model: 'rules', provider: 'rules' };
    },
  };
}

export function memoryItemLinks(): ItemLinks {
  const m = new Map<string, ItemLink & { userId: UserId }>();
  return {
    async removeUser(u) { for (const [k, v] of m) if (v.userId === u) m.delete(k); },
    async set(u, it, links) {
      for (const [k, v] of m) if (v.userId === u && v.itemId === it) m.delete(k);
      for (const l of links) m.set(`${u}|${it}|${l.otherId}`, { userId: u, itemId: it, otherId: l.otherId, score: l.score });
    },
    async list(u) { return [...m.values()].filter((v) => v.userId === u).map(({ userId: _u, ...l }) => l); },
    async removeItem(u, it) { for (const [k, v] of m) if (v.userId === u && (v.itemId === it || v.otherId === it)) m.delete(k); },
  };
}

export function memoryShares(): ShareRepository {
  const m = new Map<string, Share>();
  const copy = (s: Share): Share => ({ ...s, memberIds: [...s.memberIds] });
  return {
    async removeMember(u) { for (const s of m.values()) s.memberIds = s.memberIds.filter((x) => x !== u); },
    async create(s) { if ([...m.values()].some((x) => x.token === s.token)) throw new Error('token 중복'); m.set(s.id, copy(s)); },
    async byToken(t) { const s = [...m.values()].find((x) => x.token === t); return s ? copy(s) : null; },
    async get(o, id) { const s = m.get(id); return s && s.ownerId === o ? copy(s) : null; },
    async listByOwner(o) { return [...m.values()].filter((s) => s.ownerId === o).sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1)).map(copy); },
    async revoke(o, id, at) { const s = m.get(id); if (!s || s.ownerId !== o || s.revokedAt !== null) return false; m.set(id, { ...s, revokedAt: at }); return true; },
    async deleteByOwner(o) { for (const [k, s] of m) if (s.ownerId === o) m.delete(k); },
  };
}

export function memoryAnswers(): AnswerStore {
  const m = new Map<string, StoredAnswer>();
  return {
    async get(u, k) { const a = m.get(k); return a && a.userId === u ? clone(a) : null; },
    async put(a) { m.set(a.key, clone(a)); },
    async deleteByUser(u) { for (const [k, a] of m) if (a.userId === u) m.delete(k); },
  };
}

export function memoryInbox(): InboxRepository {
  const m = new Map<string, InboxEntry>();
  return {
    async removeUser(u) { for (const [k, e] of m) if (e.userId === u) m.delete(k); },
    async add(e) { m.set(e.itemId, { ...e }); },
    async get(u, id) { const e = m.get(id); return e && e.userId === u ? { ...e } : null; },
    async list(u) { return [...m.values()].filter((e) => e.userId === u).sort((a, b) => b.createdAt - a.createdAt || (a.itemId < b.itemId ? 1 : -1)).map((e) => ({ ...e })); },
    async setFilePending(u, id, p) { const e = m.get(id); if (e && e.userId === u) e.filePending = p; },
    async remove(u, id) { const e = m.get(id); if (e && e.userId === u) m.delete(id); },
  };
}

export function memoryComments(): CommentRepository {
  const m = new Map<string, Comment>();
  return {
    async removeUser(u) { for (const [k, c] of m) if (c.userId === u || c.authorUserId === u) m.delete(k); },
    async add(c) { m.set(c.id, { ...c }); },
    async list(u, it) { return [...m.values()].filter((c) => c.userId === u && c.itemId === it).sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)).map((c) => ({ ...c })); },
    async remove(u, id) { const c = m.get(id); if (!c || c.userId !== u) return false; m.delete(id); return true; },
    async removeByItem(u, it) { for (const [k, c] of m) if (c.userId === u && c.itemId === it) m.delete(k); },
  };
}
