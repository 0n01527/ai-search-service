import { strFromU8, unzipSync } from 'fflate';
import type { ExtractBlock, Extractor } from './types';
import { ext } from './types';
import { decodeEntities, elements, textOf } from './xml';
import { decode } from './text';

/**
 * 추가 형식 (FR-03, Day 39): PPTX·XLSX·CSV.
 * - PPTX: 슬라이드마다 제목·글머리·표·발표자 노트, 위치 = 슬라이드 번호
 * - XLSX: 시트마다 표를 Markdown 표로, 머리 행을 되풀이하며 행 묶음으로, 위치 = 시트·첫 행
 * - CSV·TSV: 구분자를 알아보고 같은 방식으로 행을 묶는다
 */

/** 표가 길면 이만큼씩 끊어 조각이 되게 (머리 행은 매번 붙인다) */
export const ROWS_PER_BLOCK = 25;
const MAX_ROWS = 5000;
const MAX_COLS = 30;

const esc = (s: string) => s.replace(/\|/gu, '\\|').replace(/\s+/gu, ' ').trim();
function mdTable(head: string[], rows: string[][]): string {
  const w = Math.max(head.length, ...rows.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: w }, (_, i) => esc(r[i] ?? '')).join(' | ')} |`;
  return [line(head), `|${' --- |'.repeat(w)}`, ...rows.map(line)].join('\n');
}

/** 행 목록(첫 행 = 머리)을 블록으로: 머리 행을 되풀이하며 ROWS_PER_BLOCK행씩 */
export function tableBlocks(rows: { n: number; cells: string[] }[], loc: (firstRow: number) => ExtractBlock['locator'], caption?: string): ExtractBlock[] {
  const nonEmpty = rows.filter((r) => r.cells.some((c) => c.trim()));
  if (!nonEmpty.length) return [];
  // 뒤쪽 빈 열 자르기
  let width = 0;
  for (const r of nonEmpty) for (let i = r.cells.length - 1; i >= 0; i--) if (r.cells[i]!.trim()) { width = Math.max(width, i + 1); break; }
  width = Math.min(width, MAX_COLS);
  const [head, ...body] = nonEmpty.map((r) => ({ n: r.n, cells: r.cells.slice(0, width) }));
  const out: ExtractBlock[] = [];
  if (!body.length) return [{ text: (caption ? `${caption}\n\n` : '') + mdTable(head!.cells, []), locator: loc(head!.n) }];
  for (let i = 0; i < body.length; i += ROWS_PER_BLOCK) {
    const part = body.slice(i, i + ROWS_PER_BLOCK);
    out.push({ text: (caption && i === 0 ? `${caption}\n\n` : '') + mdTable(head!.cells, part.map((r) => r.cells)), locator: loc(part[0]!.n) });
  }
  return out;
}

// ── PPTX ──

/** 문단 글: a:t를 잇고, a:br은 줄바꿈 */
function paraText(p: string): string {
  let s = '';
  const re = /<a:t>([\s\S]*?)<\/a:t>|<a:br\/>/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(p))) s += m[1] !== undefined ? decodeEntities(m[1]) : '\n';
  return s.replace(/\s+\n/gu, '\n').trim();
}

/** rels 파일: Id → Target */
function rels(xml: string | undefined): Map<string, string> {
  const m = new Map<string, string>();
  if (!xml) return m;
  for (const r of elements(xml, 'Relationship')) {
    const id = r.match(/\sId="([^"]+)"/u)?.[1], target = r.match(/\sTarget="([^"]+)"/u)?.[1];
    if (id && target) m.set(id, decodeEntities(target));
  }
  return m;
}
/** 'slides/slide3.xml' 같은 상대 경로를 zip 안 경로로 */
function resolvePath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); }
  return parts.join('/');
}

function slideContent(xml: string): { title: string | null; lines: string[]; tables: string[] } {
  let title: string | null = null;
  const lines: string[] = [];
  const tables: string[] = [];
  for (const sp of elements(xml, 'p:sp')) {
    const ph = sp.match(/<p:ph(?=[\s/>])[^>]*?type="([^"]+)"/u)?.[1];
    if (ph === 'sldNum' || ph === 'dt' || ph === 'ftr') continue;
    const paras = elements(sp, 'a:p').map((p) => ({ text: paraText(p), lvl: Number(p.match(/<a:pPr[^>]*\slvl="(\d)"/u)?.[1] ?? 0) })).filter((p) => p.text);
    if (!paras.length) continue;
    if ((ph === 'title' || ph === 'ctrTitle') && !title) { title = paras.map((p) => p.text).join(' '); continue; }
    if (ph === 'subTitle') { lines.push(...paras.map((p) => p.text)); continue; }
    for (const p of paras) lines.push(`${'  '.repeat(Math.min(p.lvl, 4))}- ${p.text}`);
  }
  for (const tbl of elements(xml, 'a:tbl')) {
    const rows = elements(tbl, 'a:tr').map((tr) => elements(tr, 'a:tc').map((tc) => elements(tc, 'a:p').map(paraText).join(' ')));
    if (rows.length) tables.push(mdTable(rows[0]!, rows.slice(1)));
  }
  return { title, lines, tables };
}

function notesText(xml: string | undefined): string {
  if (!xml) return '';
  return elements(xml, 'p:sp')
    .filter((sp) => /<p:ph(?=[\s/>])[^>]*?type="body"/u.test(sp))
    .flatMap((sp) => elements(sp, 'a:p').map(paraText))
    .filter(Boolean)
    .join('\n');
}

export const pptxExtractor: Extractor = {
  name: 'pptx',
  accepts: (n, mime) => ext(n) === 'pptx' || mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  async extract(data) {
    const files = unzipSync(data, { filter: (f) => /^(ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/|notesSlides\/)|docProps\/core\.xml)/u.test(f.name) });
    const s = (p: string) => (files[p] ? strFromU8(files[p]!) : undefined);
    const pres = s('ppt/presentation.xml');
    if (!pres) return { blocks: [], needsExtraction: true };
    // 슬라이드 순서는 presentation.xml의 목록대로 (파일 번호와 다를 수 있다)
    const presRels = rels(s('ppt/_rels/presentation.xml.rels'));
    let order = [...pres.matchAll(/<p:sldId\b[^>]*\sr:id="([^"]+)"/gu)].map((m) => presRels.get(m[1]!)).filter((t): t is string => !!t).map((t) => resolvePath('ppt/presentation.xml', t));
    if (!order.length) order = Object.keys(files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/u.test(f)).sort((a, b) => Number(a.match(/\d+/u)![0]) - Number(b.match(/\d+/u)![0]));
    let deckTitle = textOf(s('docProps/core.xml') ?? '', 'dc:title') || undefined;
    const blocks: ExtractBlock[] = [];
    order.forEach((path, i) => {
      const xml = s(path);
      if (!xml) return;
      const slide = i + 1;
      const c = slideContent(xml);
      const slideRels = rels(s(path.replace(/slides\/(slide\d+\.xml)$/u, 'slides/_rels/$1.rels')));
      const notesPath = [...slideRels.values()].find((t) => /notesSlide/u.test(t));
      const notes = notesText(notesPath ? s(resolvePath(path, notesPath)) : undefined);
      if (!deckTitle && c.title) deckTitle = c.title;
      const parts = [c.title ? `## ${c.title}` : '', c.lines.join('\n'), ...c.tables].filter(Boolean);
      if (parts.length) blocks.push({ text: parts.join('\n\n'), locator: { slide, ...(c.title ? { section: c.title.slice(0, 200) } : {}) } });
      if (notes) blocks.push({ text: `> 발표자 노트: ${notes.replace(/\n/gu, '\n> ')}`, locator: { slide, ...(c.title ? { section: c.title.slice(0, 200) } : {}) } });
    });
    return { title: deckTitle, blocks, markdown: blocks.map((b) => b.text).join('\n\n') };
  },
};

