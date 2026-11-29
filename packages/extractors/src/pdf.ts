import type { Extractor, ExtractBlock, ExtractResult } from './types';
import { ext } from './types';

/** pdf.js의 필요한 부분만 (브라우저는 일반 빌드, 노드 테스트는 legacy 빌드를 주입) */
export interface PdfLib {
  getDocument(src: { data: Uint8Array; isEvalSupported?: boolean; useSystemFonts?: boolean; disableFontFace?: boolean; verbosity?: number; cMapUrl?: string; cMapPacked?: boolean; standardFontDataUrl?: string }): {
    promise: Promise<{
      numPages: number;
      getMetadata(): Promise<{ info?: unknown }>;
      getPage(n: number): Promise<{
        getTextContent(): Promise<{ items: unknown[] }>;
        getViewport(o: { scale: number }): { width: number; height: number };
        render(o: { canvasContext: unknown; viewport: unknown; canvas?: unknown }): { promise: Promise<void> };
        cleanup(): void;
      }>;
      destroy(): Promise<void>;
    }>;
  };
}
interface TextItem { str: string; transform: number[]; width: number; height: number; hasEOL?: boolean }
const isItem = (x: unknown): x is TextItem => typeof (x as TextItem).str === 'string' && Array.isArray((x as TextItem).transform);

interface Line { y: number; x: number; size: number; text: string; cells: number }

