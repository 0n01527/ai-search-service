/** CareerRepository의 SQL 구현: D1과 내 PC의 SQLite(D1 호환 층)에서 같은 SQL로 돈다 (계약 테스트 공통) */
import { asChunkId, asItemId, asUserId } from '@dmi/core';
import type { Application, CareerDoc, CareerRepository, Competency, Experience, GapMeta, InterviewQuestion, Match, Posting, Requirement } from '@dmi/core';

type Row = Record<string, unknown>;
const j = <T>(v: unknown, d: T): T => { try { return typeof v === 'string' ? (JSON.parse(v) as T) : d; } catch { return d; } };
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const n = (v: unknown) => Number(v ?? 0);

const docFrom = (r: Row): CareerDoc => ({ itemId: asItemId(s(r.item_id)), userId: asUserId(s(r.user_id)), purpose: s(r.purpose) as CareerDoc['purpose'], status: s(r.status) as CareerDoc['status'], by: (r.by ?? null) as CareerDoc['by'], updatedAt: n(r.updated_at) });
const compFrom = (r: Row): Competency => ({ id: s(r.id), userId: asUserId(s(r.user_id)), name: s(r.name), ...(r.name_en ? { nameEn: s(r.name_en) } : {}), kind: s(r.kind) as Competency['kind'], aliases: j(r.aliases, []) });
const postFrom = (r: Row): Posting => ({ itemId: asItemId(s(r.item_id)), userId: asUserId(s(r.user_id)), company: s(r.company), role: s(r.role), employment: s(r.employment), deadline: (r.deadline ?? null) as string | null, stages: j(r.stages, []), duties: j(r.duties, []), updatedAt: n(r.updated_at) });
const reqFrom = (r: Row): Requirement => ({ id: s(r.id), userId: asUserId(s(r.user_id)), postingId: asItemId(s(r.posting_id)), ord: n(r.ord), text: s(r.text), kind: s(r.kind) as Requirement['kind'], competencyId: (r.competency_id ?? null) as string | null, chunkId: asChunkId(s(r.chunk_id)), quote: s(r.quote) });
const expFrom = (r: Row): Experience => ({ id: s(r.id), userId: asUserId(s(r.user_id)), itemId: r.item_id ? asItemId(s(r.item_id)) : null, ord: n(r.ord), title: s(r.title), period: s(r.period), role: s(r.role), star: { s: s(r.s), t: s(r.t), a: s(r.a), r: s(r.r) }, skills: j(r.skills, []), competencyIds: j(r.competency_ids, []), evidence: j<string[]>(r.evidence, []).map(asChunkId), edited: j(r.edited, []), updatedAt: n(r.updated_at) });
const matchFrom = (r: Row): Match => ({ requirementId: s(r.requirement_id), userId: asUserId(s(r.user_id)), experienceId: (r.experience_id ?? null) as string | null, verdict: s(r.verdict) as Match['verdict'], reason: s(r.reason), by: s(r.by) as Match['by'], updatedAt: n(r.updated_at) });
const metaFrom = (r: Row): GapMeta => ({ postingId: asItemId(s(r.posting_id)), userId: asUserId(s(r.user_id)), nextSteps: j(r.next_steps, []), by: s(r.by) as GapMeta['by'], fingerprint: s(r.fingerprint), updatedAt: n(r.updated_at) });
const appFrom = (r: Row): Application => ({ postingId: asItemId(s(r.posting_id)), userId: asUserId(s(r.user_id)), stage: s(r.stage) as Application['stage'], dates: j(r.dates, {}), memo: s(r.memo), updatedAt: n(r.updated_at) });
const qFrom = (r: Row): InterviewQuestion => ({ id: s(r.id), userId: asUserId(s(r.user_id)), postingId: asItemId(s(r.posting_id)), ord: n(r.ord), text: s(r.text), kind: s(r.kind) as InterviewQuestion['kind'], source: j(r.source, {}), answer: s(r.answer), feedback: j(r.feedback, []), by: s(r.by) as InterviewQuestion['by'], updatedAt: n(r.updated_at) });

