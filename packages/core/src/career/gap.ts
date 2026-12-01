/**
 * 갭 분석 (설계서 6장): ① 요구 항목마다 후보 경험 3개를 임베딩·역량으로 고르고 ② 판정(규칙 또는 Claude 한 번) ③ 준비도 계산.
 * 준비도는 예측이 아니라 "채운 비율"이다. 모든 판정에는 근거 경험이 있거나 "근거 없음"이다.
 */
import type { Locale } from '../domain/types';
import { cosine, fillKo } from '../domain/util';
import { tagCompetencies } from './competencies';
import type { Experience, Match, Requirement, Verdict } from './types';

export interface Candidate { experienceId: string; score: number; sameCompetency: boolean }

/** 후보 고르기: 같은 역량이면 +0.5, 나머지는 의미 유사도. 0.2 미만은 버린다 */
export function pickCandidates(req: Pick<Requirement, 'competencyId'>, reqVec: Float32Array | null, exps: Pick<Experience, 'id' | 'competencyIds'>[], expVecs: Map<string, Float32Array>, k = 3): Candidate[] {
  return exps.map((e) => {
    const same = !!req.competencyId && e.competencyIds.includes(req.competencyId);
    const v = expVecs.get(e.id);
    const sim = reqVec && v ? Math.max(0, cosine(reqVec, v)) : 0;
    return { experienceId: e.id, score: (same ? 0.5 : 0) + sim * 0.5, sameCompetency: same };
  }).filter((c) => c.score >= 0.2).sort((a, b) => b.score - a.score).slice(0, k);
}

