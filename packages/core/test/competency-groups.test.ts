import { ALL_SEEDS, COMPETENCY_GROUPS, competencyGroup, groupScores } from '../src/career/competencies';

describe('역량 갈래 6개 (육각형 그래프 · 같은 갈래는 같은 색)', () => {
  it('면접 기본기 기준 6갈래이고, 모든 기본 역량이 어느 한 갈래에 들어간다', () => {
    expect(COMPETENCY_GROUPS.map((g) => g.key)).toEqual(['dev', 'data', 'cs', 'infra', 'collab', 'solve']);
    for (const s of ALL_SEEDS) expect(COMPETENCY_GROUPS.map((g) => g.key)).toContain(competencyGroup(s.key, s.kind));
    expect(competencyGroup('linux_network', 'job')).toBe('cs');
    expect(competencyGroup('sql', 'job')).toBe('data');
    expect(competencyGroup('interpersonal', 'common')).toBe('collab');
  });
  it('공고에서 새로 생긴 역량은 종류로 정한다 (직무 → 개발, 공통 → 문제해결)', () => {
    expect(competencyGroup('c_abc123', 'job')).toBe('dev');
    expect(competencyGroup('c_xyz', 'common')).toBe('solve');
  });
  it('갈래 점수: 따질 역량 중 내 경험이 있는 비율(%), 따질 역량이 없으면 null', () => {
    const nodes = [
      { id: 'sql', kind: 'job' as const, have: true, counted: true },
      { id: 'ai_data', kind: 'job' as const, have: false, counted: true },
      { id: 'numeracy', kind: 'common' as const, have: true, counted: false },
      { id: 'git', kind: 'job' as const, have: true, counted: true },
    ];
    const s = groupScores(nodes);
    expect(s.data).toEqual({ have: 1, total: 2, pct: 50 });
    expect(s.infra).toEqual({ have: 1, total: 1, pct: 100 });
    expect(s.cs).toEqual({ have: 0, total: 0, pct: null });
  });
});