// ── XLSX ──

/** 'BC12' → 열 번호 54 (0부터) */
export function colIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]+/u)?.[0] ?? 'A';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** 엑셀 날짜 일련번호 → YYYY-MM-DD (1900 체계, 1900-02-29 버그 포함) */
export function excelDate(serial: number): string {
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  return new Date(ms).toISOString().slice(0, 10);
}

const BUILTIN_DATE = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57]);
function dateStyles(stylesXml: string | undefined): Set<number> {
  const out = new Set<number>();
  if (!stylesXml) return out;
  const custom = new Map<number, string>();
  for (const f of elements(stylesXml, 'numFmt')) {
    const id = Number(f.match(/numFmtId="(\d+)"/u)?.[1]), code = decodeEntities(f.match(/formatCode="([^"]*)"/u)?.[1] ?? '');
    custom.set(id, code);
  }
  const xfs = elements(stylesXml, 'cellXfs')[0] ?? '';
  elements(xfs, 'xf').forEach((xf, i) => {
    const id = Number(xf.match(/numFmtId="(\d+)"/u)?.[1] ?? 0);
    const code = custom.get(id)?.replace(/"[^"]*"|\[[^\]]*\]/gu, '') ?? '';
    if (BUILTIN_DATE.has(id) || /[yd]/iu.test(code) || /m{1,4}[^a-z]*d|d[^a-z]*m/iu.test(code)) out.add(i);
  });
  return out;
}

function sharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  return elements(xml, 'si').map((si) => [...si.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gu)].map((m) => decodeEntities(m[1]!)).join(''));
}

