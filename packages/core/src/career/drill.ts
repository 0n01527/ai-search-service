/**
 * 대화형 면접 준비 (LLM 0번).
 * 머스크가 2017년 세계정부정상회의에서 밝힌 방식: "가장 어려웠던 문제와 어떻게 풀었는지"를 묻고,
 * 실제로 푼 사람은 작은 디테일까지 내려가고 꾸민 사람은 한 단계쯤에서 막힌다고 했다.
 * 그래서 여기서는 ① 경험 카드의 디테일 점검, ② 내 답에서 단어를 집어 계속 파고드는 꼬리질문, ③ 20분 모의 대화 순서를 만든다.
 * 성격·인성은 판단하지 않는다. 보는 것은 답에 디테일이 있느냐뿐이다.
 */
import { csExperience, csQuestionText, pickCsTopics } from './cs';
import type { Locale } from '../domain/types';
import { findSkills } from './competencies';
import type { Experience } from './types';
import { fillKo } from '../domain/util';
import { AI_TOOL } from './interview';

/** 꼬리질문을 버티는 답에 있어야 할 디테일 일곱 가지 */
export const DETAIL_KEYS = ['self', 'number', 'tool', 'why', 'obstacle', 'alternative', 'lesson'] as const;
export type DetailKey = (typeof DETAIL_KEYS)[number];

const CUES: Record<Exclude<DetailKey, 'number' | 'tool'>, RegExp> = {
  self: /(저는|제가|내가|나는|직접|맡아|맡았|\bI\b|\bmy\b|myself)/iu,
  why: /(때문|이유는|이유로|그래서|왜냐하면|판단해|판단했|because|so that|reason)/iu,
  obstacle: /(막혔|막혀|실패|안 됐|안됐|오류|에러|문제가|어려웠|어려움|버그|느렸|부족했|stuck|fail|error|bug|problem)/iu,
  alternative: /(대신|비교해|비교했|다른 방법|다른 방식|후보|고민했|고민하다|검토|instead|compared|alternative|option|trade-?off)/iu,
  lesson: /(배웠|배운|깨달|다시 한다면|다음에는|이후로는|바꿨|바꾸었|learned|next time|would do|changed)/iu,
};
/** 숫자(단위 포함): "3초에서 0.4초로", "410건", "12분" */
const NUMBER = /\d+(?:[.,]\d+)?\s*(%|퍼센트|초|분|시간|일|주|개월|명|건|배|개|원|만|천|ms|s\b|x\b|times|people|users|hours|minutes)?/giu;

export interface DetailProfile { checks: Record<DetailKey, boolean>; score: number; numbers: string[]; tools: string[] }

export function detailProfile(text: string): DetailProfile {
  const numbers = [...new Set([...text.matchAll(NUMBER)].map((m) => m[0].trim()).filter((x) => /\D/u.test(x) || x.length >= 2))].slice(0, 5);
  const tools = findSkills(text).slice(0, 5);
  const checks = {
    self: CUES.self.test(text), number: numbers.length > 0, tool: tools.length > 0, why: CUES.why.test(text),
    obstacle: CUES.obstacle.test(text), alternative: CUES.alternative.test(text), lesson: CUES.lesson.test(text),
  } satisfies Record<DetailKey, boolean>;
  return { checks, score: DETAIL_KEYS.filter((k) => checks[k]).length, numbers, tools };
}

/** 경험 카드의 디테일 점검: 카드 전체 글로 본다 (면접에서 꼬리질문이 들어올 곳 = 빠진 것) */
export function cardDepth(e: Pick<Experience, 'title' | 'role' | 'star'>): DetailProfile & { missing: DetailKey[] } {
  const p = detailProfile([e.role, e.star.s, e.star.t, e.star.a, e.star.r].join('\n'));
  return { ...p, missing: DETAIL_KEYS.filter((k) => !p.checks[k]) };
}

