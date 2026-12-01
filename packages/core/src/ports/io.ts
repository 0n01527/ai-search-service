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
/** GitHub 공개 저장소 읽기 (2026-12 포트폴리오 분석). 공개 API만, 로그인·토큰 없이 */
export interface GithubRepoInfo {
  name: string;
  fullName: string;
  description: string;
  language: string | null;
  stars: number;
  fork: boolean;
  pushedAt: string;
  htmlUrl: string;
  topics: string[];
  homepage: string | null;
}
export interface GithubRepoDetail extends GithubRepoInfo {
  readme: string;
  /** 언어별 바이트 수 */
  languages: Record<string, number>;
  /** 최근 커밋 (최대 50개) */
  commits: { message: string; date: string }[];
  /** 맨 위 폴더의 파일·폴더 이름과 .github/workflows 안의 이름 ('.github/workflows/x.yml') */
  files: string[];
}
export interface GithubReader {
  repos(login: string): Promise<GithubRepoInfo[]>;
  repo(owner: string, name: string): Promise<GithubRepoDetail>;
}
/** GitHub 응답 오류: 없음, 요청 한도(비로그인 시간당 60회), 그 밖 */
export class GithubError extends Error {
  constructor(readonly code: 'github_not_found' | 'github_rate' | 'github_failed') { super(code); }
}
