import { asCategoryId, asChunkId, asItemId, asJobId, asShareId, asUserId, decodeCursor, encodeCursor, keywordScoreText, utcDay } from '@dmi/core';
import type {
  Comment, CommentRepository, InboxEntry, InboxRepository, AnswerStore, StoredAnswer, BlobStorage, Category, CategoryRepository, Chunk, ChunkRepository, CategoryId, DailyCounters, DailyField, Item, ItemKind, ItemLinks, ItemRepository, Job, JobQueue, KeywordHit, KeywordIndex, Share, ShareRepository, UsageLedger,
} from '@dmi/core';

type Row = Record<string, unknown>;
const j = <T>(v: unknown, d: T): T => { try { return v === null || v === undefined ? d : (JSON.parse(String(v)) as T); } catch { return d; } };
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** D1 한 문장에 넣을 수 있는 바인딩은 100개: 나눠서 보낸다 */
function chunked<T>(xs: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}
const marks = (k: number) => Array.from({ length: k }, () => '?').join(',');

const itemFrom = (r: Row): Item => ({
  id: asItemId(String(r.id)), userId: asUserId(String(r.user_id)), kind: r.kind as Item['kind'], title: String(r.title), fileName: String(r.file_name), mime: String(r.mime),
  size: Number(r.size), sha256: String(r.sha256), blobKey: (r.blob_key as string | null) ?? null, sourceUrl: (r.source_url as string | null) ?? null, status: r.status as Item['status'],
  summaryShort: String(r.summary_short), summaryLong: String(r.summary_long), docType: String(r.doc_type), categoryId: r.category_id ? asCategoryId(String(r.category_id)) : null,
  tags: j(r.tags, []), docDate: (r.doc_date as string | null) ?? null, entities: j(r.entities, []), memo: String(r.memo), userEdited: j(r.user_edited, {}),
  aiProvider: (r.ai_provider as Item['aiProvider']) ?? null, textLength: Number(r.text_length),
  layout: r.x === null || r.x === undefined ? null : { x: Number(r.x), y: Number(r.y), z: Number(r.z), x2: Number(r.x2), y2: Number(r.y2) },
  createdAt: Number(r.created_at), updatedAt: Number(r.updated_at), trashedAt: n(r.trashed_at),
});

/** Item 필드 → 컬럼 값 */
function itemCols(p: Partial<Item>): [string, unknown][] {
  const out: [string, unknown][] = [];
  const map: Record<string, (v: never) => [string, unknown][]> = {
    kind: (v) => [['kind', v]], title: (v) => [['title', v]], fileName: (v) => [['file_name', v]], mime: (v) => [['mime', v]], size: (v) => [['size', v]], sha256: (v) => [['sha256', v]],
    blobKey: (v) => [['blob_key', v]], sourceUrl: (v) => [['source_url', v]], status: (v) => [['status', v]], summaryShort: (v) => [['summary_short', v]], summaryLong: (v) => [['summary_long', v]],
    docType: (v) => [['doc_type', v]], categoryId: (v) => [['category_id', v]], tags: (v) => [['tags', JSON.stringify(v)]], docDate: (v) => [['doc_date', v]], entities: (v) => [['entities', JSON.stringify(v)]],
    memo: (v) => [['memo', v]], userEdited: (v) => [['user_edited', JSON.stringify(v)]], aiProvider: (v) => [['ai_provider', v]], textLength: (v) => [['text_length', v]],
    layout: (v: Item['layout']) => (v ? [['x', v.x], ['y', v.y], ['z', v.z], ['x2', v.x2], ['y2', v.y2]] : [['x', null], ['y', null], ['z', null], ['x2', null], ['y2', null]]),
    createdAt: (v) => [['created_at', v]], updatedAt: (v) => [['updated_at', v]], trashedAt: (v) => [['trashed_at', v]],
  };
  for (const [k, v] of Object.entries(p)) if (v !== undefined && map[k]) out.push(...map[k](v as never));
  return out;
}