const Q = {
  ko: {
    start: '“{title}”에서 가장 어려웠던 문제는 무엇이었고, 어떻게 풀었는지 처음부터 말해 주세요.',
    startFree: '지금까지 해 본 일 중 가장 어려웠던 문제와 그걸 어떻게 풀었는지 말해 주세요.',
    self: '그중에서 팀이 아니라 본인이 직접 한 일만 따로 말해 주세요.',
    number: '결과가 좋아졌다는 걸 어떻게 알았나요? 전과 후를 숫자로 비교해 주세요.',
    numberDeep: '“{n}”[은/는] 어떻게 재었나요? 무엇을 기준으로, 몇 번 측정했나요?',
    tool: '구체적으로 어떤 도구나 기술을 썼나요? 그걸 고른 이유는요?',
    toolDeep: '{tool}[을/를] 쓴 이유는 무엇이고, 다른 선택지와 비교하면 어땠나요?',
    why: '그 방법을 고른 이유는 무엇이었나요? 그때 어떤 근거로 판단했나요?',
    obstacle: '하다가 가장 막혔던 순간은 언제였고, 그때 무엇을 시도했나요?',
    obstacleDeep: '막혔을 때 처음 시도한 방법은 왜 안 됐고, 그다음엔 무엇을 바꿨나요?',
    alternative: '처음 떠올린 다른 방법은 무엇이었고, 왜 그걸 버렸나요?',
    lesson: '지금 다시 한다면 무엇을 다르게 하겠어요?',
    ai: 'AI가 해 준 부분과 직접 판단·수정한 부분을 나눠 말해 주세요. AI가 틀렸던 순간은 어떻게 알아챘나요?',
    lastLevel: '방금 말한 부분을 처음 듣는 사람에게 한 단계만 더 자세히 설명해 주세요.',
    life: '지금까지의 이야기를 들려주세요. 중요한 갈림길에서 무엇을 골랐고, 왜 그렇게 정했나요?',
    hardest: '가장 어려웠던 문제와 어떻게 풀었는지 말해 주세요. (꼬리질문이 이어집니다)',
    role: '“{req}”[이/가] 필요한 자리예요. 이와 관련해 실제로 해 본 일을 말해 주세요.',
    roleFree: '이 직무에서 처음 석 달 동안 무엇을 하고 싶은지, 그 이유와 함께 말해 주세요.',
    reverse: '마지막으로 저희에게 궁금한 점이 있나요? (역질문 2개 준비)',
    design: '“{title}”의 구조를 처음부터 설명해 주세요. 왜 그 기술과 그 구조를 골랐고, 다른 방법은 왜 버렸나요?',
    designFree: '직접 만든 것 중 하나를 골라 구조를 설명해 주세요. 왜 그렇게 짰고, 다시 만든다면 무엇을 바꾸겠나요?',
    conflict: '{title}에서 팀원과 의견이 부딪힌 순간이 있었나요? 상대는 무엇을 주장했고, 당신은 어떻게 풀었나요?',
    conflictFree: '팀에서 의견이 부딪혔던 순간과, 그때 당신이 실제로 한 행동을 말해 주세요.',
    failure: '가장 크게 실패한 경험은 무엇이고, 그 뒤에 무엇을 바꿨나요? 바꾼 뒤 결과도 말해 주세요.',
    value: '일할 때 절대 양보하지 않는 원칙 하나와, 그 원칙 때문에 손해를 본 적이 있는지 말해 주세요.',
    motive: '{company}에 지원한 진짜 이유는 무엇인가요? 더 큰 회사에 붙는다면 그래도 여기에 오겠습니까?',
    motiveFree: '왜 이 직무를 골랐나요? 더 조건이 좋은 다른 곳에 붙는다면 어떻게 하겠습니까?',
    pressure: '“{title}”에서 말한 성과, 그 숫자는 어떻게 쟀나요? 측정 방법이 틀렸다면 결론은 어떻게 달라지나요?',
    pressureFree: '지금까지 말한 성과 중 하나를 골라, 그 숫자를 어떻게 쟀는지와 틀렸을 가능성을 말해 주세요.',
    assume: '입사 후 맡은 일이 원하던 일과 전혀 다르다면 어떻게 하겠습니까? 그래도 남을 이유는 무엇인가요?',
    future: '10년 뒤 이 분야에서 어떤 사람이 되어 있고, 그걸 위해 내년에 무엇을 하겠습니까?',
  },
  en: {
    start: 'In “{title}”, what was the hardest problem, and how did you solve it? Start from the beginning.',
    startFree: 'Tell me about the hardest problem you have worked on and how you solved it.',
    self: 'Of all that, tell me only what you did yourself, not the team.',
    number: 'How did you know it got better? Compare before and after in numbers.',
    numberDeep: 'How did you measure “{n}”? Against what, and how many times?',
    tool: 'Which tools or technologies did you use exactly? Why those?',
    toolDeep: 'Why {tool}? How did it compare with the other options?',
    why: 'Why did you choose that approach? What did you base the decision on?',
    obstacle: 'When were you most stuck, and what did you try?',
    obstacleDeep: 'Why didn’t your first attempt work, and what did you change next?',
    alternative: 'What other approach did you consider first, and why did you drop it?',
    lesson: 'If you did it again today, what would you do differently?',
    ai: 'Separate what AI did from what you decided and fixed yourself. How did you notice when AI was wrong?',
    lastLevel: 'Explain the part you just described one level deeper, for someone hearing it for the first time.',
    life: 'Tell me your story so far. At the big forks, what did you choose and why?',
    hardest: 'Tell me about the hardest problem you solved and how. (Follow-ups will come.)',
    role: 'This role needs “{req}”. Tell me about something you actually did related to it.',
    roleFree: 'What would you want to do in your first three months in this role, and why?',
    reverse: 'Finally, do you have any questions for us? (Prepare two.)',
    design: 'Walk me through how “{title}” is built. Why that tech and that structure, and why not the alternatives?',
    designFree: 'Pick something you built and explain its structure. Why did you build it that way, and what would you change?',
    conflict: 'In {title}, was there a moment you disagreed with a teammate? What did they want, and how did you resolve it?',
    conflictFree: 'Tell me about a time your team disagreed and what you actually did.',
    failure: 'What is your biggest failure, what did you change afterwards, and what happened then?',
    value: 'What principle do you never compromise on at work, and has it ever cost you?',
    motive: 'What is the real reason you applied to {company}? If a bigger company made you an offer, would you still come?',
    motiveFree: 'Why this role? If a better-paying company made you an offer, what would you do?',
    pressure: 'You mentioned results in “{title}”. How did you measure that number? If the measurement was wrong, how would the conclusion change?',
    pressureFree: 'Pick one result you mentioned. How did you measure it, and how could it be wrong?',
    assume: 'If the work you get after joining is completely different from what you wanted, what would you do? Why would you stay?',
    future: 'Who will you be in this field in ten years, and what will you do next year to get there?',
  },
};
/** 한국어 조사([받침형/받침없는형])도 앞말에 맞춘다 */
const fill = fillKo;
const L = (l: Locale) => Q[l === 'en' ? 'en' : 'ko'];

