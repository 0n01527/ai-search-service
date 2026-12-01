import { describe, expect, it } from 'vitest';
import { essayQuestionType, lintEssay, splitSentences } from '../src';

const kinds = (t: string, o: Parameters<typeof lintEssay>[1] = { locale: 'ko' }) => lintEssay(t, o).issues.map((i) => i.kind);

describe('자소서 문장 점검 (규칙, 0원)', () => {
  it('글자 수: 공백 포함·제외, 바이트(UTF-8 한글 3, 채용 사이트식 한글 2)', () => {
    const c = lintEssay('가나 다\nab', { locale: 'ko' }).counts;
    expect(c).toEqual({ withSpace: 7, noSpace: 5, bytesUtf8: 3 * 3 + 2 + 2, bytesKs: 3 * 2 + 2 + 2 });
  });
  it('문항 유형 7가지', () => {
    expect(essayQuestionType('당사에 지원한 동기와 입사 후 포부를 쓰시오')).toBe('motive');
    expect(essayQuestionType('입사 후 5년 계획')).toBe('future');
    expect(essayQuestionType('가장 큰 실패와 극복 과정')).toBe('failure');
    expect(essayQuestionType('팀 프로젝트에서 갈등을 해결한 경험')).toBe('collab');
    expect(essayQuestionType('성장 과정과 가치관')).toBe('growth');
    expect(essayQuestionType('직무 역량을 보여 줄 경험')).toBe('job');
    expect(essayQuestionType('생성형 AI를 활용해 문제를 해결한 경험')).toBe('ai');
    expect(essayQuestionType('자유롭게 쓰시오')).toBe('other');
  });
  it('문장 나누기: 마침표·줄바꿈', () => {
    expect(splitSentences('첫 문장입니다. 둘째 문장이다!\n셋째')).toEqual(['첫 문장입니다.', '둘째 문장이다!', '셋째']);
  });
  it('문체 혼용: 습니다체 사이의 "~다" 문장을 짚는다', () => {
    const r = lintEssay('저는 주문 API를 만들었습니다. 조회 속도를 줄였습니다. 팀과 함께 배포했다.', { locale: 'ko' });
    expect(r.issues.filter((i) => i.kind === 'tone').map((i) => i.quote)).toEqual(['팀과 함께 배포했다.']);
    expect(kinds('주문 API를 만들었습니다. 조회를 줄였습니다.')).not.toContain('tone');
  });
  it('긴 문장, 반복 단어, 상투어, 흐린 끝맺음', () => {
    const long = '데이터베이스 팀 프로젝트에서 카페 주문과 재고를 관리하는 웹 서비스를 만들면서 주문 조회가 느려지는 문제를 발견하고 원인을 찾기 위해 쿼리 실행 계획을 하나씩 확인한 끝에 인덱스를 추가해 해결했습니다.';
    expect(kinds(long)).toContain('long');
    const r = lintEssay('주문을 받았습니다. 주문이 늘었습니다. 주문을 정리했습니다. 끊임없이 열정을 다했습니다. 잘할 수 있을 것 같습니다.', { locale: 'ko' });
    expect(r.issues.find((i) => i.kind === 'repeat')).toMatchObject({ quote: '주문', detail: '3' });
    expect(r.issues.filter((i) => i.kind === 'cliche').map((i) => i.quote)).toEqual(['끊임없이, 열정']);
    expect(r.issues.filter((i) => i.kind === 'vague')).toHaveLength(1);
  });
  it("'저는' 반복: 저는·제가로 시작하는 문장이 3개 넘고 40% 넘으면", () => {
    expect(kinds('저는 A를 했습니다. 제가 B를 맡았습니다. 저는 C를 배웠습니다. 결과는 좋았습니다.')).toContain('self');
    expect(kinds('저는 A를 했습니다. B를 맡았습니다. C를 배웠습니다.')).not.toContain('self');
  });
  it('블라인드 채용: 켰을 때만 학교·가족·출신지·나이·성별·외모·종교를 짚는다', () => {
    const t = '호서대학교 컴퓨터공학부에서 공부했습니다. 아버지께서 공무원이셔서 관심이 생겼습니다. 충청남도 출신으로 지역에 기여하고 싶습니다. 25살에 처음 코딩을 했습니다.';
    expect(kinds(t)).not.toContain('blind');
    const b = lintEssay(t, { locale: 'ko', blind: true }).issues.filter((i) => i.kind === 'blind').map((i) => i.detail);
    expect(b).toEqual(['school', 'family', 'hometown', 'age']);
  });
  it('깨끗한 글은 짚을 것이 없다', () => {
    expect(kinds('카페 주문이 하루 30건씩 누락됐습니다. 주문 API를 만들고 날짜 인덱스를 걸어 조회를 3초에서 0.4초로 줄였습니다. 누락은 0건이 됐습니다.')).toEqual([]);
  });
  it('영어도 긴 문장·흐린 표현·I 반복', () => {
    const r = lintEssay('I built the API. I added an index. I think it helped. I measured it.', { locale: 'en' });
    expect(r.issues.map((i) => i.kind)).toEqual(expect.arrayContaining(['vague', 'self']));
  });
});
