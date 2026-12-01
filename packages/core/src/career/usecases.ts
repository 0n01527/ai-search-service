/**
 * 취업 준비 유스케이스 (설계서 6·7장). 규칙으로 바로 결과를 만들고(빠르고 비용 0), Claude가 켜져 있으면 작업을 걸어 다듬는다.
 * 사람이 고친 것(경험 카드 칸, 판정)은 AI가 덮지 않는다.
 */
import { liveExperiences } from './live';
import type { ChunkId, ItemId, Job, JobId, Locale, User, UserId } from '../domain/types';
import { asJobId } from '../domain/types';
import { cosine, utcDay } from '../domain/util';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import type { Clock, IdGenerator } from '../ports/system';
import type { Embedder } from '../ports/ai';
import type { ChunkRepository, ItemRepository, JobQueue, SettingsStore, UsageLedger } from '../ports/storage';
import { getAiMode } from '../usecases/classify';
import { ALL_SEEDS, JOB_SEEDS, competencyGroup, tagCompetencies } from './competencies';
import { experienceText, extractExperienceRules } from './experience';
import { competencyOfText, enforceEvidence, gapFingerprint, judgeRules, nextStepsRules, pickCandidates, readiness } from './gap';
import type { Readiness } from './gap';
import { csQuestionsRules, interviewQuestionsRules, reviewAnswerRules, reviewEssayRules } from './interview';
import { csTopic, reviewCsAnswer } from './cs';
import { analyzeRepo, repoToExperience, repoVsPosting } from './github';
import type { RepoAnalysis } from './github';
import { GithubError } from '../ports/io';
import type { GithubReader, GithubRepoDetail, GithubRepoInfo } from '../ports/io';
import { dDay, moveStage } from './board';
import { PUBLIC_JOBS_SOURCE, PublicJobsError, filterPublicJobs, matchPublicJob } from './publicJobs';
import type { MyProfile, PublicJob, PublicJobFilter, PublicJobMatch, PublicJobsReader } from './publicJobs';
import { guessPurpose, parsePostingRules } from './posting';
import { buildExperiencePrompt, buildGapPrompt, buildInterviewPrompt, buildPostingPrompt, labels, parseExperienceOutput, parseGapOutput, parseInterviewOutput, parsePostingOutput } from './prompts';
import type { CareerRepository } from './ports';
import type { Application, CareerDoc, Competency, DecidedBy, Experience, InterviewQuestion, Match, Posting, Purpose, Requirement, Stage, StarStory, Verdict } from './types';

export interface CareerDeps {
  career: CareerRepository;
  items: ItemRepository;
  chunks: ChunkRepository;
  jobs: JobQueue;
  embedder: Embedder;
  clock: Clock;
  ids: IdGenerator;
  settings: SettingsStore;
  usage: UsageLedger;
  /** GitHub 공개 저장소 읽기 (없으면 포트폴리오 분석을 끈다) */
  github?: GithubReader;
  /** 공공기관 실제 공고 (공공데이터포털 인증키가 있을 때만) */
  publicJobs?: PublicJobsReader;
}

const today = (d: Pick<CareerDeps, 'clock'>) => utcDay(d.clock.now());
const claudeOn = async (d: CareerDeps, u: UserId) => (await getAiMode(d, u)) === 'auto';

async function enqueue(d: CareerDeps, a: { id: string; userId: UserId; itemId: ItemId | null; kind: Job['kind']; payload?: Record<string, unknown> }) {
  if (await d.jobs.get(asJobId(a.id))) return;
  const now = d.clock.now();
  await d.jobs.enqueue({ id: asJobId(a.id), userId: a.userId, itemId: a.itemId, kind: a.kind, status: 'queued', attempts: 0, runAfter: now, leaseUntil: null, leasedBy: null, payload: a.payload ?? {}, error: null, version: 0, createdAt: now });
}

// ---------- 역량 사전 ----------
export async function ensureCompetencies(d: Pick<CareerDeps, 'career'>, u: UserId): Promise<Competency[]> {
  const have = await d.career.listCompetencies(u);
  const ids = new Set(have.map((c) => c.id));
  const add = ALL_SEEDS.filter((s) => !ids.has(s.key)).map((s): Competency => ({ id: s.key, userId: u, name: s.name, nameEn: s.nameEn, kind: s.kind, aliases: s.aliases }));
  for (const c of add) await d.career.upsertCompetency(c);
  return add.length ? d.career.listCompetencies(u) : have;
}

const normName = (s: string) => s.toLowerCase().replace(/[\s·.\-_/]+/gu, '');
/** 이름(또는 사전 키) → 역량 id. 사전에 없는 기술이면 사용자 사전에 새로 더한다 */
async function competencyId(d: Pick<CareerDeps, 'career' | 'ids'>, u: UserId, list: Competency[], name: string): Promise<string | null> {
  const n = normName(name);
  if (!n) return null;
  const hit = list.find((c) => c.id === name || normName(c.name) === n || normName(c.nameEn ?? '') === n || c.aliases.some((a) => normName(a) === n));
  if (hit) return hit.id;
  const tagged = tagCompetencies(name);
  if (tagged.length) return tagged[0]!;
  if (n.length < 2 || name.length > 40) return null;
  const c: Competency = { id: `job_${d.ids.next()}`, userId: u, name: name.trim(), kind: 'job', aliases: [] };
  await d.career.upsertCompetency(c);
  list.push(c);
  return c.id;
}

// ---------- 자료 등록 · 해석 ----------
/** 저장 직후: 용도(공고/경험)를 정하고 해석 작업을 건다. 용도는 주지 않으면 본문으로 추정 */
export async function registerCareerDoc(d: CareerDeps, user: User, itemId: ItemId, purpose?: Purpose, firstText = ''): Promise<CareerDoc> {
  const doc: CareerDoc = { itemId, userId: user.id, purpose: purpose ?? guessPurpose(firstText), status: 'pending', by: null, updatedAt: d.clock.now() };
  await d.career.setDoc(doc);
  // 용도를 주지 않았으면 본문이 다 온 뒤(링크 받기·러너 추출 뒤) 한 번 더 추정한다
  await enqueue(d, { id: `${itemId}:career:0`, userId: user.id, itemId, kind: 'career', payload: purpose ? {} : { guess: true } });
  return doc;
}

