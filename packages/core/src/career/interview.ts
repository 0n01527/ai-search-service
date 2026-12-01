/**
 * 면접 준비 (규칙): 예상 질문은 공고 요구 + 내 경험에서만 만든다. 피드백은 구조화 면접의 STAR 기준으로만 (인성·성격 판단 안 함).
 */
import type { Locale } from '../domain/types';
import type { Experience, InterviewQuestion, Requirement, Verdict } from './types';
import { fillKo } from '../domain/util';
import { csExperience, csQuestionText, pickCsTopics } from './cs';

type Q = Pick<InterviewQuestion, 'text' | 'kind' | 'source'>;
const T = {
  ko: {
    met: '{exp}에서 "{req}"[과/와] 관련해 직접 한 일과 결과를 구체적으로 말해 주세요.',
    follow: '{exp}에서 가장 어려웠던 순간은 언제였고, 어떻게 판단했나요?',
    missing: '"{req}"[이/가] 필요한 자리인데, 지금 어느 정도 할 수 있고 어떻게 채우고 있나요?',
    motive: '{company}의 {role}에 지원한 이유와 입사 후 처음 1년 동안 하고 싶은 일을 말해 주세요.',
    conflict: '팀에서 의견이 부딪혔을 때 어떻게 풀었는지 실제 경험으로 말해 주세요.',
    failure: '실패했던 경험과 그 뒤에 바꾼 점을 말해 주세요.',
    aiUse: '개발할 때 AI 도구를 어떻게 쓰나요? AI가 틀린 답을 냈던 순간과, 그걸 어떻게 알아채고 고쳤는지 말해 주세요.',
    aiExp: '{exp}에서 AI가 한 일과 제가 직접 판단·수정한 일을 나눠서 말해 주세요. 내 기여는 어디까지였나요?',
    aiBasic: 'AI 없이도 이 직무의 기본기를 보여 줄 수 있나요? 직접 짠 코드 하나를 골라 왜 그렇게 짰는지 설명해 주세요.',
    company: '저희 회사', role: '이 직무',
  },
  en: {
    met: 'Tell me what you did yourself in {exp} related to "{req}", and what the result was.',
    follow: 'What was the hardest moment in {exp}, and how did you decide what to do?',
    missing: 'This role needs "{req}". Where are you now with it, and how are you closing the gap?',
    motive: 'Why did you apply for {role} at {company}, and what would you want to do in your first year?',
    conflict: 'Tell me about a real time your team disagreed and how you resolved it.',
    failure: 'Tell me about a failure and what you changed afterwards.',
    aiUse: 'How do you use AI tools when you build? Tell me about a time AI gave a wrong answer, and how you noticed and fixed it.',
    aiExp: 'In {exp}, separate what AI did from what you decided and fixed yourself. How far did your own contribution go?',
    aiBasic: 'Can you show the basics of this job without AI? Pick code you wrote yourself and explain why you wrote it that way.',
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
    if (out.length >= 5) break;
    const m = a.verdicts.get(r.id);
    const e = m?.experienceId ? a.exps.get(m.experienceId) : undefined;
    if (e && m && m.verdict !== 'missing') {
      out.push({ text: fill(L.met, { exp: e.title, req: r.text.slice(0, 50) }), kind: 'job', source: { requirementId: r.id, experienceId: e.id } });
      if (!usedExp.has(e.id) && out.length < 5) { out.push({ text: fill(L.follow, { exp: e.title }), kind: 'experience', source: { experienceId: e.id } }); usedExp.add(e.id); }
    } else if (r.kind === 'must') out.push({ text: fill(L.missing, { req: r.text.slice(0, 50) }), kind: 'job', source: { requirementId: r.id } });
  }
  // 2026 면접: AI를 쓰는지가 아니라, AI 답을 검증하고 내가 무엇을 판단했는지, AI 없이도 기본기가 있는지를 묻는다
  out.push({ text: L.aiUse, kind: 'job', source: {} });
  const aiExp = [...a.exps.values()].find((e) => (e.competencyIds ?? []).includes('ai_tools'));
  out.push(aiExp ? { text: fill(L.aiExp, { exp: aiExp.title }), kind: 'experience', source: { experienceId: aiExp.id } } : { text: L.aiBasic, kind: 'job', source: {} });
  out.push(...csQuestionsRules(a));
  out.push({ text: fill(L.motive, { company: a.company || L.company, role: a.role || L.role }), kind: 'attitude', source: {} });
  out.push({ text: L.conflict, kind: 'attitude', source: {} });
  out.push({ text: L.failure, kind: 'attitude', source: {} });
  return out.slice(0, 12);
}

/** CS 기본기 질문 2개: 공고의 기술 요구(없으면 직무)에서 주제를 고르고 내 경험 카드와 잇는다. Claude가 다듬은 뒤에도 붙인다 */
export function csQuestionsRules(a: { reqs: Pick<Requirement, 'text' | 'competencyId'>[]; exps: Map<string, Experience>; role: string; locale: Locale }): Q[] {
  const exps = [...a.exps.values()];
  return pickCsTopics({ reqs: a.reqs, role: a.role }).map((t) => {
    const e = csExperience(t, exps);
    return { text: csQuestionText(t, e, a.locale), kind: 'cs' as const, source: { csTopic: t.id, ...(e ? { experienceId: e.id } : {}) } };
  });
}

