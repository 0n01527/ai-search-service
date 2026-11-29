import type { Role } from '../domain/types';
import { LIMITS } from './limits';
import type { Limits } from './limits';

export type QuotaError =
  | { code: 'FILE_TOO_LARGE'; params: { limit: number } }
  | { code: 'STORAGE_QUOTA_EXCEEDED'; params: { limit: number; used: number } }
  | { code: 'DAILY_UPLOAD_LIMIT'; params: { limit: number } }
  | { code: 'VECTOR_QUOTA_EXCEEDED'; params: { limit: number } }
  | { code: 'TOO_MANY_CHUNKS'; params: { limit: number } };

export type Degradation = 'normal' | 'no-llm' | 'keyword-only';

export interface QuotaPolicy {
  checkUpload(a: { role: Role; usedBytes: number; size: number; uploadsToday: number; storeOriginal: boolean }): QuotaError | null;
  checkChunks(n: number): QuotaError | null;
  /** 넣을 수 있는 벡터 수 (0이면 키워드만) */
  vectorAllowance(a: { role: Role; used: number; wanted: number }): number;
  degradation(serviceNeuronsToday: number): Degradation;
  /** LLM 호출 가능 여부: 이유 코드로 돌려준다 */
  canUseLlm(a: { role: Role; serviceNeuronsToday: number; estimatedNeurons: number; memberCallsToday: number }): { ok: true } | { ok: false; reason: 'SERVICE_BUDGET' | 'MEMBER_DAILY_LIMIT' };
  canEmbed(a: { serviceNeuronsToday: number; estimatedNeurons: number }): boolean;
}

export function createQuotaPolicy(limits: Limits = LIMITS): QuotaPolicy {
  return {
    checkUpload({ role, usedBytes, size, uploadsToday, storeOriginal }) {
      if (storeOriginal && size > limits.fileMaxBytes) return { code: 'FILE_TOO_LARGE', params: { limit: limits.fileMaxBytes } };
      if (uploadsToday >= limits.uploadsPerDay) return { code: 'DAILY_UPLOAD_LIMIT', params: { limit: limits.uploadsPerDay } };
      const cap = limits.storageBytes[role];
      if (storeOriginal && usedBytes + size > cap) return { code: 'STORAGE_QUOTA_EXCEEDED', params: { limit: cap, used: usedBytes } };
      return null;
    },
    checkChunks(n) {
      return n > limits.chunksPerRequest ? { code: 'TOO_MANY_CHUNKS', params: { limit: limits.chunksPerRequest } } : null;
    },
    vectorAllowance({ role, used, wanted }) {
      return Math.max(0, Math.min(wanted, limits.vectorsPerItem, limits.vectors[role] - used));
    },
    degradation(n) {
      if (n >= limits.neuronBudget) return 'keyword-only';
      if (n >= limits.llmNeuronCeiling) return 'no-llm';
      return 'normal';
    },
    canUseLlm({ role, serviceNeuronsToday, estimatedNeurons, memberCallsToday }) {
      if (serviceNeuronsToday + estimatedNeurons > limits.llmNeuronCeiling) return { ok: false, reason: 'SERVICE_BUDGET' };
      if (role === 'member' && memberCallsToday >= limits.memberAiCallsPerDay) return { ok: false, reason: 'MEMBER_DAILY_LIMIT' };
      return { ok: true };
    },
    canEmbed({ serviceNeuronsToday, estimatedNeurons }) {
      return serviceNeuronsToday < limits.neuronBudget && serviceNeuronsToday + estimatedNeurons <= limits.neuronBudget;
    },
  };
}