/** 용도 바꾸기: 그 자료에서 나온 공고·카드를 지우고 다시 해석 */
export async function setPurpose(d: CareerDeps, user: User, itemId: ItemId, purpose: Purpose): Promise<Result<CareerDoc>> {
  const item = await d.items.get(user.id, itemId);
  if (!item) return err('not_found');
  await d.career.removeItem(user.id, itemId);
  const doc: CareerDoc = { itemId, userId: user.id, purpose, status: 'pending', by: null, updatedAt: d.clock.now() };
  await d.career.setDoc(doc);
  await enqueue(d, { id: `${itemId}:career:${d.clock.now()}`, userId: user.id, itemId, kind: 'career' });
  return ok(doc);
}

/** 작업 루프 몫: 규칙으로 해석해 바로 저장하고, Claude가 켜져 있으면 다듬기 작업을 건다 */
export async function runCareerJob(d: CareerDeps, job: Job): Promise<'done' | 'deferred' | 'skipped'> {
  const u = job.userId;
  const item = job.itemId ? await d.items.get(u, job.itemId) : null;
  const doc = job.itemId ? await d.career.getDoc(u, job.itemId) : null;
  if (!item || !doc || item.trashedAt) { await d.jobs.complete(job.id, job.version); return 'skipped'; }
  // 본문이 아직 다 안 왔다(러너 추출 대기 등): 조금 뒤 다시
  if (item.status === 'awaiting_extract' || item.status === 'processing' && !(await d.chunks.listByItem(u, item.id)).length) {
    await d.jobs.defer(job.id, job.version, d.clock.now() + 10_000);
    return 'deferred';
  }
  const chunks = await d.chunks.listByItem(u, item.id);
  if (job.payload.guess === true && doc.by === null) doc.purpose = guessPurpose(chunks.slice(0, 20).map((c) => c.text).join('\n'));
  if (doc.purpose === 'posting') await applyPostingRules(d, u, item.id, item.title || item.fileName, chunks);
  else if (doc.purpose === 'experience') await applyExperienceRules(d, u, item.id, (item.title || item.fileName).replace(/\.[a-z0-9]{2,5}$/iu, ''), chunks);
  await d.career.setDoc({ ...doc, status: 'done', by: 'rules', updatedAt: d.clock.now() });
  if (doc.purpose !== 'other' && await claudeOn(d, u)) await enqueue(d, { id: `${item.id}:career_ai:${doc.updatedAt}`, userId: u, itemId: item.id, kind: 'career_ai' });
  await d.jobs.complete(job.id, job.version);
  return 'done';
}

async function applyPostingRules(d: CareerDeps, u: UserId, itemId: ItemId, title: string, chunks: { id: ChunkId; text: string }[]) {
  const p = parsePostingRules(chunks, { title, today: today(d) });
  const list = await ensureCompetencies(d, u);
  const reqs: Requirement[] = [];
  for (const [i, r] of p.requirements.entries()) {
    const key = competencyOfText(r.text);
    reqs.push({ id: `${itemId}:r${i}`, userId: u, postingId: itemId, ord: i, text: r.text, kind: r.kind, competencyId: key ? await competencyId(d, u, list, key) : null, chunkId: r.chunkId, quote: r.quote });
  }
  await d.career.savePosting({ itemId, userId: u, company: p.company, role: p.role, employment: p.employment, deadline: p.deadline, stages: p.stages, duties: p.duties, updatedAt: d.clock.now() }, reqs);
  await ensureApplication(d, u, itemId);
}

async function applyExperienceRules(d: CareerDeps, u: UserId, itemId: ItemId, title: string, chunks: { id: ChunkId; text: string }[]) {
  const e = extractExperienceRules(chunks, { title });
  await ensureCompetencies(d, u);
  await replaceItemCards(d, u, itemId, [{ title: e.title, period: e.period, role: e.role, star: e.star, skills: e.skills, competencyIds: e.competencyKeys, evidence: e.evidence }]);
}

type CardDraft = Pick<Experience, 'title' | 'period' | 'role' | 'star' | 'skills' | 'competencyIds' | 'evidence'>;
/** 자료 하나에서 나온 카드 바꾸기: 내가 고친 카드는 그대로 두고, 나머지만 새것으로 */
async function replaceItemCards(d: CareerDeps, u: UserId, itemId: ItemId, drafts: CardDraft[]) {
  const all = await d.career.listExperiences(u);
  const mine = all.filter((e) => e.itemId === itemId);
  const kept = mine.filter((e) => e.edited.length);
  for (const e of mine) if (!e.edited.length) await d.career.deleteExperience(u, e.id);
  const now = d.clock.now();
  for (const [i, x] of drafts.slice(0, 5).entries()) {
    if (kept.some((k) => k.title === x.title)) continue;
    await d.career.saveExperience({ id: `${itemId}:e${d.ids.next()}`, userId: u, itemId, ord: kept.length + i, ...x, edited: [], updatedAt: now });
  }
}

async function ensureApplication(d: CareerDeps, u: UserId, postingId: ItemId) {
  const apps = await d.career.listApplications(u);
  if (!apps.some((a) => a.postingId === postingId)) await d.career.saveApplication({ postingId, userId: u, stage: 'interested', dates: { interested: today(d) }, memo: '', updatedAt: d.clock.now() });
}

// ---------- 러너(Claude) 작업 ----------
export interface CareerTask { system: string; prompt: string; tier: 'fast' | 'smart' }

/** 러너가 빌려 갈 때: 서버가 프롬프트를 만든다 (러너는 claude -p만 부른다) */
export async function buildCareerTask(d: CareerDeps, job: Job, locale: Locale): Promise<CareerTask | null> {
  const u = job.userId;
  if (job.kind === 'career_ai' && job.itemId) {
    const [item, doc] = await Promise.all([d.items.get(u, job.itemId), d.career.getDoc(u, job.itemId)]);
    if (!item || !doc) return null;
    const chunks = await d.chunks.listByItem(u, item.id);
    const text = chunks.map((c) => c.text).join('\n');
    const comps = (await ensureCompetencies(d, u)).map((c) => (locale === 'en' ? c.nameEn ?? c.name : c.name));
    const p = doc.purpose === 'posting'
      ? buildPostingPrompt({ locale, title: item.title || item.fileName, today: today(d), text, competencies: comps })
      : buildExperiencePrompt({ locale, title: item.title || item.fileName, text, competencies: comps });
    return { ...p, tier: 'fast' };
  }
  const postingId = String(job.payload.postingId ?? '') as ItemId;
  if (job.kind === 'career_gap') {
    const ctx = await gapContext(d, u, postingId);
    if (!ctx || ctx.fingerprint !== job.payload.fingerprint) return null;
    const p = buildGapPrompt({ locale, role: ctx.posting.role, cards: ctx.cardLabels.map((c) => ({ label: c.label, text: experienceText(c.x) })), reqs: ctx.reqLabels.map((r) => ({ label: r.label, text: r.x.text, kind: r.x.kind, candidates: ctx.candidates.get(r.x.id) ?? [] })) });
    return { ...p, tier: 'smart' };
  }
  if (job.kind === 'career_interview') {
    const ctx = await gapContext(d, u, postingId);
    if (!ctx) return null;
    const p = buildInterviewPrompt({ locale, company: ctx.posting.company, role: ctx.posting.role, reqs: ctx.reqLabels.map((r) => ({ label: r.label, text: r.x.text })), cards: ctx.cardLabels.map((c) => ({ label: c.label, text: experienceText(c.x) })) });
    return { ...p, tier: 'smart' };
  }
  return null;
}

