/** 취업 준비 API (설계서 8장): 공고 · 경험 카드 · 갭 분석 · 면접 · 지원 현황 · 역량 지도 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import { knownValue, analyzeGap, answerQuestion, asItemId, careerMap, createExperience, ensureCompetencies, drillTurn, addPracticeNote, deletePracticeNote, listPracticeNotes, listPostingCards, mergeCompetencies, practiceFor, recommendForPosting, todayActions, moveApplication, patchExperience, prepareInterview, refreshInterview, PRACTICE_STYLES, githubRepos, githubRepoReport, publicJobs, roleTrends, setMatch, setPurpose, suggestForEssay } from '@dmi/core';
import type { Application, CareerDoc, Experience, GapView, InterviewQuestion, Item, ItemId, Match, Posting, Requirement, User } from '@dmi/core';
import { drillBody, practiceNoteBody, answerQuestionBody, applicationBody, createExperienceBody, essayBody, experienceBody, matchBody, mergeBody, patchPostingBody, patchRequirementBody, purposeBody } from '@dmi/api-contract';
import type { ApplicationDto, CareerDocDto, ExperienceDto, GapDto, MatchDto, PostingDetailDto, PostingDto, QuestionDto, RequirementDto } from '@dmi/api-contract';
import type { AppEnv } from '../env';
import type { Deps } from '../deps';
import { body, fail } from '../http';
import { requireUser } from '../session';

// ---------- DTO (userId는 화면에 보내지 않는다) ----------
const postingDto = (p: Posting, title: string): PostingDto => ({ itemId: p.itemId, title, company: knownValue(p.company), role: knownValue(p.role), employment: knownValue(p.employment), deadline: p.deadline, stages: p.stages, duties: p.duties, updatedAt: p.updatedAt });
const reqDto = (r: Requirement): RequirementDto => ({ id: r.id, postingId: r.postingId, ord: r.ord, text: r.text, kind: r.kind, competencyId: r.competencyId, chunkId: r.chunkId, quote: r.quote });
const appDto = (a: Application): ApplicationDto => ({ postingId: a.postingId, stage: a.stage, dates: a.dates, memo: a.memo, updatedAt: a.updatedAt });
const matchDto = (m: Match): MatchDto => ({ requirementId: m.requirementId, experienceId: m.experienceId, verdict: m.verdict, reason: m.reason, by: m.by, updatedAt: m.updatedAt });
const docDto = (x: CareerDoc): CareerDocDto => ({ itemId: x.itemId, purpose: x.purpose, status: x.status, by: x.by });
const qDto = (q: InterviewQuestion): QuestionDto => ({ id: q.id, postingId: q.postingId, ord: q.ord, text: q.text, kind: q.kind, source: q.source, answer: q.answer, feedback: q.feedback, by: q.by, updatedAt: q.updatedAt });
const expDto = (e: Experience, items: Map<string, Item>): ExperienceDto => ({
  id: e.id, itemId: e.itemId, itemTitle: e.itemId ? (items.get(e.itemId)?.title || items.get(e.itemId)?.fileName || null) : null, ord: e.ord, title: e.title, period: e.period, role: e.role,
  star: e.star, skills: e.skills, competencyIds: e.competencyIds, evidence: e.evidence, edited: e.edited, updatedAt: e.updatedAt,
});
const gapDto = (g: GapView, title: string): GapDto => ({
  posting: postingDto(g.posting, title), readiness: g.readiness, nextSteps: g.nextSteps, by: g.by, refining: g.refining, dDay: g.dDay,
  rows: g.rows.map((r) => ({ requirement: reqDto(r.requirement), match: r.match ? matchDto(r.match) : null, experience: r.experience })),
});

const deps = (c: Context<AppEnv>): Deps => c.get('deps');
const me = (c: Context<AppEnv>): User => c.get('user')!;

/** 휴지통에 있는 자료에서 나온 공고·카드는 보이지 않게 (영구 삭제 때 지워진다) */
async function liveItem(d: Deps, u: User, id: ItemId | string | null): Promise<Item | null> {
  if (!id) return null;
  const it = await d.items.get(u.id, asItemId(String(id)));
  return it && it.trashedAt === null ? it : null;
}
async function liveItems(d: Deps, u: User, ids: (string | null)[]): Promise<Map<string, Item>> {
  const out = new Map<string, Item>();
  for (const id of new Set(ids.filter((x): x is string => !!x))) { const it = await liveItem(d, u, id); if (it) out.set(id, it); }
  return out;
}
const titleOf = (it: Item) => it.title || it.fileName;