export const MAX_DRILL = 6;
export interface DrillTurn { q: string; a: string }
export interface DrillStep {
  /** 다음 꼬리질문 (끝나면 null) */
  next: string | null;
  /** 지금까지 답한 단계 수 */
  level: number;
  /** 지금까지 모든 답을 합쳐 본 디테일 */
  profile: DetailProfile;
  /** 이번 답이 새로 보탠 디테일 수 (0이면 그 단계에서 막힌 것) */
  gained: number;
  /** 막힌 단계 수: 새 디테일 없이 넘어간 답 */
  stuck: number;
  missing: DetailKey[];
}

/** 첫 질문: 카드가 있으면 그 카드로 */
export function drillStart(locale: Locale, card?: Pick<Experience, 'title'>): string {
  return card ? fill(L(locale).start, { title: card.title }) : L(locale).startFree;
}

/**
 * 다음 꼬리질문: 지금까지 답에 없는 디테일을 하나씩 판다. 이미 있는 디테일은 그 단어를 집어 한 단계 더 판다.
 * 같은 질문은 두 번 묻지 않는다. MAX_DRILL 단계에서 끝.
 */
export function drillNext(chain: DrillTurn[], locale: Locale): DrillStep {
  const t = L(locale);
  const answered = chain.filter((x) => x.a.trim());
  const all = detailProfile(answered.map((x) => x.a).join('\n'));
  let stuck = 0;
  let prev = 0;
  for (let i = 0; i < answered.length; i++) {
    const s = detailProfile(answered.slice(0, i + 1).map((x) => x.a).join('\n')).score;
    if (i > 0 && s <= prev) stuck++;
    prev = s;
  }
  const before = answered.length > 1 ? detailProfile(answered.slice(0, -1).map((x) => x.a).join('\n')).score : 0;
  const missing = DETAIL_KEYS.filter((k) => !all.checks[k]);
  const asked = new Set(chain.map((x) => x.q));
  const base = { level: answered.length, profile: all, gained: all.score - before, stuck, missing };
  if (answered.length >= MAX_DRILL) return { ...base, next: null };
  // 빠진 것부터 (본인 역할 → 숫자 → 이유 → 막힌 점 → 대안 → 도구 → 배운 점), 그다음 있는 것을 더 깊게
  const order: DetailKey[] = ['self', 'number', 'why', 'obstacle', 'alternative', 'tool', 'lesson'];
  // AI 도구를 썼다고 하면 먼저 "AI가 한 일 / 내가 판단한 일"을 판다 (2026 면접이 가장 많이 확인하는 것)
  const usedAi = AI_TOOL.test(answered.map((x) => x.a).join('\n'));
  const firstMissing = order.filter((k) => !all.checks[k]).map((k) => t[k]);
  const candidates: string[] = [
    ...(all.checks.self ? [] : firstMissing.slice(0, 1)),
    ...(usedAi ? [t.ai] : []),
    ...firstMissing,
    ...(all.numbers[0] ? [fill(t.numberDeep, { n: all.numbers[0] })] : []),
    ...(all.tools[0] ? [fill(t.toolDeep, { tool: all.tools[0] })] : []),
    ...(all.checks.obstacle ? [t.obstacleDeep] : []),
    t.lastLevel,
  ];
  return { ...base, next: candidates.find((q) => !asked.has(q)) ?? null };
}

