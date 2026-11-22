import type { Layout, Locator } from '../domain/types';

/** 추출된 문서: Markdown으로 정규화한 본문과 위치가 붙은 단락 */
export interface ExtractedDoc {
  title: string;
  markdown: string;
  blocks: { text: string; locator: Locator }[];
  needsOcr?: boolean;
}
export interface TextExtractor {
  canExtract(fileName: string, mime: string): boolean;
  extract(data: Uint8Array, fileName: string, mime: string): Promise<ExtractedDoc>;
}
export interface OcrEngine {
  recognize(image: Uint8Array, mime: string, langs: string[]): Promise<{ text: string; confidence: number }>;
}
export interface PageFetcher {
  fetchPage(url: string): Promise<{ finalUrl: string; title: string; text: string; html: string; mime: string }>;
}
export interface LayoutEngine {
  layout(vectors: Float32Array[], previous: (Layout | null)[]): Promise<Layout[]>;
}
export interface RunnerPresence {
  heartbeat(runnerId: string, at: number): Promise<void>;
  isOnline(now: number): Promise<boolean>;
}