export function d1Career(db: D1Database): CareerRepository {
  const all = async (sql: string, ...args: unknown[]) => (await db.prepare(sql).bind(...args).all<Row>()).results;
  const one = async (sql: string, ...args: unknown[]) => db.prepare(sql).bind(...args).first<Row>();
  const insertReq = (r: Requirement) => db.prepare('INSERT INTO requirements (id, user_id, posting_id, ord, text, kind, competency_id, chunk_id, quote) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(r.id, r.userId, r.postingId, r.ord, r.text, r.kind, r.competencyId, r.chunkId, r.quote);
  const dropDerived = (u: string, postingId: string) => [
    db.prepare('DELETE FROM matches WHERE user_id = ? AND posting_id = ?').bind(u, postingId),
    db.prepare('DELETE FROM gap_meta WHERE user_id = ? AND posting_id = ?').bind(u, postingId),
  ];
  return {
    async getDoc(u, id) { const r = await one('SELECT * FROM career_docs WHERE user_id = ? AND item_id = ?', u, id); return r ? docFrom(r) : null; },
    async setDoc(d) {
      await db.prepare('INSERT INTO career_docs (item_id, user_id, purpose, status, by, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, item_id) DO UPDATE SET purpose = excluded.purpose, status = excluded.status, by = excluded.by, updated_at = excluded.updated_at')
        .bind(d.itemId, d.userId, d.purpose, d.status, d.by, d.updatedAt).run();
    },
    async listDocs(u, p) { return (await all(`SELECT * FROM career_docs WHERE user_id = ?${p ? ' AND purpose = ?' : ''} ORDER BY updated_at`, ...(p ? [u, p] : [u]))).map(docFrom); },

    async listCompetencies(u) { return (await all('SELECT * FROM competencies WHERE user_id = ? ORDER BY id', u)).map(compFrom); },
    async upsertCompetency(c) {
      await db.prepare('INSERT INTO competencies (id, user_id, name, name_en, kind, aliases) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, id) DO UPDATE SET name = excluded.name, name_en = excluded.name_en, kind = excluded.kind, aliases = excluded.aliases')
        .bind(c.id, c.userId, c.name, c.nameEn ?? null, c.kind, JSON.stringify(c.aliases)).run();
    },
    async mergeCompetency(u, from, to) {
      const exps = (await all('SELECT id, competency_ids FROM experiences WHERE user_id = ?', u)).filter((r) => j<string[]>(r.competency_ids, []).includes(from));
      await db.batch([
        db.prepare('UPDATE requirements SET competency_id = ? WHERE user_id = ? AND competency_id = ?').bind(to, u, from),
        ...exps.map((r) => db.prepare('UPDATE experiences SET competency_ids = ? WHERE user_id = ? AND id = ?').bind(JSON.stringify([...new Set(j<string[]>(r.competency_ids, []).map((x) => (x === from ? to : x)))]), u, r.id)),
        db.prepare('DELETE FROM competencies WHERE user_id = ? AND id = ?').bind(u, from),
      ]);
    },

    async getPosting(u, id) { const r = await one('SELECT * FROM postings WHERE user_id = ? AND item_id = ?', u, id); return r ? postFrom(r) : null; },
    async listPostings(u) { return (await all('SELECT * FROM postings WHERE user_id = ? ORDER BY updated_at DESC', u)).map(postFrom); },
    async savePosting(p, rs) {
      await db.batch([
        ...dropDerived(p.userId, p.itemId),
        db.prepare('DELETE FROM requirements WHERE user_id = ? AND posting_id = ?').bind(p.userId, p.itemId),
        db.prepare('INSERT INTO postings (item_id, user_id, company, role, employment, deadline, stages, duties, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, item_id) DO UPDATE SET company = excluded.company, role = excluded.role, employment = excluded.employment, deadline = excluded.deadline, stages = excluded.stages, duties = excluded.duties, updated_at = excluded.updated_at')
          .bind(p.itemId, p.userId, p.company, p.role, p.employment, p.deadline, JSON.stringify(p.stages), JSON.stringify(p.duties), p.updatedAt),
        ...rs.map(insertReq),
      ]);
    },
    async updatePosting(u, id, patch) {
      const sets: string[] = []; const args: unknown[] = [];
      for (const [k, col] of [['company', 'company'], ['role', 'role'], ['employment', 'employment'], ['deadline', 'deadline']] as const) if (k in patch) { sets.push(`${col} = ?`); args.push(patch[k] ?? null); }
      if (sets.length) await db.prepare(`UPDATE postings SET ${sets.join(', ')} WHERE user_id = ? AND item_id = ?`).bind(...args, u, id).run();
    },
    async listRequirements(u, postingId) { return (await all('SELECT * FROM requirements WHERE user_id = ? AND posting_id = ? ORDER BY ord', u, postingId)).map(reqFrom); },
    async updateRequirement(u, id, patch) {
      const sets: string[] = []; const args: unknown[] = [];
      for (const [k, col] of [['kind', 'kind'], ['competencyId', 'competency_id'], ['text', 'text']] as const) if (k in patch) { sets.push(`${col} = ?`); args.push(patch[k] ?? null); }
      if (sets.length) await db.prepare(`UPDATE requirements SET ${sets.join(', ')} WHERE user_id = ? AND id = ?`).bind(...args, u, id).run();
    },
    async allRequirements(u) { return (await all('SELECT * FROM requirements WHERE user_id = ? ORDER BY posting_id, ord', u)).map(reqFrom); },

    async listExperiences(u) { return (await all('SELECT * FROM experiences WHERE user_id = ? ORDER BY ord, id', u)).map(expFrom); },
    async getExperience(u, id) { const r = await one('SELECT * FROM experiences WHERE user_id = ? AND id = ?', u, id); return r ? expFrom(r) : null; },
    async saveExperience(e) {
      await db.prepare(`INSERT INTO experiences (id, user_id, item_id, ord, title, period, role, s, t, a, r, skills, competency_ids, evidence, edited, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id, id) DO UPDATE SET item_id = excluded.item_id, ord = excluded.ord, title = excluded.title, period = excluded.period, role = excluded.role, s = excluded.s, t = excluded.t, a = excluded.a, r = excluded.r, skills = excluded.skills, competency_ids = excluded.competency_ids, evidence = excluded.evidence, edited = excluded.edited, updated_at = excluded.updated_at`)
        .bind(e.id, e.userId, e.itemId, e.ord, e.title, e.period, e.role, e.star.s, e.star.t, e.star.a, e.star.r, JSON.stringify(e.skills), JSON.stringify(e.competencyIds), JSON.stringify(e.evidence), JSON.stringify(e.edited), e.updatedAt).run();
    },
    async deleteExperience(u, id) { await db.prepare('DELETE FROM experiences WHERE user_id = ? AND id = ?').bind(u, id).run(); },

    async listMatches(u, postingId) { return (await all('SELECT * FROM matches WHERE user_id = ? AND posting_id = ?', u, postingId)).map(matchFrom); },
    async saveMatches(u, ms) {
      if (!ms.length) return;
      // 공고 id는 요구 항목에서 (판정만 따로 오는 경우)
      const ids = [...new Set(ms.map((m) => m.requirementId))];
      const posting = new Map((await all(`SELECT id, posting_id FROM requirements WHERE user_id = ? AND id IN (${ids.map(() => '?').join(',')})`, u, ...ids)).map((r) => [s(r.id), s(r.posting_id)]));
      await db.batch(ms.filter((m) => posting.has(m.requirementId)).map((m) => db.prepare('INSERT INTO matches (requirement_id, user_id, posting_id, experience_id, verdict, reason, by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, requirement_id) DO UPDATE SET experience_id = excluded.experience_id, verdict = excluded.verdict, reason = excluded.reason, by = excluded.by, updated_at = excluded.updated_at')
        .bind(m.requirementId, u, posting.get(m.requirementId), m.experienceId, m.verdict, m.reason, m.by, m.updatedAt)));
    },
    async getGapMeta(u, id) { const r = await one('SELECT * FROM gap_meta WHERE user_id = ? AND posting_id = ?', u, id); return r ? metaFrom(r) : null; },
    async saveGapMeta(m) {
      await db.prepare('INSERT INTO gap_meta (posting_id, user_id, next_steps, by, fingerprint, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, posting_id) DO UPDATE SET next_steps = excluded.next_steps, by = excluded.by, fingerprint = excluded.fingerprint, updated_at = excluded.updated_at')
        .bind(m.postingId, m.userId, JSON.stringify(m.nextSteps), m.by, m.fingerprint, m.updatedAt).run();
    },

    async listApplications(u) { return (await all('SELECT * FROM applications WHERE user_id = ? ORDER BY updated_at DESC', u)).map(appFrom); },
    async saveApplication(a) {
      await db.prepare('INSERT INTO applications (posting_id, user_id, stage, dates, memo, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, posting_id) DO UPDATE SET stage = excluded.stage, dates = excluded.dates, memo = excluded.memo, updated_at = excluded.updated_at')
        .bind(a.postingId, a.userId, a.stage, JSON.stringify(a.dates), a.memo, a.updatedAt).run();
    },

    async listQuestions(u, postingId) { return (await all('SELECT * FROM interview_questions WHERE user_id = ? AND posting_id = ? ORDER BY ord', u, postingId)).map(qFrom); },
    async replaceQuestions(u, postingId, list) {
      await db.batch([
        db.prepare('DELETE FROM interview_questions WHERE user_id = ? AND posting_id = ?').bind(u, postingId),
        ...list.map((q, i) => db.prepare('INSERT INTO interview_questions (id, user_id, posting_id, ord, text, kind, source, answer, feedback, by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(q.id, u, postingId, i, q.text, q.kind, JSON.stringify(q.source), q.answer, JSON.stringify(q.feedback), q.by, q.updatedAt)),
      ]);
    },
    async saveQuestion(q) {
      await db.prepare('UPDATE interview_questions SET text = ?, answer = ?, feedback = ?, updated_at = ? WHERE user_id = ? AND id = ?')
        .bind(q.text, q.answer, JSON.stringify(q.feedback), q.updatedAt, q.userId, q.id).run();
    },

    async removeItem(u, itemId) {
      await db.batch([
        db.prepare('DELETE FROM career_docs WHERE user_id = ? AND item_id = ?').bind(u, itemId),
        ...dropDerived(u, itemId),
        db.prepare('DELETE FROM requirements WHERE user_id = ? AND posting_id = ?').bind(u, itemId),
        db.prepare('DELETE FROM postings WHERE user_id = ? AND item_id = ?').bind(u, itemId),
        db.prepare('DELETE FROM applications WHERE user_id = ? AND posting_id = ?').bind(u, itemId),
        db.prepare('DELETE FROM interview_questions WHERE user_id = ? AND posting_id = ?').bind(u, itemId),
        db.prepare('DELETE FROM experiences WHERE user_id = ? AND item_id = ?').bind(u, itemId),
      ]);
    },
  };
}
