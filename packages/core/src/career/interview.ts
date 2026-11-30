/**
 * 면접 준비 (규칙): 예상 질문은 공고 요구 + 내 경험에서만 만든다. 피드백은 구조화 면접의 STAR 기준으로만 (인성·성격 판단 안 함).
 */
import type { Locale } from '../domain/types';
import type { Experience, InterviewQuestion, Requirement, Verdict } from './types';
import { fillKo } from '../domain/util';

type Q = Pick<InterviewQuestion, 'text' | 'kind' | 'source'>;
const T = {
  ko: {
    met: '{exp}에서 "{req}"[과/와] 관련해 직접 한 일과 결과를 구체적으로 말해 주세요.',
    follow: '{exp}에서 가장 어려웠던 순간은 언제였고, 어떻게 판단했나요?',
    missing: '"{req}"[이/가] 필요한 자리인데, 지금 어느 정도 할 수 있고 어떻게 채우고 있나요?',
    motive: '{company}의 {role}에 지원한 이유와 입사 후 처음 1년 동안 하고 싶은 일을 말해 주세요.',
    conflict: '팀에서 의견이 부딪혔을 때 어떻게 풀었는지 실제 경험으로 말해 주세요.',
    failure: '실패했던 경험과 그 뒤에 바꾼 점을 말해 주세요.',
    company: '저희 회사', role: '이 직무',
  },
  en: {
    met: 'Tell me what you did yourself in {exp} related to "{req}", and what the result was.',
    follow: 'What was the hardest moment in {exp}, and how did you decide what to do?',
    missing: 'This role needs "{req}". Where are you now with it, and how are you closing the gap?',
    motive: 'Why did you apply for {role} at {company}, and what would you want to do in your first year?',
    conflict: 'Tell me about a real time your team disagreed and how you resolved it.',
    failure: 'Tell me about a failure and what you changed afterwards.',
    company: 'our company', role: 'this role',
  },
};
/** 한국어 조사([받침형/받침없는형])도 앞말에 맞춘다 */
const fill = fillKo;

export function interviewQuestionsRules(a: { reqs: Requirement[]; verdicts: Map<string, { verdict: Verdict; experienceId: string | null }>; exps: Map<string, Experience>; company: string; role: string; locale: Locale }): Q[] {
  const L = T[a.locale === 'en' ? 'en' : 'ko'];
  const out: Q[] = [];
  const usedExp = new Set<string>();
  for (const r of [...a.reqs].sort((x, y) => (x.kind === y.kind ? x.ord - y.ord : x.kind === 'must' ? -1 : 1))) {
    if (out.length >= 7) break;
    const m = a.verdicts.get(r.id);
    const e = m?.experienceId ? a.exps.get(m.experienceId) : undefined;
    if (e && m && m.verdict !== 'missing') {
      out.push({ text: fill(L.met, { exp: e.title, req: r.text.slice(0, 50) }), kind: 'job', source: { requirementId: r.id, experienceId: e.id } });
      if (!usedExp.has(e.id) && out.length < 7) { out.push({ text: fill(L.follow, { exp: e.title }), kind: 'experience', source: { experienceId: e.id } }); usedExp.add(e.id); }
    } else if (r.kind === 'must') out.push({ text: fill(L.missing, { req: r.text.slice(0, 50) }), kind: 'job', source: { requirementId: r.id } });
  }
  out.push({ text: fill(L.motive, { company: a.company || L.company, role: a.role || L.role }), kind: 'attitude', source: {} });
  out.push({ text: L.conflict, kind: 'attitude', source: {} });
  out.push({ text: L.failure, kind: 'attitude', source: {} });
  return out.slice(0, 10);
}

