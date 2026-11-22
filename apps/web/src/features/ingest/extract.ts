import type { Locator } from '@dmi/core';

/** 브라우저 쪽 추출 포트. Day 14~16에서 PDF·DOCX·HWP·OCR 구현이 더해진다 */
export interface ExtractResult {
  title?: string;
  blocks: { text: string; locator: Locator }[];
  /** 브라우저가 못 읽으면 true: 서버·러너가 다시 시도 */
  needsExtraction?: boolean;
  docDate?: string | null;
}
export interface Extractor {
  accepts(name: string, mime: string): boolean;
  extract(file: Blob, name: string): Promise<ExtractResult>;
}

/** 오래된 브라우저·테스트 환경(jsdom)에는 Blob.arrayBuffer가 없을 수 있다 */
export function readBytes(b: Blob): Promise<ArrayBuffer> {
  if (typeof b.arrayBuffer === 'function') return b.arrayBuffer();
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as ArrayBuffer);
    r.onerror = () => rej(r.error);
    r.readAsArrayBuffer(b);
  });
}
export async function readText(b: Blob): Promise<string> {
  return new TextDecoder('utf-8').decode(await readBytes(b));
}

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|log)$/iu;

export const plainTextExtractor: Extractor = {
  accepts: (name, mime) => TEXT_EXT.test(name) || mime.startsWith('text/plain') || mime === 'text/markdown',
  async extract(file) {
    const text = await readText(file);
    // 빈 줄로 단락을 나눈다 (위치는 단락 순서)
    const paras = text.split(/\n\s*\n/u).map((t) => t.trim()).filter(Boolean);
    return { blocks: paras.map((t) => ({ text: t, locator: {} })) };
  },
};

export class ExtractorRegistry {
  constructor(private readonly list: Extractor[]) {}
  add(e: Extractor) { this.list.unshift(e); return this; }
  async extract(file: Blob, name: string): Promise<ExtractResult> {
    const e = this.list.find((x) => x.accepts(name, file.type));
    if (!e) return { blocks: [], needsExtraction: true };
    try {
      return await e.extract(file, name);
    } catch {
      return { blocks: [], needsExtraction: true };
    }
  }
}

export async function sha256Hex(data: Blob | string): Promise<string> {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(await readBytes(data));
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('');
}