const FB = {
  ko: {
    short: '너무 짧아요: 1분 답변은 보통 250~400자예요.', long: '길어요: 핵심(행동·결과)만 남겨 400자 안으로 줄여 보세요.',
    noS: '상황(언제·어디서·무슨 문제)을 한 문장으로 먼저 말해 보세요.', noA: '내가 직접 한 행동이 잘 안 보여요: "제가 ~했습니다"로 말해 보세요.',
    noR: '결과가 없어요: 숫자(기간·비율·개수)나 바뀐 점으로 끝내 보세요.', we: '"우리"가 많아요: 팀이 아니라 내가 한 일을 구분해 주세요.',
    good: '상황·행동·결과가 모두 있어요. 숫자 하나를 더하면 더 좋아요.', link: '질문의 요구("{req}")와 답을 한 문장으로 이어 주세요.',
    aiJudge: 'AI를 썼다고만 하면 약해요: AI가 한 일과 내가 판단·검증한 일(틀린 걸 어떻게 알아채고 고쳤는지)을 나눠 말해 주세요.',
  },
  en: {
    short: 'Too short: a one-minute answer is usually 120–200 words.', long: 'Too long: keep the action and result and cut it under 200 words.',
    noS: 'Start with one sentence on the situation (when, where, what problem).', noA: 'Your own actions are unclear: say "I did …".',
    noR: 'No result: end with a number (time, rate, count) or what changed.', we: 'Lots of "we": separate what you did from what the team did.',
    good: 'Situation, action and result are all there. One more number would help.', link: 'Connect your answer to the requirement ("{req}") in one sentence.',
    aiJudge: 'Just saying you used AI is weak: separate what AI did from what you decided and verified (how you caught and fixed its mistakes).',
  },
};
/** AI 도구를 썼다는 말 / 그 결과를 내가 판단·검증했다는 말 */
export const AI_TOOL = /(\bAI\b|에이아이|GPT|챗GPT|ChatGPT|Claude|클로드|Copilot|코파일럿|Cursor|Gemini|제미나이|Codex|생성형|LLM)/iu;
const AI_JUDGE = /(검증|확인해|확인했|고쳤|수정했|바로잡|틀린|틀렸|잘못된|판단해|판단했|테스트로|테스트를|비교해|비교했|직접 짠|직접 작성|걸러|버렸|verif|checked|fixed|tested|wrong|reviewed)/iu;

/** 답변 피드백 (규칙): 길이·STAR·주어·수치, AI를 썼다면 내 판단·검증 */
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
  if (AI_TOOL.test(t) && !AI_JUDGE.test(t)) out.push(L.aiJudge);
  if (o.requirement && !o.requirement.toLowerCase().split(/\s+/u).some((w) => w.length > 1 && t.toLowerCase().includes(w))) out.push(fill(L.link, { req: o.requirement.slice(0, 40) }));
  return out.length ? out : [L.good];
}

const ESSAY = {
  ko: {
    under: '{n}자예요. 제한 {limit}자의 70%({min}자)는 채워 주세요.', over: '{n}자로 제한 {limit}자를 넘었어요. {cut}자를 줄이세요.', ok: '{n}자 / {limit}자',
    cliche: '흔한 표현이 많아요({w}). 비슷비슷한 자소서는 AI가 쓴 글로 보이기 쉬워요: 내 경험의 이름·숫자·장면으로 바꿔 보세요.',
    aiQ: 'AI 활용 문항이에요: ① 어떤 문제였는지 ② AI를 어떻게 썼는지 ③ 내가 판단·조정한 것 ④ 내 기여와 결과를 모두 써 주세요. 빠진 것: {miss}',
    aiMiss: { problem: '문제', judge: '내 판단·조정', contrib: '내 기여' },
  },
  en: {
    under: '{n} characters. Fill at least 70% of the {limit} limit ({min}).', over: '{n} characters, over the {limit} limit. Cut {cut}.', ok: '{n} / {limit} characters',
    cliche: 'Many stock phrases ({w}). Essays that sound alike read as AI-written: swap them for names, numbers and scenes from your own experience.',
    aiQ: 'This is an AI-use question: cover ① the problem ② how you used AI ③ what you decided or adjusted ④ your own contribution and result. Missing: {miss}',
    aiMiss: { problem: 'the problem', judge: 'your decisions', contrib: 'your contribution' },
  },
};
/** AI가 쓴 자소서에 흔한 상투 표현 (2025년 자소서 64%가 생성형 AI로 쓴 것으로 추정되며, 기업은 이를 걸러 낸다) */
export const CLICHES_KO = ['끊임없이', '시너지', '열정', '최선을 다하', '귀사', '인재가 되겠', '다양한 경험을 통해', '소통의 중요성', '성장할 수 있었', '배울 수 있었', '밑거름', '역량을 키울 수', '한 걸음 더'];
export const CLICHES_EN = ['passionate', 'synergy', 'fast-paced', 'team player', 'go-getter', 'think outside the box', 'proven track record', 'leverage my skills'];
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
  const out = [len, ...rest];
  const low = text.toLowerCase();
  const hits = (o.locale === 'en' ? CLICHES_EN : CLICHES_KO).filter((w) => low.includes(w.toLowerCase()));
  if (hits.length >= 2) out.push(fill(L.cliche, { w: hits.slice(0, 4).join(', ') }));
  // AI 활용 문항 (KT 2026 자소서 3문항 중 1개, SK하이닉스 경험기술서): 문제·AI 사용·내 판단·내 기여를 다 봐야 한다
  if (o.question && AI_TOOL.test(o.question)) {
    const miss: string[] = [];
    if (!/(문제|불편|느리|느렸|오류|어려|과제|problem|issue)/iu.test(text)) miss.push(L.aiMiss.problem);
    if (!AI_JUDGE.test(text)) miss.push(L.aiMiss.judge);
    if (!/(기여|제가 맡|직접|제 몫|담당|my part|I built|I wrote|contribut)/iu.test(text)) miss.push(L.aiMiss.contrib);
    if (miss.length) out.push(fill(L.aiQ, { miss: miss.join(', ') }));
  }
  return out;
}
