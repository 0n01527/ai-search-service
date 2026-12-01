import { describe, expect, it } from 'vitest';
import { briefFromMeta, parsePostingRules } from '../src/career/posting';

describe('하게 될 일 단서', () => {
  it('하는 일 칸이 없으면 직무 분야·근무지 줄을 쓴다', () => {
    expect(briefFromMeta('기업명: 가나\n직무(NCS): 정보통신, 사업관리\n근무지: 서울특별시')).toEqual(['직무 분야: 정보통신, 사업관리', '근무지: 서울특별시']);
    expect(briefFromMeta('아무 것도 없음')).toEqual([]);
  });
  it('하는 일 칸이 있으면 그것만', () => {
    const lines = ['누리소프트 백엔드 개발자 채용', '담당 업무', '- API 개발', '근무지: 천안', '자격 요건', '- Java 가능자'];
    const p = parsePostingRules(lines.map((text, i) => ({ id: `c${i}` as never, text })), { title: 't', today: '2026-12-01' });
    expect(p.duties).toEqual(['API 개발']);
  });
});

import { readiness } from '../src/career/gap';
describe('준비도에서 지원 조건은 뺀다', () => {
  it('학력·자격증 같은 조건 항목은 점수에 들어가지 않는다', () => {
    const r = readiness([{ id: 'a', kind: 'must', text: '학력 무관, 고등학교 졸업 이상' }, { id: 'b', kind: 'must', text: 'SQL 가능자' }], [{ requirementId: 'b', verdict: 'met' }]);
    expect(r.score).toBe(1);
    expect(r.must.total).toBe(1);
  });
});

import { liveExperiences } from '../src/career/live';
import { isCondition } from '../src/career/gap';
describe('휴지통에 든 자료의 경험 카드는 쓰지 않는다', () => {
  it('자료가 휴지통이거나 없으면 빼고, 직접 만든 카드는 둔다', async () => {
    const e = (id: string, itemId: string | null) => ({ id, itemId }) as never;
    const d = {
      career: { listExperiences: async () => [e('a', 'live'), e('b', 'trash'), e('c', null), e('d', 'gone')] },
      items: { get: async (_u: unknown, id: string) => (id === 'live' ? { trashedAt: null } : id === 'trash' ? { trashedAt: 1 } : null) as never },
    };
    expect((await liveExperiences(d as never, 'u' as never)).map((x) => x.id)).toEqual(['a', 'c']);
  });
});
describe('지원 조건', () => {
  it.each(['임용일 기준 만 34세 이하 청년', '임용 예정일부터 근무 가능', '직무 관련 학과 전공', '공단 인사규정 결격사유에 해당하지 않음', '무대음향 관련 근무 경력 1년 이상', '무대음향 3급 이상 자격 보유'])('%s → 조건', (t) => expect(isCondition(t)).toBe(true));
  it.each(['SQL 가능자', 'Python 데이터 분석 경험', '협업 도구 사용 경험'])('%s → 경험으로 채움', (t) => expect(isCondition(t)).toBe(false));
});

describe('제목에서 연도 빼기', () => {
  it('"2027년 제1차 신규직원" → "년"이 남지 않는다', () => {
    const p = parsePostingRules([{ id: 'c0' as never, text: '2027년 제1차 신규직원 제한경쟁 채용' }], { title: 't', today: '2026-12-01' });
    expect(p.role.startsWith('년')).toBe(false);
    expect(p.role).toContain('제1차 신규직원');
  });
});
