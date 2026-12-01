/**
 * 가짜 API의 취업 준비 부분: 서버와 같은 core 유스케이스를 메모리 저장소로 돌린다 (규칙만, Claude 없음).
 * 그래서 화면 테스트·시연에서도 공고 해석·갭 분석·면접 질문이 실제와 같은 규칙으로 나온다.
 */
import {
  knownValue, analyzeGap, answerQuestion, asChunkId, asItemId, careerMap, createExperience, ensureCompetencies, listPostingCards, moveApplication,
  drillTurn, addPracticeNote, deletePracticeNote, listPracticeNotes, mergeCompetencies, patchExperience, practiceFor, recommendForPosting, todayActions, prepareInterview, refreshInterview, githubRepos, githubRepoReport, publicJobs, registerCareerDoc, roleTrends, runCareerJob, setMatch, setPurpose, suggestForEssay,
} from '@dmi/core';
import type { AppError, Application, CareerDeps, CareerDoc, Competency, Experience, InterviewQuestion, Item, Match, Posting, Purpose, Requirement, Result, User } from '@dmi/core';
import type { ApplicationDto, CareerDocDto, CompetencyDto, ExperienceDto, MatchDto, PostingDto, QuestionDto, RequirementDto } from '@dmi/api-contract';
import type { CareerApi } from './client';
import { ApiError } from './client';

const STATUS: Record<string, number> = { not_found: 404, VALIDATION: 400 };
const unwrap = <T>(r: Result<T>): T => {
  if (!r.ok) { const e = r.error as AppError; throw new ApiError(e.code, (e.params ?? {}) as Record<string, string | number | boolean>, STATUS[e.code] ?? 400); }
  return r.value;
};
const postingDto = (p: Posting, title: string): PostingDto => ({ itemId: p.itemId, title, company: knownValue(p.company), role: knownValue(p.role), employment: knownValue(p.employment), deadline: p.deadline, stages: p.stages, duties: p.duties, updatedAt: p.updatedAt });
const reqDto = ({ userId: _u, ...r }: Requirement): RequirementDto => r;
const appDto = ({ userId: _u, ...a }: Application): ApplicationDto => a;
const matchDto = ({ userId: _u, ...m }: Match): MatchDto => m;
const docDto = (x: CareerDoc): CareerDocDto => ({ itemId: x.itemId, purpose: x.purpose, status: x.status, by: x.by });
const qDto = ({ userId: _u, ...q }: InterviewQuestion): QuestionDto => q;
const compDto = ({ userId: _u, ...c }: Competency): CompetencyDto => c;

export interface MockCareer {
  api: CareerApi;
  /** 가짜 자료 저장소에 항목이 생기면 같이 알려 준다 */
  added(a: { id: string; title: string; fileName: string; createdAt: number; chunks: string[]; purpose?: Purpose }): Promise<void>;
  appended(id: string, chunks: string[]): Promise<void>;
  trashed(id: string, at: number | null): Promise<void>;
  purged(id: string): Promise<void>;
}

