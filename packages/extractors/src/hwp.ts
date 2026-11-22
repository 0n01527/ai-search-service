import type { Extractor, ExtractBlock, ExtractResult } from './types';
import { ext } from './types';

/** @ssabrojs/hwpxjs(MIT) 중 쓰는 부분. 730KB라 필요할 때만 불러온다 */
export interface HwpLib {
  HwpxReader: new () => { loadFromArrayBuffer(b: ArrayBuffer): Promise<void>; extractMarkdown(o?: { embedImages?: boolean }): Promise<string> };
  hwpToMarkdown(bytes: Uint8Array): Promise<string>;
}

/** 줄 전체가 굵은 짧은 문단은 제목으로 본다 (한글 문서의 제목은 대개 굵은 글씨 문단) */
const BOLD_LINE = /^\*\*([^*\n]{1,80})\*\*$/u;

/** Markdown → 위치가 붙은 블록. 위치 = 가장 가까운 제목(구역) + 문단 순서 */
export function markdownBlocks(md: string): { title?: string; blocks: ExtractBlock[] } {
  const blocks: ExtractBlock[] = [];
  let section: string | undefined;
  let title: string | undefined;
  let offset = 0;
  for (const raw of md.split(/\n\s*\n/u)) {
    let t = raw.trim();
    if (!t || /^!\[[^\]]*\]\(data:/u.test(t)) continue;
    const bold = t.match(BOLD_LINE);
    const h = t.match(/^(#{1,6})\s+(.+)$/u);
    if (bold && !/[.。]$/u.test(bold[1]!)) {
      const name = bold[1]!.trim();
      t = `${title ? '##' : '#'} ${name}`;
      title ??= name;
      section = name;
    } else if (h) {
      section = h[2]!.trim();
      title ??= section;
    }
    // 굵게 표시(**)는 검색·형광펜에 방해되므로 걷어낸다 (제목 아닌 굵은 문장 판단은 위에서 끝남)
    if (!bold || /[.。]$/u.test(bold[1]!)) t = t.replace(/\*\*([^*\n]+)\*\*/gu, '$1');
    blocks.push({ text: t.slice(0, 20_000), locator: { ...(section ? { section: section.slice(0, 200) } : {}), offset: offset++ } });
  }
  return { title, blocks };
}

export function hwpExtractor(load: () => Promise<HwpLib>): Extractor {
  return {
    name: 'hwp',
    accepts: (n, mime) => ['hwp', 'hwpx'].includes(ext(n)) || /hwp/u.test(mime),
    async extract(data, fileName): Promise<ExtractResult> {
      const lib = await load();
      let md: string;
      // 확장자보다 파일 앞부분(시그니처)을 믿는다: ZIP이면 HWPX, CFB면 HWP 5.0
      const isZip = data[0] === 0x50 && data[1] === 0x4b;
      if (isZip || ext(fileName) === 'hwpx') {
        const r = new lib.HwpxReader();
        await r.loadFromArrayBuffer(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
        md = await r.extractMarkdown({ embedImages: false });
      } else {
        md = await lib.hwpToMarkdown(data);
      }
      const { title, blocks } = markdownBlocks(md);
      return { title, blocks, markdown: md, needsExtraction: blocks.length === 0 };
    },
  };
}
