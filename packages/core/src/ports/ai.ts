import type { AiProvider, Locale } from '../domain/types';

/** AI 모델은 바꾸기 쉬워야 한다: 요약·분류에 쓰는 LLM 포트 */
export interface LanguageModelRequest {
  purpose: 'classify' | 'answer';
  system: string;
  prompt: string;
  maxOutputTokens: number;
  locale: Locale;
  /** 출력이 JSON이어야 하면 true. 검증은 core가 한다 */
  json: boolean;
}
export interface LanguageModelResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  neurons: number;
  model: string;
  provider: AiProvider;
}
export interface LanguageModel {
  readonly provider: AiProvider;
  complete(req: LanguageModelRequest): Promise<LanguageModelResult>;
}

/** 임베딩 포트. space가 다르면 같은 인덱스에 섞지 않는다 */
export interface Embedder {
  readonly space: { model: string; dimensions: number };
  /** 문서는 제목을 함께 주면 모델 접두사(title: … | text: …)에 쓴다 */
  embed(texts: string[], purpose: 'query' | 'document', opts?: { titles?: string[] }): Promise<{ vectors: Float32Array[]; neurons: number; inputTokens?: number }>;
}