/** Claude 결과를 쓰지 않은 까닭: 낡음(그사이 카드·요구가 바뀜) · 출력 형식 · 맞는 항목 없음 · 이미 답을 씀 · 대상 없음 */
export type CareerSkip = 'stale' | 'bad_output' | 'no_matches' | 'answered' | 'missing';
/** Claude 결과 반영. 검증에 실패하면 규칙 결과를 그대로 두고 까닭을 돌려준다 */
export async function completeCareerTask(d: CareerDeps, job: Job, text: string, meta: { inputTokens: number; outputTokens: number; model: string; ms: number }): Promise<true | CareerSkip> {
  const u = job.userId;
  await d.usage.record({ userId: u, provider: 'runner', model: meta.model, purpose: 'career', inputTokens: meta.inputTokens, outputTokens: meta.outputTokens, neurons: 0, ms: meta.ms, at: d.clock.now() });
  if (job.kind === 'career_ai' && job.itemId) {
    const [item, doc] = await Promise.all([d.items.get(u, job.itemId), d.career.getDoc(u, job.itemId)]);
    if (!item || !doc) return 'missing';
    const chunks = await d.chunks.listByItem(u, item.id);
    const list = await ensureCompetencies(d, u);
    if (doc.purpose === 'posting') {
      const p = parsePostingOutput(text, chunks);
      if (!p || !p.requirements.length) return 'bad_output';
      const reqs: Requirement[] = [];
      for (const [i, r] of p.requirements.entries()) reqs.push({ id: `${item.id}:r${i}`, userId: u, postingId: item.id, ord: i, text: r.text, kind: r.kind, competencyId: (await competencyId(d, u, list, r.competency)) ?? competencyOfText(r.text), chunkId: r.chunkId, quote: r.quote });
      const old = await d.career.getPosting(u, item.id);
      await d.career.savePosting({ itemId: item.id, userId: u, company: p.company || old?.company || '', role: p.role || old?.role || '', employment: p.employment || old?.employment || '', deadline: p.deadline ?? old?.deadline ?? null, stages: p.stages.length ? p.stages : old?.stages ?? [], duties: p.duties.length ? p.duties : old?.duties ?? [], updatedAt: d.clock.now() }, reqs);
    } else {
      const xs = parseExperienceOutput(text, chunks);
      if (!xs || !xs.length) return 'bad_output';
      const drafts: CardDraft[] = [];
      for (const x of xs) {
        const ids: string[] = [];
        for (const name of [...x.competencies, ...tagCompetencies(experienceText(x))]) { const id = await competencyId(d, u, list, name); if (id && !ids.includes(id)) ids.push(id); }
        drafts.push({ title: x.title, period: x.period, role: x.role, star: x.star, skills: x.skills, competencyIds: ids.slice(0, 6), evidence: x.evidence });
      }
      await replaceItemCards(d, u, item.id, drafts);
    }
    await d.career.setDoc({ ...doc, status: 'done', by: 'claude', updatedAt: d.clock.now() });
    return true;
  }
  const postingId = String(job.payload.postingId ?? '') as ItemId;
  const ctx = await gapContext(d, u, postingId);
  if (!ctx) return 'missing';
  if (job.kind === 'career_gap') {
    if (ctx.fingerprint !== job.payload.fingerprint) return 'stale';
    const g = parseGapOutput(text);
    if (!g) return 'bad_output';
    const { reqOf, expOf, labelOfExp, unlabel } = resolvers(ctx);
    const valid = new Set(ctx.exps.map((e) => e.id));
    const keepMine = new Set(ctx.matches.filter((m) => m.by === 'me').map((m) => m.requirementId));
    const ms: Match[] = [];
    for (const m of g.matches) {
      const r = reqOf(m.req);
      if (!r || keepMine.has(r.id) || ms.some((x) => x.requirementId === r.id)) continue;
      // 후보 밖 경험을 고르면 버린다 (토큰 아끼려 후보만 보여 줬다)
      const eid = m.exp ? expOf(m.exp) : null;
      const allowed = eid && (ctx.candidates.get(r.id) ?? []).includes(labelOfExp(eid) ?? '') ? eid : null;
      ms.push(enforceEvidence({ requirementId: r.id, userId: u, experienceId: allowed, verdict: m.verdict, reason: unlabel(m.reason), by: 'claude' as DecidedBy, updatedAt: d.clock.now() }, valid));
    }
    if (!ms.length) return 'no_matches';
    await d.career.saveMatches(u, ms);
    await d.career.saveGapMeta({ postingId, userId: u, nextSteps: g.nextSteps.length ? g.nextSteps.map(unlabel) : ctx.meta?.nextSteps ?? [], by: 'claude', fingerprint: ctx.fingerprint, updatedAt: d.clock.now() });
    return true;
  }
  if (job.kind === 'career_interview') {
    const qs = parseInterviewOutput(text);
    if (!qs || qs.length < 3) return 'bad_output';
    const { reqOf, expOf, unlabel } = resolvers(ctx);
    const old = await d.career.listQuestions(u, postingId);
    if (old.some((q) => q.answer.trim())) return 'answered'; // 이미 답을 쓰기 시작했으면 질문을 바꾸지 않는다
    const now = d.clock.now();
    const list = qs.map((q, i): InterviewQuestion => ({ id: `${postingId}:q${i}:${now}`, userId: u, postingId, ord: i, text: unlabel(q.text), kind: q.kind, source: { requirementId: (q.req && reqOf(q.req)?.id) || undefined, experienceId: (q.exp && expOf(q.exp)) || undefined }, answer: '', feedback: [], by: 'claude', updatedAt: now }));
    // CS 기본기 질문은 규칙 문제 은행에서 (Claude가 다듬은 뒤에도 남는다). 태도 질문 앞에 둔다
    const cs = csQuestionsRules({ reqs: ctx.reqs, exps: new Map(ctx.exps.map((e) => [e.id, e])), role: ctx.posting.role, locale: list.some((q) => /[가-힣]/u.test(q.text)) ? 'ko' : 'en' }).map((q, i): InterviewQuestion => ({ id: `${postingId}:cs${i}:${now}`, userId: u, postingId, ord: 0, ...q, answer: '', feedback: [], by: 'rules', updatedAt: now }));
    const at = list.findIndex((q) => q.kind === 'attitude');
    const merged = at < 0 ? [...list, ...cs] : [...list.slice(0, at), ...cs, ...list.slice(at)];
    await d.career.replaceQuestions(u, postingId, merged.map((q, i) => ({ ...q, ord: i })));
    return true;
  }
  return 'missing';
}

