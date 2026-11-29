/** 메모리 CareerRepository: 테스트·화면 개발용 (계약 테스트로 SQLite와 같은 동작을 보장) */
import type { Application, CareerDoc, CareerRepository, Competency, Experience, GapMeta, InterviewQuestion, Match, Posting, Requirement } from '@dmi/core';

const clone = <T>(x: T): T => structuredClone(x);
export function memoryCareer(): CareerRepository {
  const docs = new Map<string, CareerDoc>();
  const comps = new Map<string, Competency>();
  const posts = new Map<string, Posting>();
  const reqs = new Map<string, Requirement>();
  const exps = new Map<string, Experience>();
  const matches = new Map<string, Match>();
  const metas = new Map<string, GapMeta>();
  const apps = new Map<string, Application>();
  const qs = new Map<string, InterviewQuestion>();
  const k = (u: string, id: string) => `${u}\u0000${id}`;
  const mine = <T extends { userId: string }>(m: Map<string, T>, u: string) => [...m.values()].filter((x) => x.userId === u).map(clone);
  const dropPostingDerived = (u: string, postingId: string) => {
    for (const [key, m] of matches) if (m.userId === u && reqs.get(k(u, m.requirementId))?.postingId === postingId) matches.delete(key);
    metas.delete(k(u, postingId));
  };
  return {
    async getDoc(u, id) { return clone(docs.get(k(u, id)) ?? null); },
    async setDoc(d) { docs.set(k(d.userId, d.itemId), clone(d)); },
    async listDocs(u, p) { return mine(docs, u).filter((d) => !p || d.purpose === p).sort((a, b) => a.updatedAt - b.updatedAt); },

    async listCompetencies(u) { return mine(comps, u).sort((a, b) => a.id.localeCompare(b.id)); },
    async upsertCompetency(c) { comps.set(k(c.userId, c.id), clone(c)); },
    async mergeCompetency(u, from, to) {
      for (const r of reqs.values()) if (r.userId === u && r.competencyId === from) r.competencyId = to;
      for (const e of exps.values()) if (e.userId === u && e.competencyIds.includes(from)) e.competencyIds = [...new Set(e.competencyIds.map((x) => (x === from ? to : x)))];
      comps.delete(k(u, from));
    },

    async getPosting(u, id) { return clone(posts.get(k(u, id)) ?? null); },
    async listPostings(u) { return mine(posts, u).sort((a, b) => b.updatedAt - a.updatedAt); },
    async savePosting(p, rs) {
      dropPostingDerived(p.userId, p.itemId);
      for (const [key, r] of reqs) if (r.userId === p.userId && r.postingId === p.itemId) reqs.delete(key);
      posts.set(k(p.userId, p.itemId), clone(p));
      for (const r of rs) reqs.set(k(r.userId, r.id), clone(r));
    },
    async updatePosting(u, id, patch) { const p = posts.get(k(u, id)); if (p) Object.assign(p, clone(patch)); },
    async listRequirements(u, postingId) { return mine(reqs, u).filter((r) => r.postingId === postingId).sort((a, b) => a.ord - b.ord); },
    async updateRequirement(u, id, patch) { const r = reqs.get(k(u, id)); if (r) Object.assign(r, clone(patch)); },
    async allRequirements(u) { return mine(reqs, u).sort((a, b) => a.postingId.localeCompare(b.postingId) || a.ord - b.ord); },

    async listExperiences(u) { return mine(exps, u).sort((a, b) => a.ord - b.ord || a.id.localeCompare(b.id)); },
    async getExperience(u, id) { return clone(exps.get(k(u, id)) ?? null); },
    async saveExperience(e) { exps.set(k(e.userId, e.id), clone(e)); },
    async deleteExperience(u, id) { exps.delete(k(u, id)); },

    async listMatches(u, postingId) { return mine(matches, u).filter((m) => reqs.get(k(u, m.requirementId))?.postingId === postingId); },
    async saveMatches(u, ms) { for (const m of ms) matches.set(k(u, m.requirementId), clone({ ...m, userId: u })); },
    async getGapMeta(u, id) { return clone(metas.get(k(u, id)) ?? null); },
    async saveGapMeta(m) { metas.set(k(m.userId, m.postingId), clone(m)); },

    async listApplications(u) { return mine(apps, u); },
    async saveApplication(a) { apps.set(k(a.userId, a.postingId), clone(a)); },

    async listQuestions(u, postingId) { return mine(qs, u).filter((q) => q.postingId === postingId).sort((a, b) => a.ord - b.ord); },
    async replaceQuestions(u, postingId, list) {
      for (const [key, q] of qs) if (q.userId === u && q.postingId === postingId) qs.delete(key);
      list.forEach((q, i) => qs.set(k(u, q.id), clone({ ...q, ord: i })));
    },
    async saveQuestion(q) {
      // SQL과 같게: 순서·공고·출처는 그대로, 글·답·피드백만 바꾼다
      const cur = qs.get(k(q.userId, q.id));
      if (cur) qs.set(k(q.userId, q.id), { ...cur, text: q.text, answer: q.answer, feedback: clone(q.feedback), updatedAt: q.updatedAt });
    },

    async removeItem(u, itemId) {
      docs.delete(k(u, itemId));
      dropPostingDerived(u, itemId);
      for (const [key, r] of reqs) if (r.userId === u && r.postingId === itemId) reqs.delete(key);
      posts.delete(k(u, itemId));
      apps.delete(k(u, itemId));
      for (const [key, q] of qs) if (q.userId === u && q.postingId === itemId) qs.delete(key);
      for (const [key, e] of exps) if (e.userId === u && e.itemId === itemId) exps.delete(key);
    },
  };
}