const words = (s: string) => new Set((s.toLowerCase().match(/[a-z][a-z0-9+#.]{1,}|[가-힣]{2,}/gu) ?? []).filter((w) => !STOP.has(w)));
const STOP = new Set(['가능자', '경험', '경험자', '이상', '우대', '보유자', '능력', '있는', '분', '관련', '업무', '사용', '활용', '대한', '위한', 'with', 'and', 'the', 'experience', 'ability']);

const REASONS: Record<'ko' | 'en', Record<'met' | 'partial' | 'skill' | 'missing', string>> = {
  ko: { met: '"{exp}"에서 같은 역량({comp})을 결과까지 보여 줬어요', partial: '"{exp}"에 관련 경험이 있지만 결과(수치·성과)가 비어 있어요', skill: '"{exp}"에 "{word}"[을/를] 쓴 기록이 있어요', missing: '이 요구에 맞는 경험 카드가 아직 없어요' },
  en: { met: '"{exp}" shows the same competency ({comp}) with a result', partial: '"{exp}" is related, but its result (numbers, outcome) is empty', skill: '"{exp}" records using "{word}"', missing: 'No experience card covers this yet' },
};
/** 한국어 조사([받침형/받침없는형])도 앞말에 맞춘다 */
const fill = fillKo;

/** 규칙 판정: 같은 역량 + 결과가 있으면 충족, 관련만 있으면 부분, 없으면 부족 */
export function judgeRules(req: Requirement, cands: Candidate[], exps: Map<string, Experience>, compName: (id: string) => string, locale: Locale): Omit<Match, 'userId' | 'updatedAt'> {
  const R = REASONS[locale === 'en' ? 'en' : 'ko'];
  const reqWords = words(req.text);
  for (const c of cands) {
    const e = exps.get(c.experienceId);
    if (!e) continue;
    const text = `${e.title} ${e.star.a} ${e.star.r} ${e.skills.join(' ')}`.toLowerCase();
    const shared = [...reqWords].find((w) => text.includes(w));
    if (c.sameCompetency && e.star.r.trim()) return { requirementId: req.id, experienceId: e.id, verdict: 'met', reason: fill(R.met, { exp: e.title, comp: compName(req.competencyId ?? '') }), by: 'rules' };
    if (shared && e.star.r.trim()) return { requirementId: req.id, experienceId: e.id, verdict: 'met', reason: fill(R.skill, { exp: e.title, word: shared }), by: 'rules' };
    if (c.sameCompetency || shared) return { requirementId: req.id, experienceId: e.id, verdict: 'partial', reason: fill(R.partial, { exp: e.title }), by: 'rules' };
  }
  return { requirementId: req.id, experienceId: null, verdict: 'missing', reason: R.missing, by: 'rules' };
}

/** 근거 없는 "충족"은 저장 전에 "부분"으로, 없는 경험 id는 지운다 (환각 막기) */
export function enforceEvidence<T extends { verdict: Verdict; experienceId: string | null }>(m: T, validIds: Set<string>): T {
  const experienceId = m.experienceId && validIds.has(m.experienceId) ? m.experienceId : null;
  const verdict: Verdict = !experienceId && m.verdict === 'met' ? 'partial' : !experienceId && m.verdict === 'partial' ? 'missing' : m.verdict;
  return { ...m, experienceId, verdict };
}

export interface Readiness {
  /** 0~1: 필수 2점·우대 1점, 충족 1·부분 0.5 */
  score: number;
  must: { total: number; met: number; partial: number };
  pref: { total: number; met: number; partial: number };
}
/** 지원 자격 같은 '조건' 항목: 경험으로 채우는 게 아니라 해당되는지 스스로 확인할 것 (준비도에서 뺀다) */
export const CONDITION_RE = /(경력\s*\d+\s*(?:년|개월)\s*이상|자격\s*(?:보유|소지|취득자)|만\s*\d+\s*세|\d+\s*세\s*(?:이하|이상|미만)|임용\s*(?:예정)?일|근무\s*가능|학력|졸업|학위|전공|자격증|면허|소지자|연령|나이|병역|군필|결격|거주|해당자|국가유공|보훈|장애인|취업지원대상|채용\s*제한|외국어\s*성적|토익|TOEIC|어학)/iu;
export const isCondition = (text: string): boolean => CONDITION_RE.test(text);

export function readiness(reqs: (Pick<Requirement, 'id' | 'kind'> & { text?: string })[], matches: Pick<Match, 'requirementId' | 'verdict'>[]): Readiness {
  const by = new Map(matches.map((m) => [m.requirementId, m.verdict]));
  const out: Readiness = { score: 0, must: { total: 0, met: 0, partial: 0 }, pref: { total: 0, met: 0, partial: 0 } };
  let got = 0; let full = 0;
  for (const r of reqs) {
    if (r.text && isCondition(r.text)) continue;
    const w = r.kind === 'must' ? 2 : 1;
    const v = by.get(r.id) ?? 'missing';
    const b = out[r.kind];
    b.total++;
    if (v === 'met') b.met++;
    if (v === 'partial') b.partial++;
    full += w;
    got += w * (v === 'met' ? 1 : v === 'partial' ? 0.5 : 0);
  }
  out.score = full ? Math.round((got / full) * 100) / 100 : 0;
  return out;
}

const NEXT: Record<'ko' | 'en', { job: string; common: string; english: string; cert: string; none: string }> = {
  ko: {
    job: '"{req}": 이 기술로 작은 결과물(과제·토이 프로젝트)을 만들고, 결과를 수치로 적어 경험 카드로 남기기',
    common: '"{req}": 팀플·알바·동아리에서 이 역량을 보여 준 장면을 STAR(상황·과제·행동·결과)로 정리하기',
    english: '"{req}": 어학 점수(토익·오픽)를 확인하고, 없으면 시험 일정부터 잡기',
    cert: '"{req}": 자격증 시험 일정을 확인하고, 준비 과정을 경험 카드로 남기기',
    none: '부족한 필수 항목이 없어요. 우대 항목 중 하나를 골라 경험을 더해 보세요',
  },
  en: {
    job: '"{req}": build a small deliverable with this skill and record the result with numbers as an experience card',
    common: '"{req}": write a STAR card for a moment you showed this in a team project, job, or club',
    english: '"{req}": check your test score (TOEIC, OPIc) or book a test date',
    cert: '"{req}": check the next exam date and log your preparation as an experience card',
    none: 'No missing must-haves. Pick a preferred item and add an experience for it',
  },
};
/** 다음에 할 일 (규칙): 부족한 필수 → 부족한 우대 순으로 3개. "자격증 따기"보다 직무 경험 만들기를 먼저 */
export function nextStepsRules(reqs: Requirement[], matches: Map<string, Verdict>, kindOf: (competencyId: string | null) => 'job' | 'common' | 'english' | 'cert', locale: Locale): string[] {
  const N = NEXT[locale === 'en' ? 'en' : 'ko'];
  const open = [...reqs.filter((r) => r.kind === 'must'), ...reqs.filter((r) => r.kind === 'pref')].filter((r) => (matches.get(r.id) ?? 'missing') !== 'met');
  const steps = open.slice(0, 3).map((r) => fill(N[kindOf(r.competencyId)], { req: r.text.slice(0, 60) }));
  return steps.length ? steps : [N.none];
}

/** 요구 항목 문장 → 역량 (사전에 없으면 null: 판정은 의미 유사도만으로) */
export function competencyOfText(text: string): string | null {
  return tagCompetencies(text).find((k) => k !== 'technology') ?? tagCompetencies(text)[0] ?? null;
}

/** 분석 지문: 공고 요구·경험 카드가 바뀌면 달라진다 */
export function gapFingerprint(reqs: Pick<Requirement, 'id' | 'text' | 'kind'>[], exps: Pick<Experience, 'id' | 'updatedAt'>[]): string {
  const s = [...reqs.map((r) => `${r.id}:${r.kind}:${r.text}`), ...exps.map((e) => `${e.id}@${e.updatedAt}`)].sort().join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