export function d1Items(db: D1Database): ItemRepository {
  return {
    async removeUser(u) { await db.prepare('DELETE FROM items WHERE user_id = ?').bind(u).run(); },
    async blobKeys(u, after, limit) {
      const { results } = await db.prepare('SELECT blob_key FROM items WHERE user_id = ? AND blob_key IS NOT NULL AND blob_key > ? ORDER BY blob_key LIMIT ?').bind(u, after, limit).all<{ blob_key: string }>();
      return results.map((r) => r.blob_key);
    },
    async create(i) {
      const cols = [['id', i.id], ['user_id', i.userId], ...itemCols(i)];
      await db.prepare(`INSERT INTO items (${cols.map((c) => c[0]).join(',')}) VALUES (${marks(cols.length)})`).bind(...cols.map((c) => c[1])).run();
    },
    async get(u, id) { const r = await db.prepare('SELECT * FROM items WHERE user_id = ? AND id = ?').bind(u, id).first<Row>(); return r ? itemFrom(r) : null; },
    async getMany(u, ids) {
      const out: Item[] = [];
      for (const part of chunked([...new Set(ids)], 90)) {
        const { results } = await db.prepare(`SELECT * FROM items WHERE user_id = ? AND id IN (${marks(part.length)})`).bind(u, ...part).all<Row>();
        out.push(...results.map(itemFrom));
      }
      const order = new Map(ids.map((id, k) => [id, k]));
      return out.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    },
    async findBySha(u, sha) {
      const r = await db.prepare('SELECT * FROM items WHERE user_id = ? AND sha256 = ? ORDER BY trashed_at IS NOT NULL, created_at LIMIT 1').bind(u, sha).first<Row>();
      return r ? itemFrom(r) : null;
    },
    async update(u, id, p) {
      const cols = itemCols(p);
      if (!cols.length) return;
      await db.prepare(`UPDATE items SET ${cols.map((c) => `${c[0]} = ?`).join(', ')} WHERE user_id = ? AND id = ?`).bind(...cols.map((c) => c[1]), u, id).run();
    },
    async delete(u, id) { await db.prepare('DELETE FROM items WHERE user_id = ? AND id = ?').bind(u, id).run(); },
    async list(u, q) {
      const where = ['user_id = ?'];
      const args: unknown[] = [u];
      where.push(q.trashed ? 'trashed_at IS NOT NULL' : 'trashed_at IS NULL');
      // 받은 자료함은 승인 전까지 목록에 안 나온다 (FR-27)
      where.push("status != 'inbox'");
      if (q.categoryId === null) where.push('category_id IS NULL');
      else if (q.categoryId !== undefined) { where.push('category_id = ?'); args.push(q.categoryId); }
      if (q.categoryIds) { if (!q.categoryIds.length) return { items: [], nextCursor: null }; where.push(`category_id IN (${marks(q.categoryIds.length)})`); args.push(...q.categoryIds); }
      if (q.kinds?.length) { where.push(`kind IN (${marks(q.kinds.length)})`); args.push(...q.kinds); }
      if (q.from !== undefined) { where.push('created_at >= ?'); args.push(q.from); }
      if (q.to !== undefined) { where.push('created_at <= ?'); args.push(q.to); }
      if (q.tag) { where.push('EXISTS (SELECT 1 FROM json_each(items.tags) WHERE value = ?)'); args.push(q.tag); }
      const cur = decodeCursor(q.cursor);
      if (cur) { where.push('(created_at < ? OR (created_at = ? AND id < ?))'); args.push(cur.createdAt, cur.createdAt, cur.id); }
      const limit = q.limit ?? 50;
      const { results } = await db.prepare(`SELECT * FROM items WHERE ${where.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ?`).bind(...args, limit + 1).all<Row>();
      const items = results.slice(0, limit).map(itemFrom);
      const last = items[items.length - 1];
      return { items, nextCursor: results.length > limit && last ? encodeCursor(last.createdAt, last.id) : null };
    },
    async stats(u) {
      const r = await db.prepare('SELECT COUNT(*) AS c, COALESCE(SUM(size), 0) AS b FROM items WHERE user_id = ?').bind(u).first<{ c: number; b: number }>();
      return { count: Number(r?.c ?? 0), bytes: Number(r?.b ?? 0) };
    },
    async correctionStats(u) {
      const r = await db.prepare(`SELECT COUNT(*) AS c, COALESCE(SUM(CASE WHEN json_extract(user_edited, '$.category') = 1 OR json_extract(user_edited, '$.title') = 1 THEN 1 ELSE 0 END), 0) AS e
        FROM items WHERE user_id = ? AND ai_provider IN ('runner', 'workers-ai') AND trashed_at IS NULL`).bind(u).first<{ c: number; e: number }>();
      return { classified: Number(r?.c ?? 0), edited: Number(r?.e ?? 0) };
    },
    async statsAll() {
      const { results } = await db.prepare('SELECT user_id, COUNT(*) AS c, COALESCE(SUM(size), 0) AS b FROM items GROUP BY user_id').all<Row>();
      return new Map(results.map((r) => [String(r.user_id), { count: Number(r.c), bytes: Number(r.b) }]));
    },
    async matchMeta(u, words, limit) {
      const ws = [...new Set(words.map((w) => w.toLowerCase()).filter(Boolean))].slice(0, 8);
      if (!ws.length) return [];
      const esc = (w: string) => `%${w.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      const hay = "LOWER(title || ' ' || file_name || ' ' || tags || ' ' || summary_short)";
      const score = ws.map(() => `(CASE WHEN ${hay} LIKE ? ESCAPE '\\' THEN 1 ELSE 0 END)`).join(' + ');
      const { results } = await db.prepare(`SELECT id, (${score}) AS n FROM items WHERE user_id = ? AND trashed_at IS NULL AND status != 'inbox' AND (${score}) > 0 ORDER BY n DESC, created_at DESC LIMIT ?`)
        .bind(...ws.map(esc), u, ...ws.map(esc), limit).all<{ id: string }>();
      return results.map((r) => asItemId(r.id));
    },
    async universeRows(u, cats) {
      const named = cats?.filter((c): c is CategoryId => c !== null) ?? [];
      const filter = !cats ? '' : `AND (${[named.length ? `category_id IN (${named.map(() => '?').join(',')})` : '', cats.includes(null) ? 'category_id IS NULL' : ''].filter(Boolean).join(' OR ') || '0'})`;
      const { results } = await db.prepare(`SELECT id, title, kind, category_id, text_length, created_at, x, y, z, x2, y2 FROM items WHERE user_id = ? AND trashed_at IS NULL AND status != 'inbox' ${filter} ORDER BY created_at, id`)
        .bind(u, ...named).all<Row>();
      return results.map((r) => ({ id: asItemId(String(r.id)), title: String(r.title), kind: r.kind as ItemKind, categoryId: r.category_id ? asCategoryId(String(r.category_id)) : null, textLength: Number(r.text_length), createdAt: Number(r.created_at), layout: r.x === null || r.x === undefined ? null : { x: Number(r.x), y: Number(r.y), z: Number(r.z), x2: Number(r.x2), y2: Number(r.y2) } }));
    },
    async setLayouts(u, ls) {
      if (!ls.length) return 0;
      // 무료 플랜은 호출당 D1 쿼리 50개: 1,000개씩 JSON으로 묶어 한 문장에 갱신한다
      const r = (v: number) => Math.round(v * 1000) / 1000;
      const res = await db.batch(chunked(ls, 1000).map((part) => db.prepare(
        `UPDATE items SET x = j.x, y = j.y, z = j.z, x2 = j.x2, y2 = j.y2
         FROM (SELECT value ->> '$[0]' AS id, value ->> '$[1]' AS x, value ->> '$[2]' AS y, value ->> '$[3]' AS z, value ->> '$[4]' AS x2, value ->> '$[5]' AS y2 FROM json_each(?)) AS j
         WHERE items.user_id = ? AND items.id = j.id`,
      ).bind(JSON.stringify(part.map((l) => [l.id, r(l.layout.x), r(l.layout.y), r(l.layout.z), r(l.layout.x2), r(l.layout.y2)])), u)));
      return res.reduce((sum, x) => sum + Number(x.meta.changes ?? 0), 0);
    },
    async trashedBefore(at, limit) {
      const { results } = await db.prepare('SELECT * FROM items WHERE trashed_at IS NOT NULL AND trashed_at < ? ORDER BY trashed_at LIMIT ?').bind(at, limit).all<Row>();
      return results.map(itemFrom);
    },
  };
}

const chunkFrom = (r: Row): Chunk => ({ id: asChunkId(String(r.id)), itemId: asItemId(String(r.item_id)), userId: asUserId(String(r.user_id)), ord: Number(r.ord), text: String(r.text), locator: j(r.locator, {}) });

export function d1Chunks(db: D1Database): ChunkRepository {
  return {
    async removeUser(u) { await db.prepare('DELETE FROM chunks WHERE user_id = ?').bind(u).run(); },  // chunks_fts는 트리거가 함께 지운다
    async insertMany(cs) {
      // 조각마다 6개 바인딩: 한 문장에 15개씩, 한 번의 batch로
      const stmts = chunked(cs, 15).map((part) =>
        db.prepare(`INSERT OR REPLACE INTO chunks (id, item_id, user_id, ord, text, locator) VALUES ${part.map(() => '(?,?,?,?,?,?)').join(',')}`)
          .bind(...part.flatMap((c) => [c.id, c.itemId, c.userId, c.ord, c.text, JSON.stringify(c.locator)])));
      if (stmts.length) await db.batch(stmts);
    },
    async listByItem(u, it) { const { results } = await db.prepare('SELECT * FROM chunks WHERE user_id = ? AND item_id = ? ORDER BY ord').bind(u, it).all<Row>(); return results.map(chunkFrom); },
    async getMany(u, ids) {
      const out: Chunk[] = [];
      for (const part of chunked([...new Set(ids)], 90)) {
        const { results } = await db.prepare(`SELECT * FROM chunks WHERE user_id = ? AND id IN (${marks(part.length)})`).bind(u, ...part).all<Row>();
        out.push(...results.map(chunkFrom));
      }
      const order = new Map(ids.map((id, k) => [id, k]));
      return out.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    },
    async deleteByItem(u, it) { await db.prepare('DELETE FROM chunks WHERE user_id = ? AND item_id = ?').bind(u, it).run(); },
  };
}

/**
 * D1 키워드 색인. 본문은 chunks 표 하나에 있고 FTS5(trigram)가 트리거로 따라온다.
 * 그래서 index()는 chunks에 없는 조각만 넣는다. 3글자 미만 낱말은 trigram으로 못 찾아 LIKE로 보완한다 (실험 ①).
 */
export function d1KeywordIndex(db: D1Database, opts: { candidates?: number } = {}): KeywordIndex {
  const cap = opts.candidates ?? 300;
  return {
    // 키워드 색인은 chunks의 FTS 트리거라 조각을 지우면 같이 지워진다
    async removeUser(u) { await db.prepare('DELETE FROM chunks WHERE user_id = ?').bind(u).run(); },
    async index(u, cs) {
      const stmts = chunked(cs, 15).map((part) =>
        db.prepare(`INSERT OR IGNORE INTO chunks (id, item_id, user_id, ord, text, locator) VALUES ${part.map(() => '(?,?,?,0,?,\'{}\')').join(',')}`)
          .bind(...part.flatMap((c) => [c.id, c.itemId, u, c.text])));
      if (stmts.length) await db.batch(stmts);
    },
    async remove(u, it) { await db.prepare('DELETE FROM chunks WHERE user_id = ? AND item_id = ?').bind(u, it).run(); },
    async search(u, words, limit) {
      const ws = [...new Set(words.map((w) => w.trim().toLowerCase()).filter(Boolean))].slice(0, 8);
      if (!ws.length) return [];
      const long = ws.filter((w) => [...w].length >= 3);
      const short = ws.filter((w) => [...w].length < 3);
      const rows = new Map<string, Row>();
      if (long.length) {
        const match = long.map((w) => `"${w.replace(/"/g, '""')}"`).join(' OR ');
        const { results } = await db.prepare(
          'SELECT c.id, c.item_id, c.text FROM chunks_fts f JOIN chunks c ON c.rowid = f.rowid WHERE chunks_fts MATCH ? AND c.user_id = ? ORDER BY bm25(chunks_fts) LIMIT ?',
        ).bind(match, u, cap).all<Row>();
        for (const r of results) rows.set(String(r.id), r);
      }
      if (short.length) {
        const like = short.map(() => "LOWER(text) LIKE ? ESCAPE '\\'").join(' OR ');
        const { results } = await db.prepare(`SELECT id, item_id, text FROM chunks WHERE user_id = ? AND (${like}) LIMIT ?`)
          .bind(u, ...short.map((w) => `%${w.replace(/[\\%_]/g, (m) => `\\${m}`)}%`), cap).all<Row>();
        for (const r of results) rows.set(String(r.id), r);
      }
      const hits: KeywordHit[] = [];
      for (const r of rows.values()) {
        const score = keywordScoreText(String(r.text), ws);
        if (score > 0) hits.push({ chunkId: asChunkId(String(r.id)), itemId: asItemId(String(r.item_id)), score });
      }
      return hits.sort((a, b) => b.score - a.score || (a.chunkId < b.chunkId ? -1 : 1)).slice(0, limit);
    },
  };
}