/**
 * Claude가 돌려준 요구·카드 참조를 찾는다. 이름표("R1"·"E2")가 기본이지만, 문장·제목을 그대로 쓰거나
 * 괄호·따옴표를 붙여도 맞춘다 (실제 노트북에서 이름표가 하나도 안 맞아 결과가 전부 버려졌음)
 */
function resolvers(ctx: Pick<GapCtx, 'reqLabels' | 'cardLabels'>) {
  const norm = (s: string) => s.toLowerCase().replace(/[\s"'“”‘’()[\]{}<>.,·:;!?-]/gu, '');
  const reqBy = new Map(ctx.reqLabels.map((r) => [r.label.toLowerCase(), r.x]));
  const expBy = new Map(ctx.cardLabels.map((c) => [c.label.toLowerCase(), c.x.id]));
  const label = (v: string, p: string) => v.match(new RegExp(`\\b${p}\\d+\\b`, 'iu'))?.[0]?.toLowerCase();
  const reqOf = (v: string) => {
    const l = label(v, 'R');
    if (l && reqBy.has(l)) return reqBy.get(l)!;
    const n = norm(v);
    if (n.length < 4) return undefined;
    return ctx.reqLabels.find((r) => norm(r.x.text) === n)?.x ?? ctx.reqLabels.find((r) => { const t = norm(r.x.text); return t.length >= 4 && (n.includes(t) || t.includes(n)); })?.x;
  };
  const expOf = (v: string) => {
    const l = label(v, 'E');
    if (l && expBy.has(l)) return expBy.get(l)!;
    const n = norm(v);
    if (n.length < 2) return null;
    return ctx.cardLabels.find((c) => norm(c.x.title) === n)?.x.id ?? ctx.cardLabels.find((c) => { const t = norm(c.x.title); return t.length >= 4 && (n.includes(t) || t.includes(n)); })?.x.id ?? null;
  };
  const labelOfExp = (id: string) => ctx.cardLabels.find((c) => c.x.id === id)?.label;
  // 사람이 읽는 문장 속 이름표를 이름으로: "E4에서" → "“학과 축제 주점 주문 웹앱”에서"
  const unlabel = (t: string) => t
    .replace(/\b([Ee]\d+)\b/gu, (m) => { const c = expBy.get(m.toLowerCase()); const x = c ? ctx.cardLabels.find((y) => y.x.id === c)?.x.title : undefined; return x ? `“${x}”` : m; })
    .replace(/\b([Rr]\d+)\b/gu, (m) => { const r = reqBy.get(m.toLowerCase()); return r ? `“${r.text.slice(0, 30)}”` : m; });
  return { reqOf, expOf, labelOfExp, unlabel };
}

// ---------- 갭 분석 ----------
interface GapCtx {
  posting: Posting; reqs: Requirement[]; exps: Experience[]; matches: Match[]; meta: Awaited<ReturnType<CareerRepository['getGapMeta']>>;
  fingerprint: string; reqLabels: { label: string; x: Requirement }[]; cardLabels: { label: string; x: Experience }[];
  /** 요구 항목 id → 후보 카드 이름표 */
  candidates: Map<string, string[]>;
  candidateIds: Map<string, ReturnType<typeof pickCandidates>>;
}
async function gapContext(d: CareerDeps, u: UserId, postingId: ItemId): Promise<GapCtx | null> {
  const posting = await d.career.getPosting(u, postingId);
  if (!posting) return null;
  const [reqs, exps, matches, meta] = await Promise.all([d.career.listRequirements(u, postingId), liveExperiences(d, u), d.career.listMatches(u, postingId), d.career.getGapMeta(u, postingId)]);
  const sortedReqs = [...reqs].sort((a, b) => a.ord - b.ord);
  const sortedExps = [...exps].sort((a, b) => a.id.localeCompare(b.id));
  const fingerprint = gapFingerprint(sortedReqs, sortedExps);
  const reqLabels = labels(sortedReqs, 'R');
  const cardLabels = labels(sortedExps, 'E');
  // 임베딩: 요구 항목과 카드 요약 (컨테이너 안 e5, 비용 0)
  const texts = [...sortedReqs.map((r) => r.text), ...sortedExps.map((e) => experienceText(e))];
  const vecs = texts.length ? (await d.embedder.embed(texts, 'document')).vectors : [];
  const expVecs = new Map(sortedExps.map((e, i) => [e.id, vecs[sortedReqs.length + i]!]));
  const labelOf = new Map(cardLabels.map((c) => [c.x.id, c.label]));
  const candidates = new Map<string, string[]>();
  const candidateIds = new Map<string, ReturnType<typeof pickCandidates>>();
  sortedReqs.forEach((r, i) => {
    const cs = pickCandidates(r, vecs[i] ?? null, sortedExps, expVecs);
    candidateIds.set(r.id, cs);
    candidates.set(r.id, cs.map((c) => labelOf.get(c.experienceId)!).filter(Boolean));
  });
  return { posting, reqs: sortedReqs, exps: sortedExps, matches, meta, fingerprint, reqLabels, cardLabels, candidates, candidateIds };
}

export interface GapRow { requirement: Requirement; match: Match | null; experience: Pick<Experience, 'id' | 'title'> | null }
export interface GapView { posting: Posting; rows: GapRow[]; readiness: Readiness; nextSteps: string[]; by: DecidedBy; refining: boolean; dDay: number | null }

/** 갭 분석 보기: 바뀐 게 있으면 규칙으로 바로 다시 계산(내 판정은 유지)하고, Claude가 켜져 있으면 다듬기를 건다 */
export async function analyzeGap(d: CareerDeps, user: User, postingId: ItemId): Promise<Result<GapView>> {
  const ctx = await gapContext(d, user.id, postingId);
  if (!ctx) return err('not_found');
  const comps = new Map((await ensureCompetencies(d, user.id)).map((c) => [c.id, c]));
  let { matches, meta } = ctx;
  if (!meta || meta.fingerprint !== ctx.fingerprint) {
    const expMap = new Map(ctx.exps.map((e) => [e.id, e]));
    // 내가 정한 판정도, 근거 카드가 휴지통에 들어갔으면 다시 판정한다
    const mine = new Map(matches.filter((m) => m.by === 'me' && ctx.reqs.some((r) => r.id === m.requirementId) && (!m.experienceId || expMap.has(m.experienceId))).map((m) => [m.requirementId, m]));
    const now = d.clock.now();
    const name = (id: string) => (user.locale === 'en' ? comps.get(id)?.nameEn : undefined) ?? comps.get(id)?.name ?? id;
    const fresh = ctx.reqs.map((r): Match => mine.get(r.id) ?? { ...judgeRules(r, ctx.candidateIds.get(r.id) ?? [], expMap, name, user.locale), userId: user.id, updatedAt: now });
    await d.career.saveMatches(user.id, fresh);
    const verdicts = new Map(fresh.map((m) => [m.requirementId, m.verdict]));
    const kindOf = (cid: string | null) => {
      const c = cid ? comps.get(cid) : undefined;
      if (cid === 'english') return 'english' as const;
      if (cid === 'certificate_it') return 'cert' as const;
      return c?.kind === 'common' ? 'common' as const : 'job' as const;
    };
    meta = { postingId, userId: user.id, nextSteps: nextStepsRules(ctx.reqs, verdicts, kindOf, user.locale), by: 'rules', fingerprint: ctx.fingerprint, updatedAt: now };
    await d.career.saveGapMeta(meta);
    matches = fresh;
    if (ctx.reqs.length && ctx.exps.length && await claudeOn(d, user.id)) await enqueue(d, { id: `${postingId}:career_gap:${ctx.fingerprint}`, userId: user.id, itemId: postingId, kind: 'career_gap', payload: { postingId, fingerprint: ctx.fingerprint } });
  }
  const pending = (await d.jobs.get(asJobId(`${postingId}:career_gap:${ctx.fingerprint}`)));
  const byReq = new Map(matches.map((m) => [m.requirementId, m]));
  const expBy = new Map(ctx.exps.map((e) => [e.id, e]));
  const rows = ctx.reqs.map((r): GapRow => {
    const m = byReq.get(r.id) ?? null;
    const e = m?.experienceId ? expBy.get(m.experienceId) : undefined;
    return { requirement: r, match: m, experience: e ? { id: e.id, title: e.title } : null };
  });
  return ok({ posting: ctx.posting, rows, readiness: readiness(ctx.reqs, matches), nextSteps: meta.nextSteps, by: meta.by, refining: !!pending && (pending.status === 'queued' || pending.status === 'leased'), dDay: dDay(ctx.posting.deadline, today(d)) });
}

/** 내 판정: AI가 다시 덮지 않는다 (by: me). 경험 없이 "충족"은 받지 않는다 */
export async function setMatch(d: CareerDeps, user: User, requirementId: string, verdict: Verdict, experienceId: string | null): Promise<Result<Match>> {
  const exps = await liveExperiences(d, user.id);
  if (experienceId && !exps.some((e) => e.id === experienceId)) return err('not_found');
  if (verdict === 'met' && !experienceId) return err('VALIDATION', { field: 'experienceId' });
  const postingId = requirementId.split(':r')[0] as ItemId;
  const reqs = await d.career.listRequirements(user.id, postingId);
  if (!reqs.some((r) => r.id === requirementId)) return err('not_found');
  const m: Match = { requirementId, userId: user.id, experienceId, verdict, reason: '', by: 'me', updatedAt: d.clock.now() };
  await d.career.saveMatches(user.id, [m]);
  return ok(m);
}

// ---------- 면접 ----------
/** 이 공고의 면접 질문 다듬기 작업 중 가장 최근 것 (처음 만들 때 :0, 다시 만들 때마다 :시각) */
async function latestInterviewJob(d: CareerDeps, u: UserId, postingId: ItemId) {
  const first = await d.jobs.get(asJobId(`${postingId}:career_interview:0`));
  const recent = (await d.jobs.list(u, 100)).filter((j) => j.kind === 'career_interview' && j.itemId === postingId);
  return [first, ...recent].filter((j): j is Job => !!j).sort((x, y) => y.createdAt - x.createdAt)[0] ?? null;
}
const busy = (j: Job | null) => !!j && (j.status === 'queued' || j.status === 'leased');

/** 규칙으로 질문을 만든다 (공고 요구·갭 판정·경험 카드에서) */
async function ruleQuestions(d: CareerDeps, user: User, postingId: ItemId): Promise<Result<Omit<InterviewQuestion, 'id' | 'ord'>[]>> {
  const gap = await analyzeGap(d, user, postingId);
  if (!gap.ok) return gap;
  const exps = new Map((await liveExperiences(d, user.id)).map((e) => [e.id, e]));
  const verdicts = new Map(gap.value.rows.map((r) => [r.requirement.id, { verdict: r.match?.verdict ?? 'missing' as Verdict, experienceId: r.match?.experienceId ?? null }]));
  const now = d.clock.now();
  return ok(interviewQuestionsRules({ reqs: gap.value.rows.map((r) => r.requirement), verdicts, exps, company: gap.value.posting.company, role: gap.value.posting.role, locale: user.locale })
    .map((q) => ({ userId: user.id, postingId, ...q, answer: '', feedback: [], by: 'rules' as DecidedBy, updatedAt: now })));
}

export async function prepareInterview(d: CareerDeps, user: User, postingId: ItemId): Promise<Result<{ questions: InterviewQuestion[]; refining: boolean }>> {
  const have = await d.career.listQuestions(user.id, postingId);
  if (have.length) return ok({ questions: have, refining: busy(await latestInterviewJob(d, user.id, postingId)) });
  const rules = await ruleQuestions(d, user, postingId);
  if (!rules.ok) return rules;
  const now = d.clock.now();
  const qs = rules.value.map((q, i): InterviewQuestion => ({ ...q, id: `${postingId}:q${i}:${now}`, ord: i }));
  await d.career.replaceQuestions(user.id, postingId, qs);
  let refining = false;
  if (await claudeOn(d, user.id)) { await enqueue(d, { id: `${postingId}:career_interview:0`, userId: user.id, itemId: postingId, kind: 'career_interview', payload: { postingId } }); refining = true; }
  return ok({ questions: qs, refining });
}

/**
 * 질문 다시 만들기: 공고·경험 카드가 바뀌었거나 예전 판 질문일 때. 이미 답을 쓴 질문은 답과 함께 그대로 두고 맨 앞에 남긴다.
 * 답을 쓴 질문이 하나도 없으면 Claude에게 다시 다듬게 한다 (답이 있으면 Claude 결과는 어차피 쓰지 않는다).
 */
export async function refreshInterview(d: CareerDeps, user: User, postingId: ItemId): Promise<Result<{ questions: InterviewQuestion[]; refining: boolean }>> {
  const old = await d.career.listQuestions(user.id, postingId);
  const kept = old.filter((q) => q.answer.trim()).sort((x, y) => x.ord - y.ord);
  const rules = await ruleQuestions(d, user, postingId);
  if (!rules.ok) return rules;
  const now = d.clock.now();
  // 같은 질문 = 글이 같거나, 같은 종류로 같은 요구 항목·경험 카드를 묻는 것. 답은 그대로 두고 글만 새 판으로 바꾼다 (예전 조사 오류 등)
  const same = (k: InterviewQuestion, q: Omit<InterviewQuestion, 'id' | 'ord'>) =>
    k.text === q.text || (k.kind === 'cs' && q.kind === 'cs' && !!k.source.csTopic && k.source.csTopic === q.source.csTopic) || (k.kind === q.kind && !!k.source.requirementId && k.source.requirementId === q.source.requirementId && k.source.experienceId === q.source.experienceId);
  const fresh = rules.value.filter((q) => !kept.some((k) => same(k, q)));
  const qs: InterviewQuestion[] = [
    ...kept.map((k, i) => ({ ...k, text: (k.by === 'rules' && rules.value.find((q) => same(k, q))?.text) || k.text, ord: i })),
    // 답을 남긴 질문과 같은 시각이어도 id가 겹치지 않게 새 id를 붙인다 (':q' 앞이 공고 id라는 형식은 지킨다)
    ...fresh.map((q, i): InterviewQuestion => ({ ...q, id: `${postingId}:q${kept.length + i}:${d.ids.next()}`, ord: kept.length + i })),
  ];
  await d.career.replaceQuestions(user.id, postingId, qs);
  let refining = false;
  if (!kept.length && !busy(await latestInterviewJob(d, user.id, postingId)) && (await claudeOn(d, user.id))) {
    await enqueue(d, { id: `${postingId}:career_interview:${now}`, userId: user.id, itemId: postingId, kind: 'career_interview', payload: { postingId } });
    refining = true;
  }
  return ok({ questions: qs, refining });
}

export async function answerQuestion(d: CareerDeps, user: User, postingId: ItemId, questionId: string, answer: string): Promise<Result<InterviewQuestion>> {
  const qs = await d.career.listQuestions(user.id, postingId);
  const q = qs.find((x) => x.id === questionId);
  if (!q) return err('not_found');
  const req = q.source.requirementId ? (await d.career.listRequirements(user.id, postingId)).find((r) => r.id === q.source.requirementId) : undefined;
  const topic = q.kind === 'cs' ? csTopic(q.source.csTopic) : undefined;
  const feedback = !answer.trim() ? [] : topic ? reviewCsAnswer(answer, topic, user.locale) : reviewAnswerRules(answer, { locale: user.locale, requirement: req?.text });
  const next: InterviewQuestion = { ...q, answer: answer.slice(0, 3000), feedback, updatedAt: d.clock.now() };
  await d.career.saveQuestion(next);
  return ok(next);
}

// ---------- 보드 · 목록 ----------
export interface PostingCard { posting: Posting; application: Application; readiness: Readiness; dDay: number | null; requirementCount: number }
export async function listPostingCards(d: CareerDeps, user: User): Promise<PostingCard[]> {
  const [postings, apps] = await Promise.all([d.career.listPostings(user.id), d.career.listApplications(user.id)]);
  const appBy = new Map(apps.map((a) => [a.postingId, a]));
  const t = today(d);
  const out: PostingCard[] = [];
  for (const p of postings) {
    // 휴지통에 있는 자료에서 나온 공고는 어디에도 보이지 않는다 (오늘 할 일·추천·지도 포함)
    const item = await d.items.get(user.id, p.itemId);
    if (!item || item.trashedAt !== null) continue;
    const [reqs, ms] = await Promise.all([d.career.listRequirements(user.id, p.itemId), d.career.listMatches(user.id, p.itemId)]);
    out.push({ posting: p, application: appBy.get(p.itemId) ?? { postingId: p.itemId, userId: user.id, stage: 'interested', dates: {}, memo: '', updatedAt: 0 }, readiness: readiness(reqs, ms), dDay: dDay(p.deadline, t), requirementCount: reqs.length });
  }
  // 마감이 가까운 순 (지난 것·없는 것은 뒤로)
  return out.sort((a, b) => (a.dDay === null || a.dDay < 0 ? 1e9 : a.dDay) - (b.dDay === null || b.dDay < 0 ? 1e9 : b.dDay));
}

export async function moveApplication(d: CareerDeps, user: User, postingId: ItemId, stage: Stage, memo?: string): Promise<Result<Application>> {
  if (!(await d.career.getPosting(user.id, postingId))) return err('not_found');
  const cur = (await d.career.listApplications(user.id)).find((a) => a.postingId === postingId) ?? { postingId, userId: user.id, stage: 'interested' as Stage, dates: {}, memo: '', updatedAt: 0 };
  const moved = moveStage(cur, stage, today(d));
  const next: Application = { ...cur, ...moved, memo: memo === undefined ? cur.memo : memo.slice(0, 1000), updatedAt: d.clock.now() };
  await d.career.saveApplication(next);
  return ok(next);
}

// ---------- 경험 카드 편집 ----------
const EDITABLE = ['title', 'period', 'role', 's', 't', 'a', 'r', 'skills', 'competencyIds'] as const;
export type ExperiencePatch = Partial<{ title: string; period: string; role: string; s: string; t: string; a: string; r: string; skills: string[]; competencyIds: string[] }>;
export async function patchExperience(d: CareerDeps, user: User, id: string, patch: ExperiencePatch): Promise<Result<Experience>> {
  const e = await d.career.getExperience(user.id, id);
  if (!e) return err('not_found');
  const star: StarStory = { s: patch.s ?? e.star.s, t: patch.t ?? e.star.t, a: patch.a ?? e.star.a, r: patch.r ?? e.star.r };
  const changed = EDITABLE.filter((k) => patch[k] !== undefined);
  const next: Experience = { ...e, title: patch.title ?? e.title, period: patch.period ?? e.period, role: patch.role ?? e.role, star, skills: patch.skills ?? e.skills, competencyIds: patch.competencyIds ?? e.competencyIds, edited: [...new Set([...e.edited, ...changed])], updatedAt: d.clock.now() };
  await d.career.saveExperience(next);
  return ok(next);
}
/** 직접 쓰는 경험 카드 (자료가 없는 경험) */
export async function createExperience(d: CareerDeps, user: User, patch: ExperiencePatch & { title: string }): Promise<Experience> {
  const now = d.clock.now();
  const star: StarStory = { s: patch.s ?? '', t: patch.t ?? '', a: patch.a ?? '', r: patch.r ?? '' };
  const text = experienceText({ title: patch.title, role: patch.role ?? '', star, skills: patch.skills ?? [] });
  await ensureCompetencies(d, user.id);
  const e: Experience = { id: `manual:${d.ids.next()}`, userId: user.id, itemId: null, ord: 0, title: patch.title.slice(0, 80), period: patch.period ?? '', role: patch.role ?? '', star, skills: patch.skills ?? [], competencyIds: patch.competencyIds ?? tagCompetencies(text), evidence: [], edited: [...EDITABLE], updatedAt: now };
  await d.career.saveExperience(e);
  return e;
}

// ---------- 역량 지도 · 직무 트렌드 ----------
export interface MapNode { competency: Competency; experiences: Pick<Experience, 'id' | 'title'>[]; required: 'must' | 'pref' | null; demand: number }
/** 역량 지도: 역량마다 내 경험(행성)과, 고른 공고가 요구하는지(밝기), 모든 공고에서 몇 번 나왔는지 */
export async function careerMap(d: CareerDeps, user: User, postingId?: ItemId): Promise<MapNode[]> {
  const [comps, exps, all] = await Promise.all([ensureCompetencies(d, user.id), liveExperiences(d, user.id), d.career.allRequirements(user.id)]);
  const req = postingId ? all.filter((r) => r.postingId === postingId) : [];
  return comps.map((c) => {
    const mine = req.filter((r) => r.competencyId === c.id);
    return {
      competency: c,
      experiences: exps.filter((e) => e.competencyIds.includes(c.id)).map((e) => ({ id: e.id, title: e.title })),
      required: (mine.some((r) => r.kind === 'must') ? 'must' : mine.length ? 'pref' : null) as MapNode['required'],
      demand: all.filter((r) => r.competencyId === c.id).length,
    };
  }).filter((n) => n.experiences.length || n.required || n.demand || n.competency.kind === 'common');
}

/** 직무 트렌드 (JR-10): 같은 직무 공고들에서 자주 나오는 역량 (LLM 0번) */
export async function roleTrends(d: CareerDeps, user: User, role?: string): Promise<{ competencyId: string; name: string; count: number; postings: number }[]> {
  const [postings, reqs, comps] = await Promise.all([d.career.listPostings(user.id), d.career.allRequirements(user.id), ensureCompetencies(d, user.id)]);
  const r = (role ?? '').trim().toLowerCase();
  const ids = new Set(postings.filter((p) => !r || p.role.toLowerCase().includes(r)).map((p) => p.itemId));
  const name = new Map(comps.map((c) => [c.id, user.locale === 'en' ? c.nameEn ?? c.name : c.name]));
  const count = new Map<string, Set<string>>();
  for (const q of reqs) if (q.competencyId && ids.has(q.postingId)) (count.get(q.competencyId) ?? count.set(q.competencyId, new Set()).get(q.competencyId)!).add(q.postingId);
  return [...count].map(([competencyId, ps]) => ({ competencyId, name: name.get(competencyId) ?? competencyId, count: ps.size, postings: ids.size })).sort((a, b) => b.count - a.count);
}

// ---------- 역량 사전 관리 (JR-11) ----------
/** 같은 역량이 두 이름으로 생겼을 때 합치기: 요구 항목·경험 카드가 into를 가리키게 된다. 기본 사전(직업기초능력)은 지우지 않는다 */
export async function mergeCompetencies(d: CareerDeps, user: User, from: string, into: string): Promise<Result<Competency[]>> {
  if (from === into) return err('VALIDATION', { field: 'into' });
  const list = await ensureCompetencies(d, user.id);
  const a = list.find((c) => c.id === from), b = list.find((c) => c.id === into);
  if (!a || !b) return err('not_found');
  if (a.kind === 'common') return err('VALIDATION', { field: 'from' });
  await d.career.mergeCompetency(user.id, from, into);
  if (!b.aliases.includes(a.name)) await d.career.upsertCompetency({ ...b, aliases: [...b.aliases, a.name].slice(0, 20) });
  return ok(await d.career.listCompetencies(user.id));
}

// ---------- 자소서 도우미 (JR-09) ----------
export interface EssaySuggestion { experience: Pick<Experience, 'id' | 'title' | 'star'>; score: number; competencyIds: string[]; forPosting: boolean }
/**
 * 문항에 어울리는 내 경험 카드 3장: 의미(임베딩) + 문항 속 역량 단어 + (공고를 고르면) 그 공고의 필수 역량.
 * 글은 내가 쓴다. 여기서는 고를 카드와 점검만 준다 (LLM 0번).
 */
export async function suggestForEssay(d: CareerDeps, user: User, a: { question: string; postingId?: ItemId; limit?: number; draft?: string }): Promise<{ suggestions: EssaySuggestion[]; feedback: string[] }> {
  const exps = await liveExperiences(d, user.id);
  const q = a.question.trim().slice(0, 1000);
  const want = new Set(tagCompetencies(q));
  const must = new Set<string>();
  if (a.postingId) for (const r of await d.career.listRequirements(user.id, a.postingId)) if (r.kind === 'must' && r.competencyId) must.add(r.competencyId);
  let sims: number[] = exps.map(() => 0);
  if (q && exps.length) {
    const [qv] = (await d.embedder.embed([q], 'query')).vectors;
    const ev = (await d.embedder.embed(exps.map((e) => experienceText(e)), 'document')).vectors;
    sims = ev.map((v) => (qv ? cosine(qv, v) : 0));
  }
  const scored = exps.map((e, i) => {
    const hit = e.competencyIds.filter((c) => want.has(c));
    const forPosting = e.competencyIds.some((c) => must.has(c));
    return { experience: { id: e.id, title: e.title, star: e.star }, score: sims[i]! + 0.15 * hit.length + (forPosting ? 0.1 : 0), competencyIds: [...new Set([...hit, ...e.competencyIds.filter((c) => must.has(c))])], forPosting };
  }).sort((x, y) => y.score - x.score).slice(0, 3);
  const feedback = a.draft?.trim() ? reviewEssayRules(a.draft, { locale: user.locale, limit: a.limit ?? 700, question: q }) : [];
  return { suggestions: scored, feedback };
}

export { JOB_SEEDS };
export type { JobId };

// ---------- GitHub 포트폴리오 ----------
const GH_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98})$/u;
async function gh<T>(d: CareerDeps, f: (g: GithubReader) => Promise<T>): Promise<Result<T>> {
  if (!d.github) return err('github_off');
  try { return ok(await f(d.github)); } catch (e) { return err(e instanceof GithubError ? e.code : 'github_failed'); }
}
export async function githubRepos(d: CareerDeps, login: string): Promise<Result<GithubRepoInfo[]>> {
  if (!GH_NAME.test(login)) return err('VALIDATION', { field: 'login' });
  const r = await gh(d, (g) => g.repos(login));
  return r.ok ? ok([...r.value].sort((a, b) => Number(a.fork) - Number(b.fork) || Date.parse(b.pushedAt) - Date.parse(a.pushedAt))) : r;
}
export interface RepoReport { repo: Omit<GithubRepoDetail, 'readme' | 'commits' | 'files'> & { readmeLength: number; commitCount: number }; analysis: RepoAnalysis; posting: { id: string; title: string; shown: string[]; hidden: string[] } | null; draft: ReturnType<typeof repoToExperience> }
export async function githubRepoReport(d: CareerDeps, user: User, owner: string, name: string, postingId?: ItemId): Promise<Result<RepoReport>> {
  if (!GH_NAME.test(owner) || !GH_NAME.test(name)) return err('VALIDATION', { field: 'repo' });
  const r = await gh(d, (g) => g.repo(owner, name));
  if (!r.ok) return r;
  const detail = r.value;
  const analysis = analyzeRepo(detail, d.clock.now());
  let posting: RepoReport['posting'] = null;
  if (postingId) {
    const p = await d.career.getPosting(user.id, postingId);
    if (p) {
      const cmp = repoVsPosting(analysis, await d.career.listRequirements(user.id, postingId));
      posting = { id: postingId, title: [p.company, p.role].filter(Boolean).join(' · '), shown: cmp.shown.map((x) => x.text), hidden: cmp.hidden.map((x) => x.text) };
    }
  }
  const { readme, commits, files, ...rest } = detail;
  void files;
  return ok({ repo: { ...rest, readmeLength: readme.length, commitCount: commits.length }, analysis, posting, draft: repoToExperience(detail, analysis, user.locale) });
}

