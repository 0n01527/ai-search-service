import type { Locale } from '../domain/types';
import type { Hasher } from '../ports/system';

/** 질문 + 근거 조각 + 언어 + 모델이 같으면 같은 답이다 */
export function answerCacheMaterial(a: { question: string; chunkIds: string[]; locale: Locale; model: string }): string {
  const q = a.question.normalize('NFKC').toLowerCase().replace(/[\s?？!.]+/gu, ' ').trim();
  return JSON.stringify([q, [...a.chunkIds].sort(), a.locale, a.model]);
}
export async function answerCacheKey(hasher: Hasher, a: Parameters<typeof answerCacheMaterial>[0]): Promise<string> {
  return `ans:${await hasher.sha256Hex(answerCacheMaterial(a))}`;
}
