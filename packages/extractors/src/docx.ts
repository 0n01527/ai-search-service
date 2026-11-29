import { unzipSync, strFromU8 } from 'fflate';
import type { Extractor, ExtractBlock } from './types';
import { ext } from './types';
import { attr, decodeEntities, elements, textOf } from './xml';

/** 문단 안의 글: w:t, 탭, 줄바꿈 (필드 코드 w:instrText는 버린다) */
function runText(p: string): string {
  let s = '';
  const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(p))) s += m[1] !== undefined ? decodeEntities(m[1]) : m[0].startsWith('<w:tab') ? '\t' : '\n';
  return s;
}

function headingLevel(style: string | undefined): number {
  if (!style) return 0;
  if (/^title$/iu.test(style)) return 1;
  const m = style.match(/heading\s*(\d)|^(\d)$|제목\s*(\d)/iu);
  return m ? Math.min(6, Number(m[1] ?? m[2] ?? m[3]) + (/^title$/iu.test(style) ? 0 : 1)) : 0;
}

function tableMarkdown(tbl: string): string {
  const rows = elements(tbl, 'w:tr').map((tr) => elements(tr, 'w:tc').map((tc) => elements(tc, 'w:p').map(runText).join(' ').replace(/\|/gu, '\\|').replace(/\s+/gu, ' ').trim()));
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`;
  return [line(rows[0]!), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n');
}

/** DOCX → Markdown 블록. 위치는 가장 가까운 제목(구역) */
export const docxExtractor: Extractor = {
  name: 'docx',
  accepts: (n, mime) => ext(n) === 'docx' || mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  async extract(data) {
    const files = unzipSync(data, { filter: (f) => f.name === 'word/document.xml' || f.name === 'docProps/core.xml' });
    const doc = files['word/document.xml'];
    if (!doc) return { blocks: [], needsExtraction: true };
    const xml = strFromU8(doc);
    const body = xml.slice(xml.indexOf('<w:body'), xml.lastIndexOf('</w:body>'));
    const core = files['docProps/core.xml'] ? strFromU8(files['docProps/core.xml']) : '';
    let title = textOf(core, 'dc:title') || undefined;
    const blocks: ExtractBlock[] = [];
    let section: string | undefined;
    const re = /<w:(p|tbl)(?=[\s>])/gu;
    let m: RegExpExecArray | null;
    while ((m = re.exec(body))) {
      const [el] = elements(body.slice(m.index), `w:${m[1]}`);
      if (!el) break;
      re.lastIndex = m.index + el.length;
      const loc = section ? { section } : {};
      if (m[1] === 'tbl') {
        const md = tableMarkdown(el);
        if (md) blocks.push({ text: md, locator: loc });
        continue;
      }
      const text = runText(el).replace(/[ \t]+\n/gu, '\n').trim();
      if (!text) continue;
      const style = attr(el, 'w:pStyle', 'w:val');
      const level = headingLevel(style);
      if (level) {
        section = text.slice(0, 200);
        if (!title) title = section;
        blocks.push({ text: `${'#'.repeat(level)} ${text}`, locator: { section } });
      } else if (/<w:numPr>/u.test(el) || /list|목록/iu.test(style ?? '')) {
        blocks.push({ text: `- ${text}`, locator: loc });
      } else {
        blocks.push({ text, locator: loc });
      }
    }
    // 연속된 목록 항목은 한 블록으로
    const merged: ExtractBlock[] = [];
    for (const b of blocks) {
      const last = merged[merged.length - 1];
      if (last && b.text.startsWith('- ') && last.text.startsWith('- ') && last.locator.section === b.locator.section) last.text += `\n${b.text}`;
      else merged.push({ ...b });
    }
    return { title, blocks: merged, markdown: merged.map((b) => b.text).join('\n\n') };
  },
};
