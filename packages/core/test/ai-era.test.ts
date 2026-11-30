/**
 * 2026 채용 흐름 반영: 신입 공고가 줄고, 자소서·면접이 "AI를 도구로 써서 실제 문제를 어떻게 풀었고 무엇을 직접 판단했나"를 묻는다
 * (KT 2026 자소서의 AI 경험 문항, SK하이닉스 경험기술서, 개발 면접의 "AI 없이도 짤 수 있나요?"). AI가 쓴 듯한 평준화된 자소서는 걸러진다.
 */
import type { Experience, Requirement } from '../src/career/types';
import { competencyGroup, tagCompetencies } from '../src/career/competencies';
import { interviewQuestionsRules, reviewAnswerRules, reviewEssayRules } from '../src/career/interview';
import { drillNext } from '../src/career/drill';

const exp = (id: string, title: string, competencyIds: string[]): Experience => ({
  id, userId: 'u' as never, itemId: null, ord: 0, title, period: '', role: '', star: { s: '', t: '', a: '', r: '' },
  skills: [], competencyIds, evidence: [], userEdited: {}, by: 'rules', createdAt: 0, updatedAt: 0,
} as unknown as Experience);
const req = (id: string, text: string, competencyId: string | null): Requirement => ({ id, postingId: 'p', ord: 0, text, kind: 'must', competencyId, chunkId: 'c' as never, quote: text } as unknown as Requirement);

describe('AI 활용 역량', () => {
  it('공고의 AI 코딩 도구 요구를 "AI 도구 활용" 역량으로 묶고, 갈래는 데이터·AI', () => {
    expect(tagCompetencies('Copilot·Claude 등 AI 코딩 도구를 활용해 개발해 본 분 우대')).toContain('ai_tools');
    expect(tagCompetencies('바이브 코딩으로 서비스를 만들어 봤다')).toContain('ai_tools');
    expect(competencyGroup('ai_tools', 'job')).toBe('data');
  });
});

describe('면접 예상 질문: AI 시대 질문', () => {
  const base = { reqs: [req('r1', 'SQL 기본 문법', 'sql')], verdicts: new Map(), company: '누리소프트', role: '백엔드', locale: 'ko' as const };
  it('언제나 "AI가 틀렸던 순간을 어떻게 알아챘나" 질문이 들어가고, AI 경험 카드가 없으면 "AI 없이" 기본기 질문', () => {
    const qs = interviewQuestionsRules({ ...base, exps: new Map() });
    expect(qs.some((q) => /AI가 틀린 답/u.test(q.text))).toBe(true);
    expect(qs.some((q) => /AI 없이/u.test(q.text))).toBe(true);
    expect(qs.length).toBeLessThanOrEqual(10);
  });
  it('AI를 쓴 경험 카드가 있으면 그 카드로 "AI가 한 일과 내가 판단한 일"을 묻는다', () => {
    const e = exp('e1', '학과 축제 주문 웹앱', ['javascript', 'ai_tools']);
    const qs = interviewQuestionsRules({ ...base, exps: new Map([[e.id, e]]) });
    const q = qs.find((x) => x.text.includes('학과 축제 주문 웹앱') && /AI가 한 일/u.test(x.text));
    expect(q?.source.experienceId).toBe('e1');
  });
});

describe('답변·자소서 점검', () => {
  it('AI를 썼다고만 하고 내가 판단·검증한 게 없으면 짚는다', () => {
    const bad = reviewAnswerRules('프로젝트 때 주문 조회가 느렸습니다. 저는 ChatGPT에게 물어봐서 받은 코드를 적용했고 결과적으로 빨라졌습니다.', { locale: 'ko' });
    expect(bad.some((x) => /AI가 한 일과 내가 판단·검증한 일/u.test(x))).toBe(true);
    const good = reviewAnswerRules('프로젝트 때 주문 조회가 느렸습니다. 저는 Claude가 준 쿼리를 실행 계획으로 검증해 틀린 인덱스를 직접 고쳤고, 결과적으로 3초에서 0.4초로 줄었습니다.', { locale: 'ko' });
    expect(good.some((x) => /AI가 한 일과 내가 판단·검증한 일/u.test(x))).toBe(false);
  });
  it('자소서: AI가 쓴 듯한 흔한 표현이 많으면 내 경험의 이름·숫자로 바꾸라고 한다', () => {
    const fb = reviewEssayRules('저는 끊임없이 노력하며 다양한 경험을 통해 성장할 수 있었습니다. 팀원들과 시너지를 내며 소통의 중요성을 배울 수 있었습니다. 귀사에 기여하는 인재가 되겠습니다.', { locale: 'ko', limit: 300 });
    expect(fb.some((x) => /흔한 표현/u.test(x) && x.includes('시너지'))).toBe(true);
  });
  it('자소서: AI 활용 문항이면 문제·AI 활용·내 판단·내 기여를 다 썼는지 본다', () => {
    const fb = reviewEssayRules('수업 과제 때 ChatGPT로 코드를 만들어 제출했습니다. 저는 결과적으로 A를 받았습니다.', { locale: 'ko', limit: 500, question: 'AI를 활용해 문제를 해결한 경험과 본인의 기여를 쓰세요' });
    expect(fb.some((x) => /AI 활용 문항/u.test(x))).toBe(true);
  });
});

describe('꼬리질문: AI를 썼다고 하면 내가 고친 것을 판다', () => {
  it('답에 AI 도구가 나오면 다음 질문은 AI가 틀렸던 순간', () => {
    const s = drillNext([{ q: '가장 어려웠던 문제는?', a: '저는 Claude로 주문 API를 만들었고 조회가 3초에서 0.4초로 줄었습니다.' }], 'ko');
    expect(s.next).toMatch(/AI가 해 준 부분과 직접 판단/u);
  });
});
