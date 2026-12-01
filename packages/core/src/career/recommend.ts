/**
 * 추천 (LLM 0번): 검색엔진이 내 기록을 보고 추천하듯, 내가 넣은 공고·경험·자료를 보고 고른다. 모든 추천에 이유가 붙는다.
 * - 오늘 할 일: 마감·준비도·빈 칸·면접 단계로 "지금 하면 가장 좋은 일"을 점수 매겨 고른다
 * - 공고 맞춤 추천: 요구 역량이 겹치는 다른 공고, 부족한 역량을 메울 수 있는 내 자료
 * 문구는 화면이 만든다 (여기서는 종류와 값만): 한·영 모두 같은 추천이 나오게.
 */
import { liveExperiences } from './live';
import type { ItemId, User } from '../domain/types';
import { analyzeGap, ensureCompetencies, listPostingCards } from './usecases';
import type { CareerDeps, PostingCard } from './usecases';
import { tagCompetencies } from './competencies';
import type { Experience, Requirement, Stage } from './types';

export type TodayKind = 'add_posting' | 'add_experience' | 'apply_deadline' | 'make_card' | 'fill_gap' | 'strengthen_card' | 'practice_interview';
export interface TodayAction {
  /** 같은 추천을 다시 만들어도 같은 값 (화면의 key) */
  id: string;
  kind: TodayKind;
  /** 높을수록 먼저. 같은 점수면 마감이 가까운 쪽 */
  score: number;
  target: { postingId?: string; experienceId?: string; itemId?: string };
  params: Record<string, string | number>;
}

const INTERVIEW_STAGES: Stage[] = ['document_passed', 'aptitude', 'interview'];
/** 결과 칸에 숫자가 없으면 면접관이 크기를 가늠하기 어렵다 */
const hasNumber = (s: string) => /\d/u.test(s);
const urgency = (dDay: number | null) => (dDay === null ? 0 : Math.max(0, 14 - dDay));

/** 경험 카드가 아직 없는 내 자료에서, 역량별로 그 역량이 드러나는 자료를 찾는다 (공고 자료는 뺀다) */
async function materialsByCompetency(d: CareerDeps, user: User, exps: Experience[]): Promise<Map<string, { itemId: ItemId; title: string }[]>> {
  const postingIds = new Set((await d.career.listDocs(user.id, 'posting')).map((x) => x.itemId as string));
  const carded = new Map<string, Set<string>>();
  for (const e of exps) if (e.itemId) carded.set(e.itemId, new Set([...(carded.get(e.itemId) ?? []), ...e.competencyIds]));
  const { items } = await d.items.list(user.id, { limit: 200 });
  const out = new Map<string, { itemId: ItemId; title: string }[]>();
  for (const it of items) {
    if (it.trashedAt !== null || postingIds.has(it.id)) continue;
    const text = (await d.chunks.listByItem(user.id, it.id)).slice(0, 12).map((c) => c.text).join('\n');
    const have = carded.get(it.id) ?? new Set<string>();
    for (const c of tagCompetencies(`${it.title}\n${text}`)) {
      // 이미 그 역량이 카드에 있으면 "카드로 만들기"를 다시 권하지 않는다
      if (have.has(c)) continue;
      out.set(c, [...(out.get(c) ?? []), { itemId: it.id, title: (it.title || it.fileName).replace(/\.[a-z0-9]{2,5}$/iu, '') }]);
    }
  }
  return out;
}