export function mockCareer(d: CareerDeps, user: () => User): MockCareer {
  const counts = new Map<string, number>();
  /** 서버의 작업 루프 몫을 그 자리에서 돌린다. 화면이 여러 개를 한꺼번에 불러도 한 번만 돌고 모두 그 끝을 기다린다 */
  let running: Promise<void> | null = null;
  const pumpOnce = async () => {
    for (let k = 0; k < 3; k++) {
      const jobs = await d.jobs.lease({ kinds: ['career'], now: d.clock.now(), leaseMs: 60_000, by: 'mock', limit: 20 });
      if (!jobs.length) return;
      for (const j of jobs) await runCareerJob(d, j);
    }
  };
  const pump = () => (running ??= pumpOnce().finally(() => { running = null; }));
  const live = async (id: string | null): Promise<Item | null> => {
    if (!id) return null;
    const it = await d.items.get(user().id, asItemId(id));
    return it && it.trashedAt === null ? it : null;
  };
  const title = (it: Item) => it.title || it.fileName;
  const postingOf = async (id: string) => {
    await pump();
    const [p, it] = await Promise.all([d.career.getPosting(user().id, asItemId(id)), live(id)]);
    if (!p || !it) throw new ApiError('not_found', {}, 404);
    return { p, it };
  };
  const expDto = async (e: Experience): Promise<ExperienceDto> => {
    const it = await live(e.itemId);
    const { userId: _u, ...rest } = e;
    return { ...rest, itemTitle: it ? title(it) : null };
  };

  const api: CareerApi = {
    async postings() {
      await pump();
      const out = [];
      for (const c of await listPostingCards(d, user())) {
        const it = await live(c.posting.itemId);
        if (it) out.push({ posting: postingDto(c.posting, title(it)), application: appDto(c.application), readiness: c.readiness, dDay: c.dDay, requirementCount: c.requirementCount });
      }
      return out;
    },
    async posting(id) {
      const { p, it } = await postingOf(id);
      const u = user().id;
      const [reqs, apps, doc] = await Promise.all([d.career.listRequirements(u, p.itemId), d.career.listApplications(u), d.career.getDoc(u, p.itemId)]);
      const app = apps.find((a) => a.postingId === p.itemId);
      return { posting: postingDto(p, title(it)), requirements: reqs.sort((a, b) => a.ord - b.ord).map(reqDto), application: app ? appDto(app) : null, doc: doc ? docDto(doc) : null };
    },
    async patchPosting(id, patch) {
      const { it } = await postingOf(id);
      await d.career.updatePosting(user().id, asItemId(id), patch);
      return postingDto((await d.career.getPosting(user().id, asItemId(id)))!, title(it));
    },
    async patchRequirement(id, patch) {
      const pid = asItemId(id.split(':r')[0] ?? '');
      await postingOf(pid);
      await d.career.updateRequirement(user().id, id, patch);
      const r = (await d.career.listRequirements(user().id, pid)).find((x) => x.id === id);
      if (!r) throw new ApiError('not_found', {}, 404);
      return reqDto(r);
    },
    async gap(id) {
      const { it } = await postingOf(id);
      const g = unwrap(await analyzeGap(d, user(), asItemId(id)));
      return { posting: postingDto(g.posting, title(it)), readiness: g.readiness, nextSteps: g.nextSteps, by: g.by, refining: g.refining, dDay: g.dDay, rows: g.rows.map((r) => ({ requirement: reqDto(r.requirement), match: r.match ? matchDto(r.match) : null, experience: r.experience })) };
    },
    async setMatch(rid, verdict, experienceId) { return matchDto(unwrap(await setMatch(d, user(), rid, verdict, experienceId))); },
    async interview(id) {
      await postingOf(id);
      const r = unwrap(await prepareInterview(d, user(), asItemId(id)));
      return { questions: r.questions.sort((a, b) => a.ord - b.ord).map(qDto), refining: r.refining };
    },
    async publicJobs(q) { return unwrap(await publicJobs(d, user(), { q: q.q, itOnly: q.it, newcomer: q.newcomer, forMe: q.forMe })); },
    async githubRepos(login) { return unwrap(await githubRepos(d, login)); },
    async githubReport(owner, name, postingId) { return unwrap(await githubRepoReport(d, user(), owner, name, postingId ? asItemId(postingId) : undefined)); },
    async refreshInterview(id) {
      await postingOf(id);
      const r = unwrap(await refreshInterview(d, user(), asItemId(id)));
      return { questions: r.questions.sort((a, b) => a.ord - b.ord).map(qDto), refining: r.refining };
    },
    async answer(qid, answer) { return qDto(unwrap(await answerQuestion(d, user(), asItemId(qid.split(':q')[0] ?? ''), qid, answer))); },
    async move(id, stage, memo) { await postingOf(id); return appDto(unwrap(await moveApplication(d, user(), asItemId(id), stage, memo))); },
    async experiences() {
      await pump();
      const out: ExperienceDto[] = [];
      for (const e of (await d.career.listExperiences(user().id)).sort((a, b) => b.updatedAt - a.updatedAt || a.ord - b.ord)) if (!e.itemId || await live(e.itemId)) out.push(await expDto(e));
      return out;
    },
    async experience(id) {
      await pump();
      const e = await d.career.getExperience(user().id, id);
      if (!e || (e.itemId && !(await live(e.itemId)))) throw new ApiError('not_found', {}, 404);
      return expDto(e);
    },
    async createExperience(b) {
      if (!b.title?.trim()) throw new ApiError('VALIDATION', { field: 'title' }, 400);
      return expDto(await createExperience(d, user(), b));
    },
    async patchExperience(id, b) { return expDto(unwrap(await patchExperience(d, user(), id, b))); },
    async deleteExperience(id) {
      if (!(await d.career.getExperience(user().id, id))) throw new ApiError('not_found', {}, 404);
      await d.career.deleteExperience(user().id, id);
    },
    async competencies() { return (await ensureCompetencies(d, user().id)).map(compDto); },
    async map(id) { await pump(); return (await careerMap(d, user(), id ? asItemId(id) : undefined)).map((n) => ({ ...n, competency: compDto(n.competency) })); },
    async trends(role) { await pump(); return roleTrends(d, user(), role); },
    async doc(id) { await pump(); const x = await d.career.getDoc(user().id, asItemId(id)); return x ? docDto(x) : null; },
    async drill(b) { await pump(); return unwrap(await drillTurn(d, user(), { experienceId: b.experienceId, chain: b.chain ?? [] })); },
    async practice(id, style) { await pump(); return unwrap(await practiceFor(d, user(), id ? asItemId(id) : undefined, style ?? 'standard')); },
    async notes() { return listPracticeNotes(d, user()); },
    async addNote(b) { return unwrap(await addPracticeNote(d, user(), { text: b.text, mode: b.mode, context: b.context })); },
    async deleteNote(id) { unwrap(await deletePracticeNote(d, user(), id)); },
    async today() { await pump(); return todayActions(d, user()); },
    async recommend(id) {
      await postingOf(id);
      const r = await recommendForPosting(d, user(), asItemId(id));
      if (!r) throw new ApiError('not_found', {}, 404);
      const alive: typeof r.similar = [];
      for (const x of r.similar) if (await live(x.postingId)) alive.push(x);
      return { ...r, similar: alive };
    },
    async essay(b) {
      if (!b.question.trim()) throw new ApiError('VALIDATION', { field: 'question' }, 400);
      await pump();
      return suggestForEssay(d, user(), { question: b.question, postingId: b.postingId ? asItemId(b.postingId) : undefined, limit: b.limit ?? 700, draft: b.draft });
    },
    async mergeCompetency(id, into) { return unwrap(await mergeCompetencies(d, user(), id, into)).map(compDto); },
    async setPurpose(id, purpose) { const r = docDto(unwrap(await setPurpose(d, user(), asItemId(id), purpose))); await pump(); return r; },
  };

  return {
    api,
    async added(a) {
      const u = user();
      const id = asItemId(a.id);
      await d.items.create({
        id, userId: u.id, kind: 'text', title: a.title, fileName: a.fileName, mime: 'text/plain', size: 0, sha256: '', blobKey: null, sourceUrl: null, status: 'ready',
        summaryShort: '', summaryLong: '', docType: '', categoryId: null, tags: [], docDate: null, entities: [], memo: '', userEdited: {}, aiProvider: null, textLength: 0, layout: null,
        createdAt: a.createdAt, updatedAt: a.createdAt, trashedAt: null,
      });
      counts.set(a.id, 0);
      await this.appended(a.id, a.chunks);
      await registerCareerDoc(d, u, id, a.purpose, a.chunks.slice(0, 3).join('\n'));
    },
    async appended(id, chunks) {
      const u = user();
      const start = counts.get(id) ?? 0;
      counts.set(id, start + chunks.length);
      await d.chunks.insertMany(chunks.map((text, k) => ({ id: asChunkId(`${id}:${start + k}`), itemId: asItemId(id), userId: u.id, ord: start + k, text, locator: {} })));
    },
    async trashed(id, at) { await d.items.update(user().id, asItemId(id), { trashedAt: at }); },
    async purged(id) { await d.career.removeItem(user().id, asItemId(id)); await d.items.delete(user().id, asItemId(id)); },
  };
}
