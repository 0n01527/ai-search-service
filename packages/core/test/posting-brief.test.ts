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
