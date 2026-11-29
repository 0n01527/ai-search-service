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
/** 유튜브 (Day 55). 제목은 oEmbed(공식)로, 설명·자막은 비공식 경로라 없을 수 있다 */
export interface VideoInfo {
  title: string;
  author: string;
  description: string;
  lengthSec: number | null;
  /** 받은 자막 (없으면 null): 시작 시각(ms)과 글 */
  captions: { startMs: number; text: string }[] | null;
  captionLang: string | null;
}
export interface VideoFetcher {
  youtube(id: string, langs: string[]): Promise<VideoInfo>;
}
export interface LayoutEngine {
  layout(vectors: Float32Array[], previous: (Layout | null)[]): Promise<Layout[]>;
}
export interface RunnerPresence {
  heartbeat(runnerId: string, at: number): Promise<void>;
  isOnline(now: number): Promise<boolean>;
}