const FB = {
  ko: {
    short: '너무 짧아요: 1분 답변은 보통 250~400자예요.', long: '길어요: 핵심(행동·결과)만 남겨 400자 안으로 줄여 보세요.',
    noS: '상황(언제·어디서·무슨 문제)을 한 문장으로 먼저 말해 보세요.', noA: '내가 직접 한 행동이 잘 안 보여요: "제가 ~했습니다"로 말해 보세요.',
    noR: '결과가 없어요: 숫자(기간·비율·개수)나 바뀐 점으로 끝내 보세요.', we: '"우리"가 많아요: 팀이 아니라 내가 한 일을 구분해 주세요.',
    good: '상황·행동·결과가 모두 있어요. 숫자 하나를 더하면 더 좋아요.', link: '질문의 요구("{req}")와 답을 한 문장으로 이어 주세요.',
  },
  en: {
    short: 'Too short: a one-minute answer is usually 120–200 words.', long: 'Too long: keep the action and result and cut it under 200 words.',
    noS: 'Start with one sentence on the situation (when, where, what problem).', noA: 'Your own actions are unclear: say "I did …".',
    noR: 'No result: end with a number (time, rate, count) or what changed.', we: 'Lots of "we": separate what you did from what the team did.',
    good: 'Situation, action and result are all there. One more number would help.', link: 'Connect your answer to the requirement ("{req}") in one sentence.',
  },
};
/** 답변 피드백 (규칙): 길이·STAR·주어·수치 */
export function reviewAnswerRules(answer: string, o: { locale: Locale; requirement?: string }): string[] {
  const L = FB[o.locale === 'en' ? 'en' : 'ko'];
  const t = answer.trim();
  const ko = o.locale !== 'en';
  const len = ko ? t.length : t.split(/\s+/u).filter(Boolean).length;
  const out: string[] = [];
  if (len < (ko ? 150 : 60)) out.push(L.short);
  if (len > (ko ? 600 : 250)) out.push(L.long);
  // 상황: "당시·문제" 같은 낱말이 없어도 문제를 묘사하면 상황으로 본다 (누락이 잦았다, 느려서 불편했다 …)
  const SITUATION = /(당시|상황|프로젝트|과제|문제|때|누락|느리|느려|느렸|불편|잦|어려|오류|에러|부족|늦|멈추|멈췄|끊기|끊겼|몰려|복잡|섞여|when|during|project|problem|issue|slow|broke)/iu;
  if (!SITUATION.test(t)) out.push(L.noS);
  if (!/(제가|저는|직접|맡아|I |I'|my )/u.test(t)) out.push(L.noA);
  if (!/(\d|결과|덕분|개선|줄|늘|result|improv|reduc|increas)/iu.test(t)) out.push(L.noR);
  if ((t.match(/우리|저희|\bwe\b/giu) ?? []).length >= 3 && !/(제가|저는|\bI\b)/u.test(t)) out.push(L.we);
  if (o.requirement && !o.requirement.toLowerCase().split(/\s+/u).some((w) => w.length > 1 && t.toLowerCase().includes(w))) out.push(fill(L.link, { req: o.requirement.slice(0, 40) }));
  return out.length ? out : [L.good];
}

const ESSAY = {
  ko: { under: '{n}자예요. 제한 {limit}자의 70%({min}자)는 채워 주세요.', over: '{n}자로 제한 {limit}자를 넘었어요. {cut}자를 줄이세요.', ok: '{n}자 / {limit}자' },
  en: { under: '{n} characters. Fill at least 70% of the {limit} limit ({min}).', over: '{n} characters, over the {limit} limit. Cut {cut}.', ok: '{n} / {limit} characters' },
};
/** 자소서 문항 점검 (JR-09): 글자 수(공백 포함, 채용 사이트 기준)와 STAR·직무 연결. 글을 대신 쓰지 않는다 */
export function reviewEssayRules(text: string, o: { locale: Locale; limit: number; question?: string }): string[] {
  const L = ESSAY[o.locale === 'en' ? 'en' : 'ko'];
  const F = FB[o.locale === 'en' ? 'en' : 'ko'];
  const n = [...text].length;
  const limit = Math.max(1, Math.round(o.limit));
  const len = n > limit ? fill(L.over, { n: String(n), limit: String(limit), cut: String(n - limit) })
    : n < limit * 0.7 ? fill(L.under, { n: String(n), limit: String(limit), min: String(Math.ceil(limit * 0.7)) })
    : fill(L.ok, { n: String(n), limit: String(limit) });
  // 길이는 위에서 따로 본다: 면접 답 길이 기준(1분)은 빼고 STAR·"저는"·숫자만
  const rest = reviewAnswerRules(text, { locale: o.locale, requirement: o.question }).filter((x) => x !== F.short && x !== F.long);
  return [len, ...rest];
}
