import type { Role } from '../domain/types';

/**
 * AI 경로 고르기 (D-25·26):
 * - 소유자 분류: 러너(claude -p)만. 꺼져 있으면 기다린다.
 * - 소유자 답변: 러너, 꺼져 있으면 Workers AI가 대신한다 (사람이 기다리므로).
 * - 회원: Workers AI.
 * - AI 끄기 설정이나 예산 소진: 규칙 기반 (답변은 불가).
 */
export type AiRoute =
  | { route: 'runner' }
  | { route: 'workers-ai' }
  | { route: 'wait'; reason: 'RUNNER_OFFLINE' }
  | { route: 'rules'; reason: 'AI_DISABLED' | 'SERVICE_BUDGET' | 'MEMBER_DAILY_LIMIT'; retryTomorrow: boolean }
  | { route: 'none'; reason: 'AI_DISABLED' | 'SERVICE_BUDGET' | 'MEMBER_DAILY_LIMIT' };

export type AiMode = 'auto' | 'workers-ai' | 'off';

export interface RoutingInput {
  purpose: 'classify' | 'answer';
  role: Role;
  runnerOnline: boolean;
  aiEnabled: boolean;
  /** 사용자가 고른 처리 방식: auto(소유자=구독 러너, 회원=Workers AI), workers-ai, off */
  mode?: AiMode;
  /** QuotaPolicy.canUseLlm 결과 (Workers AI 경로일 때만 본다) */
  llmAllowed: { ok: true } | { ok: false; reason: 'SERVICE_BUDGET' | 'MEMBER_DAILY_LIMIT' };
}

export function routeAi(i: RoutingInput): AiRoute {
  const blocked = (reason: 'AI_DISABLED' | 'SERVICE_BUDGET' | 'MEMBER_DAILY_LIMIT', retryTomorrow: boolean): AiRoute =>
    i.purpose === 'classify' ? { route: 'rules', reason, retryTomorrow } : { route: 'none', reason };
  if (!i.aiEnabled || i.mode === 'off') return blocked('AI_DISABLED', false);
  if (i.role === 'owner' && i.mode !== 'workers-ai') {
    if (i.runnerOnline) return { route: 'runner' };
    if (i.purpose === 'classify') return { route: 'wait', reason: 'RUNNER_OFFLINE' };
  }
  if (!i.llmAllowed.ok) return blocked(i.llmAllowed.reason, true);
  return { route: 'workers-ai' };
}