function sheetRows(xml: string, strings: string[], dates: Set<number>): { n: number; cells: string[] }[] {
  const rows: { n: number; cells: string[] }[] = [];
  const data = xml.slice(xml.indexOf('<sheetData'), xml.lastIndexOf('</sheetData>'));
  for (const row of elements(data, 'row')) {
    if (rows.length >= MAX_ROWS) break;
    const n = Number(row.match(/^<row[^>]*\sr="(\d+)"/u)?.[1] ?? rows.length + 1);
    const cells: string[] = [];
    for (const c of elements(row, 'c')) {
      const ref = c.match(/^<c[^>]*\sr="([A-Z]+)\d+"/u)?.[1];
      const t = c.match(/^<c[^>]*\st="([^"]+)"/u)?.[1];
      const s = Number(c.match(/^<c[^>]*\ss="(\d+)"/u)?.[1] ?? -1);
      const v = c.match(/<v>([\s\S]*?)<\/v>/u)?.[1];
      let text = '';
      if (t === 's') text = strings[Number(v)] ?? '';
      else if (t === 'inlineStr') text = [...c.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gu)].map((m) => decodeEntities(m[1]!)).join('');
      else if (t === 'b') text = v === '1' ? 'TRUE' : 'FALSE';
      else if (v !== undefined) {
        const raw = decodeEntities(v);
        const num = Number(raw);
        text = t !== 'str' && t !== 'e' && dates.has(s) && Number.isFinite(num) && num > 0 && num < 2958466 ? excelDate(num) : raw;
      }
      const i = ref ? colIndex(ref) : cells.length;
      if (i >= MAX_COLS) continue;
      while (cells.length < i) cells.push('');
      cells[i] = text;
    }
    rows.push({ n, cells });
  }
  return rows;
}

export const xlsxExtractor: Extractor = {
  name: 'xlsx',
  accepts: (n, mime) => ext(n) === 'xlsx' || mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  async extract(data, fileName) {
    const files = unzipSync(data, { filter: (f) => /^(xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/)|docProps\/core\.xml)/u.test(f.name) });
    const s = (p: string) => (files[p] ? strFromU8(files[p]!) : undefined);
    const wb = s('xl/workbook.xml');
    if (!wb) return { blocks: [], needsExtraction: true };
    const wbRels = rels(s('xl/_rels/workbook.xml.rels'));
    const strings = sharedStrings(s('xl/sharedStrings.xml'));
    const dates = dateStyles(s('xl/styles.xml'));
    const blocks: ExtractBlock[] = [];
    for (const sh of elements(wb, 'sheet')) {
      const name = decodeEntities(sh.match(/\sname="([^"]*)"/u)?.[1] ?? '');
      if (/\sstate="(hidden|veryHidden)"/u.test(sh)) continue;
      const rid = sh.match(/\sr:id="([^"]+)"/u)?.[1];
      const target = rid ? wbRels.get(rid) : undefined;
      const xml = target ? s(resolvePath('xl/workbook.xml', target)) : undefined;
      if (!xml) continue;
      const rows = sheetRows(xml, strings, dates);
      blocks.push(...tableBlocks(rows, (row) => ({ sheet: name, row }), `## ${name}`));
    }
    const title = textOf(s('docProps/core.xml') ?? '', 'dc:title') || fileName.replace(/\.[^.]+$/u, '');
    return { title, blocks, markdown: blocks.map((b) => b.text).join('\n\n') };
  },
};

// ── CSV·TSV ──

/** RFC 4180: 따옴표 안의 구분자·줄바꿈·"" 처리 */
export function parseDelimited(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
      if (rows.length >= MAX_ROWS) return rows;
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** 첫 몇 줄에서 가장 고르게 나오는 구분자 */
export function sniffDelimiter(sample: string): string {
  const lines = sample.split(/\r?\n/u).filter(Boolean).slice(0, 10);
  let best = ',', score = -1;
  for (const d of [',', '\t', ';', '|']) {
    const counts = lines.map((l) => l.split(d).length - 1);
    const min = Math.min(...counts);
    const s = min > 0 ? min * 10 - (Math.max(...counts) - min) : -1;
    if (s > score) { score = s; best = d; }
  }
  return best;
}

export const csvExtractor: Extractor = {
  name: 'csv',
  accepts: (n, mime) => ['csv', 'tsv'].includes(ext(n)) || mime === 'text/csv' || mime === 'text/tab-separated-values',
  async extract(data, fileName) {
    const text = decode(data);
    const sep = ext(fileName) === 'tsv' ? '\t' : sniffDelimiter(text.slice(0, 4000));
    const rows = parseDelimited(text, sep).map((cells, i) => ({ n: i + 1, cells }));
    const blocks = tableBlocks(rows, (row) => ({ row }));
    return { title: fileName.replace(/\.[^.]+$/u, ''), blocks, markdown: blocks.map((b) => b.text).join('\n\n') };
  },
};
