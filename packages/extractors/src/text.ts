import type { Extractor } from './types';
import { ext } from './types';
import { kakaoResult } from './chat';

const TEXT = new Set(['txt', 'md', 'markdown', 'log', 'json']);

/** TXT·MD: 빈 줄로 단락을 나누고, Markdown 제목은 구역 위치로 남긴다 */
export const textExtractor: Extractor = {
  name: 'text',
  accepts: (n, mime) => TEXT.has(ext(n)) || mime === 'text/plain' || mime === 'text/markdown',
  async extract(data, fileName) {
    let text = decode(data);
    // 카톡 대화 내보내기면 "누가 언제" 묶음으로
    if (ext(fileName) === 'txt' || !ext(fileName)) { const chat = kakaoResult(text); if (chat) return chat; }
    if (ext(fileName) === 'json') { try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* 그대로 */ } }
    const blocks: { text: string; locator: { section?: string } }[] = [];
    let section: string | undefined;
    let title: string | undefined;
    for (const para of text.split(/\n\s*\n/u)) {
      const t = para.trim();
      if (!t) continue;
      const h = t.match(/^(#{1,6})\s+(.+)$/mu);
      if (h && t.startsWith('#')) {
        section = h[2]!.trim().slice(0, 200);
        if (!title && h[1] === '#') title = section;
      }
      blocks.push({ text: t, locator: section ? { section } : {} });
    }
    return { title, blocks, markdown: text };
  },
};

/** UTF-8, BOM, UTF-16, 그리고 한국어 옛 인코딩(EUC-KR·CP949)까지 */
export function decode(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data.subarray(2));
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data).replace(/^\uFEFF/u, '');
  } catch {
    try { return new TextDecoder('euc-kr').decode(data); } catch { return new TextDecoder('utf-8').decode(data); }
  }
}