export type PracticeSegmentKey = 'life' | 'hardest' | 'role' | 'reverse' | 'design' | 'cs' | 'conflict' | 'failure' | 'value' | 'motive' | 'pressure' | 'assume' | 'future';
/** 면접 종류 (2026-12, 프리터뷰 참고): 표준 20분 / 1차 실무 · 인성 · 임원(압박) 각 15분 */
export type PracticeStyle = 'standard' | 'tech' | 'personality' | 'executive';
export const PRACTICE_STYLES: PracticeStyle[] = ['standard', 'tech', 'personality', 'executive'];
export interface PracticeSegment { key: PracticeSegmentKey; minutes: number; question: string; experienceId?: string; requirementId?: string }

/**
 * 20분 모의 대화: 인생 이야기와 결정(4분) → 가장 어려운 문제 + 꼬리질문(8분) → 직무 질문(5분) → 역질문(3분).
 * 어려운 문제는 디테일이 가장 많은 카드로 시작한다 (공고를 고르면 그 공고 필수 역량을 가진 카드를 먼저).
 */
export function practicePlan(a: { locale: Locale; exps: Experience[]; must?: { id: string; text: string; competencyId: string | null }[]; style?: PracticeStyle; company?: string; role?: string }): PracticeSegment[] {
  const t = L(a.locale);
  const mustComps = new Set((a.must ?? []).map((r) => r.competencyId).filter(Boolean) as string[]);
  const ranked = [...a.exps].sort((x, y) =>
    Number(y.competencyIds.some((c) => mustComps.has(c))) - Number(x.competencyIds.some((c) => mustComps.has(c))) || cardDepth(y).score - cardDepth(x).score || y.updatedAt - x.updatedAt);
  const card = ranked[0];
  const req = (a.must ?? [])[0];
  const withCard = (k: PracticeSegmentKey, minutes: number, q: string, free: string, c: Experience | undefined) => ({ key: k, minutes, question: c ? fill(q, { title: c.title }) : free, ...(c ? { experienceId: c.id } : {}) });
  if (a.style === 'tech') {
    // 1차 실무: 설계·구현을 꼬리질문으로 깊게, 공고 필수 요구, CS 기본기
    const cs = pickCsTopics({ reqs: (a.must ?? []).map((r) => ({ text: r.text, competencyId: r.competencyId })), role: a.role ?? '', max: 1 })[0]!;
    const csCard = csExperience(cs, a.exps);
    return [
      withCard('design', 5, t.design, t.designFree, card),
      { key: 'role', minutes: 4, question: req ? fill(t.role, { req: req.text.slice(0, 60) }) : t.roleFree, ...(req ? { requirementId: req.id } : {}) },
      { key: 'cs', minutes: 4, question: csQuestionText(cs, csCard, a.locale), ...(csCard ? { experienceId: csCard.id } : {}) },
      { key: 'reverse', minutes: 2, question: t.reverse },
    ];
  }
  if (a.style === 'personality') {
    // 인성: 협업·갈등·실패·원칙을 내 경험으로
    const teamy = (e: Experience) => Number(e.competencyIds.some((c) => c === 'communication' || c === 'interpersonal' || c === 'organization' || c === 'git'));
    const team = [...a.exps].sort((x, y) => teamy(y) - teamy(x) || cardDepth(y).score - cardDepth(x).score)[0];
    return [
      { key: 'life', minutes: 3, question: t.life },
      withCard('conflict', 4, t.conflict, t.conflictFree, team),
      { key: 'failure', minutes: 4, question: t.failure },
      { key: 'value', minutes: 2, question: t.value },
      { key: 'reverse', minutes: 2, question: t.reverse },
    ];
  }
  if (a.style === 'executive') {
    // 임원(압박): 동기를 흔들고, 숫자의 근거와 가정을 끝까지 따진다
    const numbered = ranked.find((e) => /\d/u.test(e.star?.r ?? '')) ?? card;
    return [
      { key: 'motive', minutes: 3, question: a.company ? fill(t.motive, { company: a.company }) : t.motiveFree },
      withCard('pressure', 5, t.pressure, t.pressureFree, numbered),
      { key: 'assume', minutes: 4, question: t.assume },
      { key: 'future', minutes: 3, question: t.future },
    ];
  }
  return [
    { key: 'life', minutes: 4, question: t.life },
    { key: 'hardest', minutes: 8, question: card ? fill(t.start, { title: card.title }) : t.hardest, ...(card ? { experienceId: card.id } : {}) },
    { key: 'role', minutes: 5, question: req ? fill(t.role, { req: req.text.slice(0, 60) }) : t.roleFree, ...(req ? { requirementId: req.id } : {}) },
    { key: 'reverse', minutes: 3, question: t.reverse },
  ];
}