/** 오늘 할 일 추천: 많아야 limit개, 이유(params)와 함께 */
export async function todayActions(d: CareerDeps, user: User, limit = 6): Promise<TodayAction[]> {
  const [cards, exps, comps] = await Promise.all([listPostingCards(d, user), liveExperiences(d, user.id), ensureCompetencies(d, user.id)]);
  const name = (id: string) => { const c = comps.find((x) => x.id === id); return (user.locale === 'en' ? c?.nameEn : undefined) ?? c?.name ?? id; };
  const out: TodayAction[] = [];
  if (!cards.length) out.push({ id: 'add_posting', kind: 'add_posting', score: 90, target: {}, params: {} });
  if (!exps.length) out.push({ id: 'add_experience', kind: 'add_experience', score: 95, target: {}, params: {} });
  const open = cards.filter((c) => c.application.stage !== 'final' && (c.dDay === null || c.dDay >= 0));
  const company = (c: PostingCard) => c.posting.company || c.posting.role || '—';
  const materials = open.length ? await materialsByCompetency(d, user, exps) : new Map<string, { itemId: ItemId; title: string }[]>();
  const evidenceUse = new Map<string, number>();

  for (const c of open) {
    const id = c.posting.itemId;
    // 판정을 최신으로 (지문이 같으면 저장된 것을 그대로 쓴다)
    const gap = await analyzeGap(d, user, id);
    if (!gap.ok) continue;
    const pct = Math.round(gap.value.readiness.score * 100);
    for (const r of gap.value.rows) if (r.match?.experienceId && r.match.verdict !== 'missing') evidenceUse.set(r.match.experienceId, (evidenceUse.get(r.match.experienceId) ?? 0) + 1);

    if (c.application.stage === 'interested' && c.dDay !== null && c.dDay <= 7) {
      out.push({ id: `apply:${id}`, kind: 'apply_deadline', score: 100 - c.dDay * 6 + (pct >= 50 ? 8 : 0), target: { postingId: id }, params: { company: company(c), dDay: c.dDay, readiness: pct } });
    }
    if (INTERVIEW_STAGES.includes(c.application.stage)) {
      const qs = await d.career.listQuestions(user.id, c.posting.itemId);
      const left = qs.filter((q) => !q.answer.trim()).length;
      if (!qs.length || left) out.push({ id: `interview:${id}`, kind: 'practice_interview', score: (c.application.stage === 'interview' ? 92 : 80) + Math.min(left, 5), target: { postingId: id }, params: { company: company(c), left: qs.length ? left : -1 } });
    }
    // 이 공고에서 가장 먼저 메울 필수 항목 하나: 메울 자료가 있으면 "카드로 만들기", 없으면 "보완하기"
    const missing = (r: (typeof gap.value.rows)[number]) => (r.match?.verdict ?? 'missing') === 'missing';
    const hole = gap.value.rows.find((r) => r.requirement.kind === 'must' && missing(r));
    // 필수가 다 채워졌으면, 메울 자료가 있는 우대 항목 하나를 (점수는 낮게)
    const prefHole = hole ? undefined : gap.value.rows.find((r) => r.requirement.kind === 'pref' && missing(r) && r.requirement.competencyId && materials.get(r.requirement.competencyId)?.length);
    if (prefHole) {
      const cid = prefHole.requirement.competencyId!;
      const mat = materials.get(cid)![0]!;
      out.push({ id: `card:${id}:${mat.itemId}`, kind: 'make_card', score: 55 + urgency(c.dDay), target: { postingId: id, itemId: mat.itemId }, params: { company: company(c), competency: name(cid), item: mat.title, readiness: pct, pref: 1 } });
    }
    if (hole) {
      const cid = hole.requirement.competencyId;
      const mat = cid ? materials.get(cid)?.[0] : undefined;
      if (mat) out.push({ id: `card:${id}:${mat.itemId}`, kind: 'make_card', score: 70 + urgency(c.dDay), target: { postingId: id, itemId: mat.itemId }, params: { company: company(c), competency: name(cid!), item: mat.title, readiness: pct, pref: 0 } });
      else out.push({ id: `gap:${id}`, kind: 'fill_gap', score: 50 + urgency(c.dDay), target: { postingId: id }, params: { company: company(c), requirement: hole.requirement.text.slice(0, 60), readiness: pct } });
    }
  }
  // 여러 공고의 근거로 쓰이는데 결과 칸이 비었거나 숫자가 없는 카드
  for (const e of exps) {
    const used = evidenceUse.get(e.id) ?? 0;
    if (!used) continue;
    const field = !e.star.r.trim() ? 'r' : !e.star.a.trim() ? 'a' : !hasNumber(e.star.r) ? 'number' : null;
    if (field) out.push({ id: `strengthen:${e.id}`, kind: 'strengthen_card', score: 40 + used * 8, target: { experienceId: e.id }, params: { title: e.title, field, postings: used } });
  }
  const seen = new Set<string>();
  return out.sort((a, b) => b.score - a.score).filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true))).slice(0, limit);
}

