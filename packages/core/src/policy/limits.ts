import type { Role } from '../domain/types';

/** 무료 한도에서 거꾸로 계산한 서비스 한도 (13장). 숫자는 한곳에만 둔다 */
export const LIMITS = {
  fileMaxBytes: 25 * 1024 * 1024,
  storageBytes: { owner: 600 * 1024 * 1024, member: 20 * 1024 * 1024 } satisfies Record<Role, number>,
  vectors: { owner: 12_000, member: 300 } satisfies Record<Role, number>,
  vectorsPerItem: 40,
  chunksPerRequest: 200,
  /** 하루 올리기 (서비스 전체). KV 쓰기 1,000회와 D1 쓰기 10만 행(보통 항목 ~140행, Day 58 리허설)에서 거꾸로 */
  uploadsPerDay: 600,
  /** 서비스 전체 하루 뉴런 예산 (무료 1만의 90%) */
  neuronBudget: 9_000,
  /** LLM은 여기까지만 쓰고 나머지는 임베딩 몫으로 남긴다 */
  llmNeuronCeiling: 8_000,
  /** 회원 1인 하루 AI 호출(분류+답변) */
  memberAiCallsPerDay: 30,
  answerChunks: 8,
  answerInputTokens: 3_000,
  classifyInputTokens: 2_000,
  outputTokens: 400,
  jobAttempts: 3,
  leaseMs: 120_000,
  inviteTtlMs: 7 * 86_400_000,
  sessionTtlMs: 30 * 86_400_000,
  trashTtlMs: 30 * 86_400_000,
  categoryDepth: 2,
  categoryNameMax: 30,
} as const;
export type Limits = typeof LIMITS;

/** 모델별 뉴런 단가 (백만 토큰당) */
export const NEURON_RATES: Record<string, { input: number; output: number }> = {
  '@cf/google/embeddinggemma-2': { input: 154.5, output: 0 },
  '@cf/google/embeddinggemma-300m': { input: 154, output: 0 },
  embeddinggemma: { input: 154, output: 0 },
  '@cf/qwen/qwen3-30b-a3b-fp8': { input: 4_625, output: 30_475 },
};

export function estimateNeurons(model: string, inputTokens: number, outputTokens: number): number {
  const rate = NEURON_RATES[model] ?? Object.entries(NEURON_RATES).find(([k]) => model.includes(k))?.[1];
  if (!rate) return 0;
  return (inputTokens * rate.input + outputTokens * rate.output) / 1_000_000;
}

/** 토큰 수 어림: 영문 약 4자, 한글 약 1.3자에 1토큰 */
export function estimateTokens(s: string): number {
  let ascii = 0, other = 0;
  for (const ch of s) {
    if (ch.charCodeAt(0) < 128) ascii++;
    else other++;
  }
  return Math.ceil(ascii / 4 + other / 1.3);
}

/** 토큰 상한에 맞춰 자른다 */
export function truncateToTokens(s: string, maxTokens: number): string {
  if (estimateTokens(s) <= maxTokens) return s;
  let lo = 0, hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (estimateTokens(s.slice(0, mid)) <= maxTokens) lo = mid; else hi = mid - 1;
  }
  return s.slice(0, lo);
}
