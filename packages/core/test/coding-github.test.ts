import { describe, expect, it } from 'vitest';
import { asChunkId, asItemId, asUserId, analyzeRepo, hasCodingTest, nextCodingPick, repoToExperience, repoVsPosting, summarizeCoding } from '../src';
import type { CodingLog, GithubRepoDetail, Requirement } from '../src';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 1, 3);
const log = (p: Partial<CodingLog>): CodingLog => ({ id: Math.random().toString(36), title: '문제', type: 'impl', result: 'solo', minutes: 20, noAi: true, note: '', at: NOW, ...p });

describe('코딩 테스트 기록', () => {
  it('유형별 수, 혼자 푼 비율, AI 없이 푼 비율', () => {
    const s = summarizeCoding([log({ type: 'bfs' }), log({ type: 'bfs', result: 'hint', noAi: false }), log({ type: 'dp', result: 'failed' })], NOW);
    expect(s.total).toBe(3);
    expect(s.soloRate).toBeCloseTo(1 / 3);
    expect(s.noAiRate).toBeCloseTo(2 / 3);
    expect(s.byType.find((b) => b.key === 'bfs')).toMatchObject({ total: 2, solved: 2, solo: 1 });
    expect(s.byType.find((b) => b.key === 'dp')).toMatchObject({ total: 1, solved: 0, solo: 0 });
  });
  it('약한 유형은 기본 유형 중 못 푼 것부터, 다시 풀 문제는 3일 뒤', () => {
    const s = summarizeCoding([log({ type: 'dp', result: 'failed', at: NOW - 4 * DAY }), log({ type: 'impl' }), log({ type: 'greedy', result: 'hint', at: NOW - DAY })], NOW);
    expect(s.weak[0]).toBe('dp');
    expect(s.due.map((l) => l.type)).toEqual(['dp']);
    expect(nextCodingPick(s)).toMatchObject({ kind: 'redo' });
    const redone = summarizeCoding([log({ type: 'dp', result: 'failed', at: NOW - 4 * DAY, redoneAt: NOW })], NOW);
    expect(redone.due).toEqual([]);
    expect(redone.byType.find((b) => b.key === 'dp')!.solo).toBe(1);
    expect(nextCodingPick(summarizeCoding([], NOW))).toMatchObject({ kind: 'type' });
  });
  it('연속으로 푼 날: 오늘 아직 안 풀었어도 어제까지 이어지면 센다', () => {
    expect(summarizeCoding([log({ at: NOW - DAY }), log({ at: NOW - 2 * DAY })], NOW).streak).toBe(2);
    expect(summarizeCoding([log({ at: NOW }), log({ at: NOW - DAY }), log({ at: NOW - 3 * DAY })], NOW).streak).toBe(2);
    expect(summarizeCoding([log({ at: NOW - 3 * DAY })], NOW).streak).toBe(0);
  });
  it('전형에 코딩 테스트가 있는 공고', () => {
    expect(hasCodingTest({ stages: ['서류 전형', '온라인 코딩테스트', '면접'] })).toBe(true);
    expect(hasCodingTest({ stages: ['서류', '면접'], duties: ['프로그래머스 과제'] })).toBe(true);
    expect(hasCodingTest({ stages: ['서류', '면접'] })).toBe(false);
  });
});

const repo = (p: Partial<GithubRepoDetail> = {}): GithubRepoDetail => ({
  name: 'cafe-order', fullName: 'me/cafe-order', description: '카페 주문·재고 관리 웹 서비스', language: 'Java', stars: 1, fork: false,
  pushedAt: new Date(NOW - 10 * DAY).toISOString(), htmlUrl: 'https://github.com/me/cafe-order', topics: ['spring'], homepage: null,
  readme: `# 카페 주문\n엑셀로 관리하던 주문을 웹으로 옮긴 팀 프로젝트입니다. 주문 누락을 줄이는 것이 목표였습니다.\n\n## 기술 스택\nJava, Spring Boot, MySQL, Docker\n\n## 주요 기능\n- 주문 등록과 조회\n- 재고 자동 차감\n- 매출 통계\n\n## 실행 방법\ndocker compose up\n\n![화면](docs/screen.png)\n\n## 트러블슈팅\n조회가 3초 걸리던 문제를 인덱스로 0.4초까지 줄였습니다. ${'설명 '.repeat(40)}`,
  languages: { Java: 9000, HTML: 1000 },
  commits: Array.from({ length: 24 }, (_, i) => ({ message: i % 6 === 0 ? 'fix' : `주문 조회 API ${i}번째 개선`, date: '2026-11-01' })),
  files: ['README.md', 'src', 'src/test', 'build.gradle', '.github/workflows/ci.yml'],
  ...p,
});

describe('GitHub 포트폴리오 분석', () => {
  it('잘 정리된 저장소는 점검을 다 통과하고 역량·기술을 뽑는다', () => {
    const a = analyzeRepo(repo(), NOW);
    expect(a.checks.filter((c) => !c.ok).map((c) => c.id)).toEqual([]);
    expect(a.score).toBe(100);
    expect(a.competencies).toEqual(expect.arrayContaining(['java', 'sql']));
    expect(a.languages[0]).toEqual({ name: 'Java', pct: 90 });
  });
  it('빈 README·포크·오래된 저장소·애매한 커밋은 짚는다', () => {
    const a = analyzeRepo(repo({ readme: '# x', fork: true, description: '', pushedAt: '2024-01-01T00:00:00Z', commits: [{ message: 'update', date: '' }, { message: 'fix', date: '' }], files: ['main.py'] }), NOW);
    const bad = a.checks.filter((c) => !c.ok).map((c) => c.id);
    expect(bad).toEqual(expect.arrayContaining(['readme', 'run', 'visual', 'story', 'tests', 'ci', 'commits', 'messages', 'recent', 'description', 'own']));
    expect(a.score).toBeLessThan(20);
  });
  it('공고 요구와 비교: 보여 줄 수 있는 요구 / 안 보이는 요구 (기술 요구만)', () => {
    const r = (text: string, competencyId: string | null) => ({ id: text, userId: asUserId('u'), postingId: asItemId('p'), ord: 0, text, kind: 'must', competencyId, chunkId: asChunkId('c'), quote: text }) as Requirement;
    const cmp = repoVsPosting(analyzeRepo(repo(), NOW), [r('Java 또는 Python 웹 API', 'java'), r('iOS 앱 개발 경험', 'mobile'), r('성실함', null)]);
    expect(cmp.shown.map((x) => x.text)).toEqual(['Java 또는 Python 웹 API']);
    expect(cmp.hidden.map((x) => x.text)).toEqual(['iOS 앱 개발 경험']);
  });
  it('경험 카드 초안: 설명 → 상황, 기능 목록 → 행동, 결과는 비워 둔다', () => {
    const x = repoToExperience(repo(), analyzeRepo(repo(), NOW), 'ko');
    expect(x).toMatchObject({ title: 'cafe-order', star: { s: '카페 주문·재고 관리 웹 서비스', r: '' } });
    expect(x.star.a).toBe('주문 등록과 조회 / 재고 자동 차감 / 매출 통계');
    expect(x.skills).toContain('Java');
  });
});