/** 공고 하나를 쓰는 라우트의 공통 확인: 살아 있는 내 공고인지 */
async function postingOf(c: Context<AppEnv>): Promise<{ posting: Posting; item: Item } | null> {
  const d = deps(c), u = me(c);
  const id = asItemId(c.req.param('id') ?? c.req.param('postingId') ?? '');
  const [posting, item] = await Promise.all([d.career.getPosting(u.id, id), liveItem(d, u, id)]);
  return posting && item ? { posting, item } : null;
}

export const careerRoutes = new Hono<AppEnv>()
  .use('/career/*', requireUser)

  // ---------- 자료의 용도 ----------
  .get('/career/docs/:itemId', async (c) => {
    const x = await deps(c).career.getDoc(me(c).id, asItemId(c.req.param('itemId')));
    return x ? c.json({ doc: docDto(x) }) : fail(c, { code: 'not_found' });
  })
  .put('/career/docs/:itemId/purpose', async (c) => {
    const b = await body(c, purposeBody);
    if (!b.ok) return b.res;
    const r = await setPurpose(deps(c), me(c), asItemId(c.req.param('itemId')), b.data.purpose);
    return r.ok ? c.json({ doc: docDto(r.value) }) : fail(c, r.error);
  })

  // ---------- 공고 ----------
  .get('/career/postings', async (c) => {
    const d = deps(c), u = me(c);
    const cards = await listPostingCards(d, u);
    const items = await liveItems(d, u, cards.map((x) => x.posting.itemId));
    return c.json({
      postings: cards.filter((x) => items.has(x.posting.itemId)).map((x) => ({ posting: postingDto(x.posting, titleOf(items.get(x.posting.itemId)!)), application: appDto(x.application), readiness: x.readiness, dDay: x.dDay, requirementCount: x.requirementCount })),
    });
  })
  .get('/career/postings/:id', async (c) => {
    const p = await postingOf(c);
    if (!p) return fail(c, { code: 'not_found' });
    const d = deps(c), u = me(c);
    const [reqs, apps, doc] = await Promise.all([d.career.listRequirements(u.id, p.posting.itemId), d.career.listApplications(u.id), d.career.getDoc(u.id, p.posting.itemId)]);
    const app = apps.find((a) => a.postingId === p.posting.itemId);
    const out: PostingDetailDto = { posting: postingDto(p.posting, titleOf(p.item)), requirements: reqs.sort((a, b) => a.ord - b.ord).map(reqDto), application: app ? appDto(app) : null, doc: doc ? docDto(doc) : null };
    return c.json(out);
  })
  .patch('/career/postings/:id', async (c) => {
    const b = await body(c, patchPostingBody);
    if (!b.ok) return b.res;
    const p = await postingOf(c);
    if (!p) return fail(c, { code: 'not_found' });
    await deps(c).career.updatePosting(me(c).id, p.posting.itemId, b.data);
    const next = await deps(c).career.getPosting(me(c).id, p.posting.itemId);
    return c.json({ posting: postingDto(next!, titleOf(p.item)) });
  })
  .patch('/career/requirements/:id', async (c) => {
    const b = await body(c, patchRequirementBody);
    if (!b.ok) return b.res;
    const d = deps(c), u = me(c);
    const id = c.req.param('id');
    const postingId = asItemId(id.split(':r')[0] ?? '');
    const reqs = await d.career.listRequirements(u.id, postingId);
    if (!reqs.some((r) => r.id === id) || !(await liveItem(d, u, postingId))) return fail(c, { code: 'not_found' });
    if (b.data.competencyId && !(await ensureCompetencies(d, u.id)).some((x) => x.id === b.data.competencyId)) return fail(c, { code: 'VALIDATION', params: { field: 'competencyId' } });
    await d.career.updateRequirement(u.id, id, b.data);
    const next = (await d.career.listRequirements(u.id, postingId)).find((r) => r.id === id)!;
    return c.json({ requirement: reqDto(next) });
  })

  // ---------- 갭 분석 ----------
  .get('/career/postings/:id/gap', async (c) => {
    const p = await postingOf(c);
    if (!p) return fail(c, { code: 'not_found' });
    const r = await analyzeGap(deps(c), me(c), p.posting.itemId);
    return r.ok ? c.json(gapDto(r.value, titleOf(p.item))) : fail(c, r.error);
  })
  .put('/career/matches/:requirementId', async (c) => {
    const b = await body(c, matchBody);
    if (!b.ok) return b.res;
    const r = await setMatch(deps(c), me(c), c.req.param('requirementId'), b.data.verdict, b.data.experienceId);
    return r.ok ? c.json({ match: matchDto(r.value) }) : fail(c, r.error);
  })

  // ---------- 추천 (LLM 0번, 이유와 함께) ----------
  .get('/career/today', async (c) => c.json({ actions: await todayActions(deps(c), me(c)) }))
  .get('/career/postings/:id/recommend', async (c) => {
    const p = await postingOf(c);
    if (!p) return fail(c, { code: 'not_found' });
    const r = await recommendForPosting(deps(c), me(c), p.posting.itemId);
    if (!r) return fail(c, { code: 'not_found' });
    // 휴지통에 있는 공고는 추천하지 않는다
    const alive = await liveItems(deps(c), me(c), r.similar.map((x) => x.postingId));
    return c.json({ ...r, similar: r.similar.filter((x) => alive.has(x.postingId)) });
  })

  // ---------- 대화형 면접 연습: 꼬리질문 훈련, 20분 모의 대화 (LLM 0번, 기록은 저장하지 않음) ----------
  .post('/career/drill', async (c) => {
    const b = await body(c, drillBody);
    if (!b.ok) return b.res;
    const r = await drillTurn(deps(c), me(c), b.data);
    return r.ok ? c.json(r.value) : fail(c, r.error);
  })
  .get('/career/practice', async (c) => {
    const q = c.req.query('posting');
    const st = c.req.query('style');
    const style = PRACTICE_STYLES.find((x) => x === st) ?? 'standard';
    const r = await practiceFor(deps(c), me(c), q ? asItemId(q.slice(0, 200)) : undefined, style);
    return r.ok ? c.json({ segments: r.value }) : fail(c, r.error);
  })
  // 연습하다 떠오른 생각 메모 (연습 기록과 달리 남는다)
  .get('/career/practice/notes', async (c) => c.json({ notes: await listPracticeNotes(deps(c), me(c)) }))
  .post('/career/practice/notes', async (c) => {
    const b = await body(c, practiceNoteBody);
    if (!b.ok) return b.res;
    const r = await addPracticeNote(deps(c), me(c), b.data);
    return r.ok ? c.json(r.value, 201) : fail(c, r.error);
  })
  .delete('/career/practice/notes/:id', async (c) => {
    const r = await deletePracticeNote(deps(c), me(c), c.req.param('id').slice(0, 100));
    return r.ok ? c.body(null, 204) : fail(c, r.error);
  })

  // ---------- 면접 준비 ----------
  .post('/career/postings/:id/interview', async (c) => {
    const p = await postingOf(c);
    if (!p) return fail(c, { code: 'not_found' });
    const r = await prepareInterview(deps(c), me(c), p.posting.itemId);
    return r.ok ? c.json({ questions: r.value.questions.sort((a, b) => a.ord - b.ord).map(qDto), refining: r.value.refining }) : fail(c, r.error);
  })
  .post('/career/postings/:id/interview/refresh', async (c) => {
    const p = await postingOf(c);
    if (!p) return fail(c, { code: 'not_found' });
    const r = await refreshInterview(deps(c), me(c), p.posting.itemId);
    return r.ok ? c.json({ questions: r.value.questions.sort((a, b) => a.ord - b.ord).map(qDto), refining: r.value.refining }) : fail(c, r.error);
  })
  .put('/career/questions/:id/answer', async (c) => {
    const b = await body(c, answerQuestionBody);
    if (!b.ok) return b.res;
    const id = c.req.param('id');
    const r = await answerQuestion(deps(c), me(c), asItemId(id.split(':q')[0] ?? ''), id, b.data.answer);
    return r.ok ? c.json({ question: qDto(r.value) }) : fail(c, r.error);
  })

  // ---------- 지원 현황 ----------
  .put('/career/applications/:postingId', async (c) => {
    const b = await body(c, applicationBody);
    if (!b.ok) return b.res;
    if (!(await postingOf(c))) return fail(c, { code: 'not_found' });
    const r = await moveApplication(deps(c), me(c), asItemId(c.req.param('postingId')), b.data.stage, b.data.memo);
    return r.ok ? c.json({ application: appDto(r.value) }) : fail(c, r.error);
  })

  // ---------- 경험 카드 ----------
  .get('/career/experiences', async (c) => {
    const d = deps(c), u = me(c);
    const xs = await d.career.listExperiences(u.id);
    const items = await liveItems(d, u, xs.map((e) => e.itemId));
    const shown = xs.filter((e) => !e.itemId || items.has(e.itemId)).sort((a, b) => b.updatedAt - a.updatedAt || a.ord - b.ord);
    return c.json({ experiences: shown.map((e) => expDto(e, items)) });
  })
  .post('/career/experiences', async (c) => {
    const b = await body(c, createExperienceBody);
    if (!b.ok) return b.res;
    const e = await createExperience(deps(c), me(c), b.data as typeof b.data & { title: string });
    return c.json({ experience: expDto(e, new Map()) }, 201);
  })
  .get('/career/experiences/:id', async (c) => {
    const d = deps(c), u = me(c);
    const e = await d.career.getExperience(u.id, c.req.param('id'));
    const items = await liveItems(d, u, [e?.itemId ?? null]);
    if (!e || (e.itemId && !items.has(e.itemId))) return fail(c, { code: 'not_found' });
    return c.json({ experience: expDto(e, items) });
  })
  .patch('/career/experiences/:id', async (c) => {
    const b = await body(c, experienceBody);
    if (!b.ok) return b.res;
    const d = deps(c), u = me(c);
    const r = await patchExperience(d, u, c.req.param('id'), b.data);
    if (!r.ok) return fail(c, r.error);
    return c.json({ experience: expDto(r.value, await liveItems(d, u, [r.value.itemId])) });
  })
  .delete('/career/experiences/:id', async (c) => {
    const d = deps(c), u = me(c);
    if (!(await d.career.getExperience(u.id, c.req.param('id')))) return fail(c, { code: 'not_found' });
    await d.career.deleteExperience(u.id, c.req.param('id'));
    return c.body(null, 204);
  })

  // ---------- 역량 사전 · 지도 · 트렌드 ----------
  .get('/career/competencies', async (c) => {
    const list = await ensureCompetencies(deps(c), me(c).id);
    return c.json({ competencies: list.map(({ userId: _u, ...x }) => x) });
  })
  .post('/career/competencies/:id/merge', async (c) => {
    const b = await body(c, mergeBody);
    if (!b.ok) return b.res;
    const r = await mergeCompetencies(deps(c), me(c), c.req.param('id'), b.data.into);
    return r.ok ? c.json({ competencies: r.value.map(({ userId: _u, ...x }) => x) }) : fail(c, r.error);
  })

  // ---------- 자소서 도우미 (글은 내가 쓴다: 카드 추천과 점검만) ----------
  .post('/career/essay', async (c) => {
    const b = await body(c, essayBody);
    if (!b.ok) return b.res;
    const r = await suggestForEssay(deps(c), me(c), { ...b.data, postingId: b.data.postingId ? asItemId(b.data.postingId) : undefined });
    return c.json(r);
  })
  // GitHub 포트폴리오: 공개 저장소 목록과 한 저장소 점검 (서버가 api.github.com만 부른다)
  .get('/career/github/users/:login', async (c) => {
    const r = await githubRepos(deps(c), c.req.param('login'));
    return r.ok ? c.json({ repos: r.value }) : fail(c, r.error);
  })
  .get('/career/github/repos/:owner/:name', async (c) => {
    const posting = c.req.query('posting');
    const r = await githubRepoReport(deps(c), me(c), c.req.param('owner'), c.req.param('name'), posting ? asItemId(posting) : undefined);
    return r.ok ? c.json(r.value) : fail(c, r.error);
  })
  // 공공기관 실제 공고 (공공데이터포털 공식 API, 서버가 apis.data.go.kr만 부른다)
  .get('/career/public-jobs', async (c) => {
    const r = await publicJobs(deps(c), me(c), { q: (c.req.query('q') ?? '').slice(0, 60), itOnly: c.req.query('it') === '1', newcomer: c.req.query('newcomer') === '1', forMe: c.req.query('me') === '1' });
    return r.ok ? c.json(r.value) : fail(c, r.error);
  })
  .get('/career/map', async (c) => {
    const q = c.req.query('posting');
    const nodes = await careerMap(deps(c), me(c), q ? asItemId(q) : undefined);
    return c.json({ nodes: nodes.map((n) => ({ ...n, competency: (({ userId: _u, ...x }) => x)(n.competency) })) });
  })
  .get('/career/trends', async (c) => c.json({ trends: await roleTrends(deps(c), me(c), c.req.query('role')?.slice(0, 80)) }));