export interface SimilarPosting { postingId: string; company: string; role: string; shared: string[]; score: number; dDay: number | null; readiness: number }
export interface MaterialHint { itemId: string; title: string; competencyId: string; requirementId: string; requirement: string }
export interface PostingRecommendations { similar: SimilarPosting[]; materials: MaterialHint[] }

/** 요구 역량 집합 (필수는 두 번 센다) */
const weightOf = (reqs: Requirement[]) => {
  const m = new Map<string, number>();
  for (const r of reqs) if (r.competencyId) m.set(r.competencyId, Math.max(m.get(r.competencyId) ?? 0, r.kind === 'must' ? 2 : 1));
  return m;
};
/** 가중 자카드: 겹치는 역량의 무게 / 합친 역량의 무게 */
function overlap(a: Map<string, number>, b: Map<string, number>): { score: number; shared: string[] } {
  let inter = 0, union = 0;
  const shared: string[] = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(k) ?? 0, y = b.get(k) ?? 0;
    inter += Math.min(x, y); union += Math.max(x, y);
    if (x && y) shared.push(k);
  }
  return { score: union ? inter / union : 0, shared };
}

/** 공고 맞춤 추천: 비슷한 공고 3개(같이 준비하면 좋은 곳), 부족한 역량을 메울 수 있는 내 자료 5개 */
export async function recommendForPosting(d: CareerDeps, user: User, postingId: ItemId): Promise<PostingRecommendations | null> {
  const gap = await analyzeGap(d, user, postingId);
  if (!gap.ok) return null;
  const mine = weightOf(gap.value.rows.map((r) => r.requirement));
  const cards = await listPostingCards(d, user);
  const similar: SimilarPosting[] = [];
  for (const c of cards) {
    if (c.posting.itemId === postingId || (c.dDay !== null && c.dDay < 0)) continue;
    const o = overlap(mine, weightOf(await d.career.listRequirements(user.id, c.posting.itemId)));
    if (o.shared.length) similar.push({ postingId: c.posting.itemId, company: c.posting.company, role: c.posting.role, shared: o.shared, score: Math.round(o.score * 100) / 100, dDay: c.dDay, readiness: Math.round(c.readiness.score * 100) });
  }
  similar.sort((a, b) => b.score - a.score || (a.dDay ?? 1e9) - (b.dDay ?? 1e9));
  const materials: MaterialHint[] = [];
  const byComp = await materialsByCompetency(d, user, await liveExperiences(d, user.id));
  // 필수 먼저, 부족 → 부분 순
  const holes = gap.value.rows
    .filter((r) => r.requirement.competencyId && (r.match?.verdict ?? 'missing') !== 'met')
    .sort((a, b) => Number(b.requirement.kind === 'must') - Number(a.requirement.kind === 'must') || Number((b.match?.verdict ?? 'missing') === 'missing') - Number((a.match?.verdict ?? 'missing') === 'missing'));
  const used = new Set<string>();
  for (const r of holes) {
    for (const m of byComp.get(r.requirement.competencyId!) ?? []) {
      if (used.has(m.itemId) || materials.length >= 5) continue;
      used.add(m.itemId);
      materials.push({ itemId: m.itemId, title: m.title, competencyId: r.requirement.competencyId!, requirementId: r.requirement.id, requirement: r.requirement.text });
      break;
    }
  }
  return { similar: similar.slice(0, 3), materials };
}