const catFrom = (r: Row): Category => ({ id: asCategoryId(String(r.id)), userId: asUserId(String(r.user_id)), name: String(r.name), parentId: r.parent_id ? asCategoryId(String(r.parent_id)) : null, color: String(r.color), createdAt: Number(r.created_at) });

export function d1Categories(db: D1Database): CategoryRepository {
  return {
    async removeUser(u) { await db.prepare('DELETE FROM categories WHERE user_id = ?').bind(u).run(); },
    async list(u) { const { results } = await db.prepare('SELECT * FROM categories WHERE user_id = ? ORDER BY created_at, name').bind(u).all<Row>(); return results.map(catFrom); },
    async create(c) { await db.prepare('INSERT INTO categories (id, user_id, name, parent_id, color, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(c.id, c.userId, c.name, c.parentId, c.color, c.createdAt).run(); },
    async rename(u, id, name) { await db.prepare('UPDATE categories SET name = ? WHERE user_id = ? AND id = ?').bind(name, u, id).run(); },
    async delete(u, id) {
      await db.batch([
        db.prepare('UPDATE items SET category_id = NULL WHERE user_id = ? AND category_id = ?').bind(u, id),
        db.prepare('DELETE FROM categories WHERE user_id = ? AND id = ?').bind(u, id),
      ]);
    },
    async counts(u) {
      const { results } = await db.prepare('SELECT category_id AS id, COUNT(*) AS c FROM items WHERE user_id = ? AND category_id IS NOT NULL AND trashed_at IS NULL AND status != \'inbox\' GROUP BY category_id').bind(u).all<Row>();
      return new Map(results.map((r) => [asCategoryId(String(r.id)), Number(r.c)]));
    },
    async moveItems(u, from, to) {
      const r = await db.prepare('UPDATE items SET category_id = ? WHERE user_id = ? AND category_id = ?').bind(to, u, from).run();
      return r.meta.changes ?? 0;
    },
  };
}

const jobFrom = (r: Row): Job => ({
  id: asJobId(String(r.id)), userId: asUserId(String(r.user_id)), itemId: r.item_id ? asItemId(String(r.item_id)) : null, kind: r.kind as Job['kind'], status: r.status as Job['status'],
  attempts: Number(r.attempts), runAfter: Number(r.run_after), leaseUntil: n(r.lease_until), leasedBy: (r.leased_by as string | null) ?? null, payload: j(r.payload, {}),
  error: (r.error as string | null) ?? null, version: Number(r.version), createdAt: Number(r.created_at),
});

/** D1 작업 큐: 임대는 조건부 UPDATE … RETURNING으로 한 번에 (동시에 두 곳이 못 가져간다) */
export function d1Jobs(db: D1Database): JobQueue {
  const swap = async (id: string, version: number, set: string, args: unknown[]) => {
    const r = await db.prepare(`UPDATE jobs SET ${set}, version = version + 1 WHERE id = ? AND version = ?`).bind(...args, id, version).run();
    return (r.meta.changes ?? 0) > 0;
  };
  return {
    async removeUser(u, except) {
      if (except) await db.prepare('DELETE FROM jobs WHERE user_id = ? AND id <> ?').bind(u, except).run();
      else await db.prepare('DELETE FROM jobs WHERE user_id = ?').bind(u).run();
    },
    async enqueue(x) {
      await db.prepare('INSERT INTO jobs (id, user_id, item_id, kind, status, attempts, run_after, lease_until, leased_by, payload, error, version, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(x.id, x.userId, x.itemId, x.kind, x.status, x.attempts, x.runAfter, x.leaseUntil, x.leasedBy, JSON.stringify(x.payload), x.error, x.version, x.createdAt).run();
    },
    async lease({ kinds, userIds, now, leaseMs, by, limit }) {
      const conds = [`status IN ('queued','deferred')`, 'run_after <= ?', `kind IN (${marks(kinds.length)})`];
      const args: unknown[] = [now, ...kinds];
      if (userIds) {
        if (!userIds.length) return [];
        conds.push(`user_id IN (${marks(userIds.length)})`);
        args.push(...userIds);
      }
      const { results } = await db.prepare(
        `UPDATE jobs SET status = 'leased', attempts = attempts + 1, lease_until = ?, leased_by = ?, version = version + 1
         WHERE id IN (SELECT id FROM jobs WHERE ${conds.join(' AND ')} ORDER BY created_at, id LIMIT ?) AND status IN ('queued','deferred')
         RETURNING *`,
      ).bind(now + leaseMs, by, ...args, limit).all<Row>();
      return results.map(jobFrom).sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
    },
    async claim(id, { now, leaseMs, by }) {
      const r = await db.prepare("UPDATE jobs SET status = 'leased', attempts = attempts + 1, lease_until = ?, leased_by = ?, version = version + 1 WHERE id = ? AND status IN ('queued','deferred') RETURNING *")
        .bind(now + leaseMs, by, id).first<Row>();
      return r ? jobFrom(r) : null;
    },
    complete: (id, v) => swap(id, v, "status = 'done', lease_until = NULL", []),
    fail: (id, v, error, retryAt) => (retryAt === null
      ? swap(id, v, "status = 'failed', error = ?, lease_until = NULL", [error])
      : swap(id, v, "status = 'queued', error = ?, run_after = ?, lease_until = NULL, leased_by = NULL", [error, retryAt])),
    defer: (id, v, runAfter) => swap(id, v, "status = 'deferred', run_after = ?, lease_until = NULL, leased_by = NULL", [runAfter]),
    async releaseExpired(now) {
      const r = await db.prepare("UPDATE jobs SET status = 'queued', lease_until = NULL, version = version + 1 WHERE status = 'leased' AND lease_until < ?").bind(now).run();
      return r.meta.changes ?? 0;
    },
    async get(id) { const r = await db.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first<Row>(); return r ? jobFrom(r) : null; },
    async list(u, limit) { const { results } = await db.prepare('SELECT * FROM jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').bind(u, limit).all<Row>(); return results.map(jobFrom); },
  };
}

export function d1Usage(db: D1Database): UsageLedger {
  return {
    async removeUser(u) { await db.prepare('DELETE FROM ai_usage WHERE user_id = ?').bind(u).run(); },
    async record(r) {
      await db.prepare('INSERT INTO ai_usage (user_id, provider, model, purpose, input_tokens, output_tokens, neurons, ms, day, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .bind(r.userId, r.provider, r.model, r.purpose, r.inputTokens, r.outputTokens, r.neurons, r.ms, utcDay(r.at), r.at).run();
    },
    async daily(day, u) {
      const r = await db.prepare(`SELECT COUNT(*) AS calls, COALESCE(SUM(neurons),0) AS neurons, COALESCE(SUM(input_tokens),0) AS i, COALESCE(SUM(output_tokens),0) AS o FROM ai_usage WHERE day = ?${u ? ' AND user_id = ?' : ''}`)
        .bind(...(u ? [day, u] : [day])).first<Row>();
      return { calls: Number(r?.calls ?? 0), neurons: Number(r?.neurons ?? 0), inputTokens: Number(r?.i ?? 0), outputTokens: Number(r?.o ?? 0) };
    },
    async range(u, from, to) {
      const { results } = await db.prepare(
        `SELECT day, provider, purpose, COUNT(*) AS calls, SUM(input_tokens) AS i, SUM(output_tokens) AS o, SUM(neurons) AS n FROM ai_usage WHERE day BETWEEN ? AND ?${u ? ' AND user_id = ?' : ''} GROUP BY day, provider, purpose ORDER BY day, provider, purpose`,
      ).bind(...(u ? [from, to, u] : [from, to])).all<Row>();
      return results.map((r) => ({ day: String(r.day), provider: String(r.provider), purpose: String(r.purpose), calls: Number(r.calls), inputTokens: Number(r.i), outputTokens: Number(r.o), neurons: Number(r.n) }));
    },
  };
}

const FIELD_COL: Record<DailyField, string> = { neurons: 'neurons', aiCalls: 'ai_calls', kvWrites: 'kv_writes', uploads: 'uploads', dupSaves: 'dup_saves', cacheHits: 'cache_hits', searches: 'searches' };
const dailyFrom = (r: Row | null | undefined) => Object.fromEntries((Object.entries(FIELD_COL) as [DailyField, string][]).map(([f, c]) => [f, Number(r?.[c] ?? 0)])) as Record<DailyField, number>;
export function d1DailyCounters(db: D1Database): DailyCounters {
  return {
    async removeUser(u) { await db.prepare('DELETE FROM usage_daily WHERE user_id = ?').bind(u).run(); },
    async add(day, u, inc) {
      const fs = (Object.entries(inc) as [DailyField, number][]).filter(([, v]) => v);
      if (!fs.length) return;
      const cols = fs.map(([f]) => FIELD_COL[f]);
      await db.prepare(`INSERT INTO usage_daily (day, user_id, ${cols.join(',')}) VALUES (?, ?, ${marks(cols.length)})
        ON CONFLICT(day, user_id) DO UPDATE SET ${cols.map((c) => `${c} = ${c} + excluded.${c}`).join(', ')}`).bind(day, u, ...fs.map(([, v]) => v)).run();
    },
    async get(day, u) {
      const r = await db.prepare('SELECT * FROM usage_daily WHERE day = ? AND user_id = ?').bind(day, u).first<Row>();
      return dailyFrom(r);
    },
    async range(u, from, to) {
      const { results } = await db.prepare(`SELECT * FROM usage_daily WHERE day BETWEEN ? AND ? AND ${u === null ? "user_id <> '*'" : 'user_id = ?'} ORDER BY day, user_id`)
        .bind(...(u === null ? [from, to] : [from, to, u])).all<Row>();
      return results.map((r) => ({ day: String(r.day), userId: String(r.user_id), ...dailyFrom(r) }));
    },
  };
}

/** 원본 파일: KV `blob/<userId>/<sha256>`, 메타데이터에 MIME (값 최대 25MiB) */
export function kvBlobs(kv: KVNamespace): BlobStorage {
  return {
    async put(key, data, meta) { await kv.put(key, data, { metadata: { mime: meta.mime, size: data instanceof Uint8Array ? data.byteLength : meta.size ?? null } }); },
    async get(key) {
      const r = await kv.getWithMetadata<{ mime?: string }>(key, 'arrayBuffer');
      return r.value ? { data: new Uint8Array(r.value), mime: r.metadata?.mime ?? 'application/octet-stream' } : null;
    },
    async delete(key) { await kv.delete(key); },
  };
}

export function d1ItemLinks(db: D1Database): ItemLinks {
  return {
    async removeUser(u) { await db.prepare('DELETE FROM item_links WHERE user_id = ?').bind(u).run(); },
    async set(u, it, links) {
      await db.batch([
        db.prepare('DELETE FROM item_links WHERE user_id = ? AND item_id = ?').bind(u, it),
        ...links.slice(0, 10).map((l) => db.prepare('INSERT OR REPLACE INTO item_links (user_id, item_id, other_id, score) VALUES (?, ?, ?, ?)').bind(u, it, l.otherId, l.score)),
      ]);
    },
    async list(u) {
      const { results } = await db.prepare('SELECT item_id, other_id, score FROM item_links WHERE user_id = ?').bind(u).all<Row>();
      return results.map((r) => ({ itemId: asItemId(String(r.item_id)), otherId: asItemId(String(r.other_id)), score: Number(r.score) }));
    },
    async removeItem(u, it) { await db.prepare('DELETE FROM item_links WHERE user_id = ? AND (item_id = ? OR other_id = ?)').bind(u, it, it).run(); },
  };
}

const shareFrom = (r: Row): Share => ({
  id: asShareId(String(r.id)), token: String(r.token), ownerId: asUserId(String(r.owner_id)), scope: r.scope as Share['scope'], targetId: String(r.target_id),
  access: r.access as Share['access'], memberIds: j<string[]>(r.member_ids, []).map(asUserId), canUpload: Number(r.can_upload) === 1,
  expiresAt: n(r.expires_at), createdAt: Number(r.created_at), revokedAt: n(r.revoked_at),
});
export function d1Shares(db: D1Database): ShareRepository {
  return {
    async removeMember(u) {
      await db.prepare(`UPDATE shares SET member_ids = (SELECT COALESCE(json_group_array(value), '[]') FROM json_each(shares.member_ids) WHERE value <> ?1)
        WHERE EXISTS (SELECT 1 FROM json_each(shares.member_ids) WHERE value = ?1)`).bind(u).run();
    },
    async create(s) {
      await db.prepare('INSERT INTO shares (id, token, owner_id, scope, target_id, access, member_ids, can_upload, expires_at, created_at, revoked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .bind(s.id, s.token, s.ownerId, s.scope, s.targetId, s.access, JSON.stringify(s.memberIds), s.canUpload ? 1 : 0, s.expiresAt, s.createdAt, s.revokedAt).run();
    },
    async byToken(t) { const r = await db.prepare('SELECT * FROM shares WHERE token = ?').bind(t).first<Row>(); return r ? shareFrom(r) : null; },
    async get(o, id) { const r = await db.prepare('SELECT * FROM shares WHERE owner_id = ? AND id = ?').bind(o, id).first<Row>(); return r ? shareFrom(r) : null; },
    async listByOwner(o) { const { results } = await db.prepare('SELECT * FROM shares WHERE owner_id = ? ORDER BY created_at DESC, id DESC').bind(o).all<Row>(); return results.map(shareFrom); },
    async revoke(o, id, at) { const r = await db.prepare('UPDATE shares SET revoked_at = ? WHERE owner_id = ? AND id = ? AND revoked_at IS NULL').bind(at, o, id).run(); return (r.meta.changes ?? 0) > 0; },
    async deleteByOwner(o) { await db.prepare('DELETE FROM shares WHERE owner_id = ?').bind(o).run(); },
  };
}

export function d1Answers(db: D1Database): AnswerStore {
  const from = (r: Row): StoredAnswer => ({
    key: String(r.cache_key), userId: asUserId(String(r.user_id)), answer: String(r.answer), citations: j<number[]>(r.citations, []), chunkIds: j<string[]>(r.chunk_ids, []),
    locale: String(r.locale), provider: String(r.provider), model: String(r.model ?? ''), inputTokens: Number(r.input_tokens ?? 0), outputTokens: Number(r.output_tokens ?? 0), createdAt: Number(r.created_at),
  });
  return {
    async get(u, k) { const r = await db.prepare('SELECT * FROM answers WHERE user_id = ? AND cache_key = ?').bind(u, k).first<Row>(); return r ? from(r) : null; },
    async put(a) {
      await db.prepare('INSERT OR REPLACE INTO answers (cache_key, user_id, answer, citations, chunk_ids, locale, provider, model, input_tokens, output_tokens, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .bind(a.key, a.userId, a.answer, JSON.stringify(a.citations), JSON.stringify(a.chunkIds), a.locale, a.provider, a.model, a.inputTokens, a.outputTokens, a.createdAt).run();
    },
    async deleteByUser(u) { await db.prepare('DELETE FROM answers WHERE user_id = ?').bind(u).run(); },
  };
}

export function d1Inbox(db: D1Database): InboxRepository {
  const from = (r: Row): InboxEntry => ({ itemId: asItemId(String(r.item_id)), userId: asUserId(String(r.user_id)), shareId: asShareId(String(r.share_id)), guestName: String(r.guest_name), note: String(r.note), needsExtraction: Number(r.needs_extraction) === 1, filePending: Number(r.file_pending) === 1, createdAt: Number(r.created_at) });
  return {
    async removeUser(u) { await db.prepare('DELETE FROM inbox WHERE user_id = ?').bind(u).run(); },
    async add(e) {
      await db.prepare('INSERT INTO inbox (item_id, user_id, share_id, guest_name, note, needs_extraction, file_pending, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(e.itemId, e.userId, e.shareId, e.guestName, e.note, e.needsExtraction ? 1 : 0, e.filePending ? 1 : 0, e.createdAt).run();
    },
    async get(u, id) { const r = await db.prepare('SELECT * FROM inbox WHERE user_id = ? AND item_id = ?').bind(u, id).first<Row>(); return r ? from(r) : null; },
    async list(u) { const { results } = await db.prepare('SELECT * FROM inbox WHERE user_id = ? ORDER BY created_at DESC, item_id DESC LIMIT 200').bind(u).all<Row>(); return results.map(from); },
    async setFilePending(u, id, p) { await db.prepare('UPDATE inbox SET file_pending = ? WHERE user_id = ? AND item_id = ?').bind(p ? 1 : 0, u, id).run(); },
    async remove(u, id) { await db.prepare('DELETE FROM inbox WHERE user_id = ? AND item_id = ?').bind(u, id).run(); },
  };
}

export function d1Comments(db: D1Database): CommentRepository {
  const from = (r: Row): Comment => ({ id: String(r.id), userId: asUserId(String(r.user_id)), itemId: asItemId(String(r.item_id)), authorKind: r.author_kind as Comment['authorKind'], authorName: String(r.author_name), authorUserId: r.author_user_id ? asUserId(String(r.author_user_id)) : null, shareId: r.share_id ? asShareId(String(r.share_id)) : null, body: String(r.body), createdAt: Number(r.created_at) });
  return {
    async removeUser(u) { await db.prepare('DELETE FROM comments WHERE user_id = ?1 OR author_user_id = ?1').bind(u).run(); },
    async add(c) {
      await db.prepare('INSERT INTO comments (id, user_id, item_id, author_kind, author_name, author_user_id, share_id, body, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(c.id, c.userId, c.itemId, c.authorKind, c.authorName, c.authorUserId, c.shareId, c.body, c.createdAt).run();
    },
    async list(u, it) { const { results } = await db.prepare('SELECT * FROM comments WHERE user_id = ? AND item_id = ? ORDER BY created_at, id LIMIT 500').bind(u, it).all<Row>(); return results.map(from); },
    async remove(u, id) { const r = await db.prepare('DELETE FROM comments WHERE user_id = ? AND id = ?').bind(u, id).run(); return (r.meta.changes ?? 0) > 0; },
    async removeByItem(u, it) { await db.prepare('DELETE FROM comments WHERE user_id = ? AND item_id = ?').bind(u, it).run(); },
  };
}
