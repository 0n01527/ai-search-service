import type { Locator } from '@dmi/core';

export interface ExtractBlock {
  text: string;
  locator: Locator;
}
/** 추출 결과: Markdown으로 정규화한 본문과 위치가 붙은 단락 (P12: 브라우저에서 실행) */
export interface ExtractResult {
  title?: string;
  markdown?: string;
  blocks: ExtractBlock[];
  /** 브라우저가 못 읽으면 true: 서버·러너가 다시 시도 */
  needsExtraction?: boolean;
  /** 글자가 없는 쪽 번호 (스캔본): OCR 대상 */
  emptyPages?: number[];
  /** 글자 없는 쪽을 그린 그림 (OCR 대상) */
  pageImages?: { page: number; image: Blob }[];
  docDate?: string | null;
  /** 내용으로 알아낸 종류 (카톡 대화 .txt → chat, .eml → mail) */
  kind?: 'chat' | 'mail';
}
export interface Extractor {
  readonly name: string;
  accepts(fileName: string, mime: string): boolean;
  extract(data: Uint8Array, fileName: string): Promise<ExtractResult>;
}

export class ExtractorRegistry {
  constructor(private readonly list: Extractor[] = []) {}
  add(e: Extractor) { this.list.unshift(e); return this; }
  find(fileName: string, mime: string) { return this.list.find((x) => x.accepts(fileName, mime)) ?? null; }
  async extract(data: Uint8Array, fileName: string, mime: string): Promise<ExtractResult> {
    const e = this.find(fileName, mime);
    if (!e) return { blocks: [], needsExtraction: true };
    try {
      return await e.extract(data, fileName);
    } catch {
      return { blocks: [], needsExtraction: true };
    }
  }
}

export const ext = (name: string) => (name.match(/\.([a-z0-9]{1,8})$/iu)?.[1] ?? '').toLowerCase();

/** 블록을 Markdown 한 덩어리로 (상세 화면의 "본문" 탭용) */
export function toMarkdown(blocks: ExtractBlock[]): string {
  let page: number | undefined;
  const out: string[] = [];
  for (const b of blocks) {
    if (b.locator.page !== undefined && b.locator.page !== page) { page = b.locator.page; out.push(`<!-- p.${page} -->`); }
    out.push(b.text);
  }
  return out.join('\n\n');
}