/** 공공기관 실제 공고: 접수 중인 것을 최대 200건 받아 거른다 (개발계정 하루 1,000회라 2번만 부른다) */
export interface PublicJobsResult {
  jobs: (PublicJob & { match?: PublicJobMatch })[];
  total: number;
  fetched: number;
  source: typeof PUBLIC_JOBS_SOURCE;
  /** 내 경험과 맞는 순으로 정렬했는지, 근거가 된 경험 카드 수 */
  forMe: boolean;
  experiences: number;
}
const IT_GROUPS = new Set(['dev', 'data', 'cs', 'infra']);
async function myProfile(d: CareerDeps, user: User): Promise<{ me: MyProfile; experiences: number }> {
  const [exps, list] = await Promise.all([liveExperiences(d, user.id), ensureCompetencies(d, user.id)]);
  const byId = new Map(list.map((c) => [c.id, c]));
  const have = new Map<string, string>();
  for (const e of exps) for (const id of e.competencyIds) { const c = byId.get(id); if (c) have.set(id, c.name); }
  const it = [...have.keys()].some((id) => IT_GROUPS.has(competencyGroup(id, byId.get(id)!.kind)));
  return { me: { have, it, seeds: list.map((c) => ({ key: c.id, name: c.name, aliases: c.aliases })) }, experiences: exps.length };
}
export async function publicJobs(d: CareerDeps, user: User, f: PublicJobFilter): Promise<Result<PublicJobsResult>> {
  if (!d.publicJobs) return err('public_jobs_off');
  try {
    const first = await d.publicJobs.list(1, 100);
    const all = [...first.jobs];
    if (first.total > 100) all.push(...(await d.publicJobs.list(2, 100)).jobs);
    // 공고 마감일은 한국 날짜 기준
    const today = utcDay(d.clock.now() + 9 * 3_600_000);
    const seen = new Set<string>();
    const unique = all.filter((j) => !seen.has(j.id) && seen.add(j.id));
    let jobs: PublicJobsResult['jobs'] = filterPublicJobs(unique, f, today);
    let experiences = 0;
    if (f.forMe) {
      const p = await myProfile(d, user);
      experiences = p.experiences;
      if (experiences) {
        // 석·박사 요구 공고는 점수와 상관없이 맨 뒤로 (학부생·신입이 지원하기 어렵다).
        // 점수가 같으면 filterPublicJobs의 마감 순을 그대로 둔다 (sort는 안정 정렬)
        jobs = jobs.map((j) => ({ ...j, match: matchPublicJob(j, p.me) })).sort((a, b) => Number(a.match!.degree) - Number(b.match!.degree) || b.match!.score - a.match!.score);
      }
    }
    return ok({ jobs: jobs.slice(0, 60), total: first.total, fetched: unique.length, source: PUBLIC_JOBS_SOURCE, forMe: !!f.forMe && experiences > 0, experiences });
  } catch (e) {
    return err(e instanceof PublicJobsError ? e.code : 'public_jobs_failed');
  }
}
