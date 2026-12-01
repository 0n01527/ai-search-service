/**
 * 코딩 테스트 준비 (2026-12): 대부분의 개발 신입 전형에 코딩 테스트가 있고, 시험장에서는 AI를 못 쓴다.
 * 그래서 "몇 문제 풀었나"보다 유형별로 혼자 풀 수 있는지, 해설을 본 문제를 다시 풀었는지를 본다.
 * 기록은 내가 적는다 (외부 사이트 계정을 읽지 않는다).
 */
export type CodingType = 'impl' | 'string' | 'sort' | 'binary' | 'hash' | 'stack' | 'greedy' | 'bfs' | 'dfs' | 'dp' | 'shortest' | 'tree' | 'sql';
export const CODING_TYPES: { key: CodingType; ko: string; en: string; core: boolean }[] = [
  { key: 'impl', ko: '구현·시뮬레이션', en: 'Implementation', core: true },
  { key: 'string', ko: '문자열', en: 'Strings', core: true },
  { key: 'sort', ko: '정렬', en: 'Sorting', core: true },
  { key: 'hash', ko: '해시', en: 'Hashing', core: true },
  { key: 'stack', ko: '스택·큐', en: 'Stacks & queues', core: true },
  { key: 'greedy', ko: '그리디', en: 'Greedy', core: true },
  { key: 'bfs', ko: 'BFS', en: 'BFS', core: true },
  { key: 'dfs', ko: 'DFS·백트래킹', en: 'DFS & backtracking', core: true },
  { key: 'binary', ko: '이분 탐색', en: 'Binary search', core: true },
  { key: 'dp', ko: '동적 계획법', en: 'Dynamic programming', core: true },
  { key: 'shortest', ko: '최단 경로', en: 'Shortest paths', core: false },
  { key: 'tree', ko: '트리·그래프', en: 'Trees & graphs', core: false },
  { key: 'sql', ko: 'SQL', en: 'SQL', core: false },
];
export type CodingResult = 'solo' | 'hint' | 'failed';
export interface CodingLog {
  id: string;
  title: string;
  url?: string;
  type: CodingType;
  result: CodingResult;
  minutes: number;
  /** AI 도움 없이 풀었나 (시험장 조건) */
  noAi: boolean;
  /** 복기: 핵심 아이디어, 막힌 곳 */
  note: string;
  at: number;
  /** 다시 풀어서 혼자 풀었으면 그 시각 */
  redoneAt?: number;
}

const DAY = 86_400_000;
export interface CodingSummary {
  total: number;
  week: number;
  soloRate: number | null;
  noAiRate: number | null;
  byType: { key: CodingType; solved: number; solo: number; total: number }[];
  /** 기본 유형 중 약한 것 (적게 풀었거나 혼자 푼 비율이 낮은 순) */
  weak: CodingType[];
  /** 해설을 보거나 못 푼 문제: 3일이 지나면 다시 풀 차례 */
  due: CodingLog[];
  /** 연속으로 푼 날 */
  streak: number;
}

const day = (ms: number) => Math.floor((ms + 9 * 3_600_000) / DAY); // 한국 날짜 기준

export function summarizeCoding(logs: CodingLog[], now: number): CodingSummary {
  const total = logs.length;
  const week = logs.filter((l) => now - l.at < 7 * DAY).length;
  const solo = logs.filter((l) => l.result === 'solo').length;
  const byType = CODING_TYPES.map((t) => {
    const mine = logs.filter((l) => l.type === t.key);
    return { key: t.key, total: mine.length, solved: mine.filter((l) => l.result !== 'failed').length, solo: mine.filter((l) => l.result === 'solo' || l.redoneAt).length };
  });
  const weak = byType.filter((b) => CODING_TYPES.find((t) => t.key === b.key)!.core)
    .map((b) => ({ key: b.key, score: b.solo * 2 + b.solved - (b.total - b.solo) }))
    .sort((x, y) => x.score - y.score).slice(0, 3).map((x) => x.key);
  const due = logs.filter((l) => l.result !== 'solo' && !l.redoneAt && now - l.at >= 3 * DAY).sort((x, y) => x.at - y.at);
  const days = new Set(logs.map((l) => day(l.at)));
  // 오늘 아직 안 풀었어도 어제까지 이어졌으면 끊기지 않은 것으로 본다
  let d = days.has(day(now)) ? day(now) : day(now) - 1;
  let streak = 0;
  while (days.has(d)) { streak++; d--; }
  return { total, week, soloRate: total ? solo / total : null, noAiRate: total ? logs.filter((l) => l.noAi).length / total : null, byType, weak, due, streak };
}

/** 전형에 코딩 테스트가 있는 공고인지 (전형·하는 일·요구 문장에서) */
export const CODING_STAGE = /(코딩\s*테스트|코테|알고리즘\s*(테스트|시험)|온라인\s*코딩|coding\s*test|online\s*assessment|programmers|프로그래머스|백준)/iu;
export function hasCodingTest(p: { stages: string[]; duties?: string[] }): boolean {
  return [...p.stages, ...(p.duties ?? [])].some((s) => CODING_STAGE.test(s));
}

/** 오늘 풀 만한 것: 다시 풀 차례가 먼저, 없으면 약한 유형 */
export function nextCodingPick(s: CodingSummary): { kind: 'redo'; log: CodingLog } | { kind: 'type'; type: CodingType } | null {
  if (s.due.length) return { kind: 'redo', log: s.due[0]! };
  return s.weak.length ? { kind: 'type', type: s.weak[0]! } : null;
}