/** 같은 높이(y)의 글 조각을 한 줄로. 간격이 크면 표의 칸으로 본다 */
function toLines(items: TextItem[]): Line[] {
  const rows: { y: number; parts: TextItem[] }[] = [];
  for (const it of items) {
    if (!it.str) continue;
    const y = it.transform[5] ?? 0;
    const size = Math.abs(it.transform[3] ?? it.height) || it.height || 10;
    const row = rows.find((r) => Math.abs(r.y - y) < size * 0.5);
    if (row) row.parts.push(it); else rows.push({ y, parts: [it] });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map((r) => {
    const parts = r.parts.sort((a, b) => (a.transform[4] ?? 0) - (b.transform[4] ?? 0));
    let text = '';
    let cells = 1;
    let end = -Infinity;
    const size = Math.max(...parts.map((p) => Math.abs(p.transform[3] ?? p.height) || p.height || 10));
    let pendingCell = false;
    for (const p of parts) {
      const x = p.transform[4] ?? 0;
      // pdf.js는 칸 사이 빈칸을 너비가 넓은 공백 조각으로 넣는다
      if (!p.str.trim()) {
        if (p.width > size * 1.2) pendingCell = true;
        end = Math.max(end, x + p.width);
        continue;
      }
      const gap = pendingCell ? Infinity : x - end;
      pendingCell = false;
      if (text) {
        if (gap > size * 1.2) { text += ' | '; cells++; }
        else if (gap > size * 0.15 && !text.endsWith(' ') && !p.str.startsWith(' ')) text += ' ';
      }
      text += p.str;
      end = x + p.width;
    }
    return { y: r.y, x: parts[0]?.transform[4] ?? 0, size, text: text.replace(/\s+/gu, ' ').trim(), cells };
  }).filter((l) => l.text);
}

/** 줄을 단락·제목·표로 묶는다 */
function toBlocks(lines: Line[], page: number, body: number): ExtractBlock[] {
  const out: ExtractBlock[] = [];
  let para: string[] = [];
  let table: string[] = [];
  let prev: Line | null = null;
  const flush = () => {
    if (para.length) out.push({ text: para.join(' ').replace(/-\s(?=\p{Ll})/gu, ''), locator: { page } });
    if (table.length) {
      const width = Math.max(...table.map((r) => r.split(' | ').length));
      out.push({ text: [`| ${table[0]} |`, `|${' --- |'.repeat(width)}`, ...table.slice(1).map((r) => `| ${r} |`)].join('\n'), locator: { page } });
    }
    para = []; table = [];
  };
  for (const l of lines) {
    const gap = prev ? prev.y - l.y : 0;
    const heading = l.size >= body * 1.3 && l.text.length <= 120;
    // 쪽 번호만 있는 줄은 버린다
    if (/^\s*[-–]?\s*\d{1,4}\s*[-–]?\s*$/u.test(l.text) && l.size <= body * 1.05) { prev = l; continue; }
    if (heading) { flush(); out.push({ text: `${l.size >= body * 1.8 ? '#' : '##'} ${l.text}`, locator: { page } }); prev = l; continue; }
    if (l.cells >= 2) { if (para.length) { const t = table; table = []; flush(); table = t; } table.push(l.text); prev = l; continue; }
    if (table.length) flush();
    if (prev && gap > l.size * 1.9) flush();
    para.push(l.text);
    prev = l;
  }
  flush();
  return out;
}

/** 본문 글자 크기 = 글자 수로 가중한 가장 흔한 크기 */
function bodySize(all: Line[]): number {
  const w = new Map<number, number>();
  for (const l of all) { const k = Math.round(l.size); w.set(k, (w.get(k) ?? 0) + l.text.length); }
  return [...w.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
}

/** assets: 한국어 PDF의 CID 글꼴(Adobe-Korea1)은 CMap이 있어야 글자를 뽑는다 */
/** 글자 없는 쪽을 그림으로 그리는 함수 (브라우저 Worker: OffscreenCanvas). 없으면 쪽 번호만 알린다 */
export type PageRenderer = (draw: (ctx: unknown, canvas: unknown) => Promise<void>, width: number, height: number) => Promise<Blob>;
export const MAX_OCR_PAGES = 20;

export function pdfExtractor(load: () => Promise<PdfLib>, assets: { cMapUrl?: string; standardFontDataUrl?: string; render?: PageRenderer } = {}): Extractor {
  return {
    name: 'pdf',
    accepts: (n, mime) => ext(n) === 'pdf' || mime === 'application/pdf',
    async extract(data): Promise<ExtractResult> {
      const lib = await load();
      const doc = await lib.getDocument({ data: data.slice(), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0, ...(assets.cMapUrl ? { cMapUrl: assets.cMapUrl, cMapPacked: true } : {}), ...(assets.standardFontDataUrl ? { standardFontDataUrl: assets.standardFontDataUrl } : {}) }).promise;
      try {
        const pages: Line[][] = [];
        for (let n = 1; n <= doc.numPages; n++) {
          const p = await doc.getPage(n);
          const tc = await p.getTextContent();
          pages.push(toLines(tc.items.filter(isItem)));
          p.cleanup();
        }
        const body = bodySize(pages.flat());
        const blocks = pages.flatMap((ls, i) => toBlocks(ls, i + 1, body));
        const emptyPages = pages.map((ls, i) => (ls.reduce((s, l) => s + l.text.length, 0) < 20 ? i + 1 : 0)).filter(Boolean);
        // 스캔본: 글자 없는 쪽을 2배로 그려 OCR에 넘긴다 (최대 20쪽)
        const pageImages: { page: number; image: Blob }[] = [];
        if (assets.render) {
          for (const n of emptyPages.slice(0, MAX_OCR_PAGES)) {
            try {
              const p = await doc.getPage(n);
              const vp = p.getViewport({ scale: 2 });
              const image = await assets.render(async (ctx, canvas) => { await p.render({ canvasContext: ctx, viewport: vp, canvas }).promise; }, Math.ceil(vp.width), Math.ceil(vp.height));
              pageImages.push({ page: n, image });
              p.cleanup();
            } catch { /* 그리지 못한 쪽은 건너뛴다 */ }
          }
        }
        const info = ((await doc.getMetadata().catch(() => ({ info: {} }))).info ?? {}) as { Title?: string };
        const first = blocks.find((b) => b.text.startsWith('#'));
        const title = (info.Title && info.Title.trim() && !/^(untitled|제목 없음|microsoft word)/iu.test(info.Title) ? info.Title.trim() : first?.text.replace(/^#+\s*/u, '')) || undefined;
        return { title, blocks, emptyPages, pageImages: pageImages.length ? pageImages : undefined, markdown: blocks.map((b) => b.text).join('\n\n'), needsExtraction: blocks.length === 0 && emptyPages.length === 0 };
      } finally {
        await doc.destroy();
      }
    },
  };
}
