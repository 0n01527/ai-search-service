import type React from 'react';
import { HighlightWords } from './Highlight';

/** 조각의 Markdown(제목·표·목록)을 안전하게 그린다: HTML을 만들지 않고 요소로만 */
export function ChunkText({ text, words }: { text: string; words: string[] }) {
  const lines = text.split('\n');
  const out: React.JSX.Element[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim().startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('|')) {
        const cells = lines[i]!.trim().replace(/^\||\|$/gu, '').split(/(?<!\\)\|/u).map((c) => c.trim().replace(/\\\|/gu, '|'));
        if (!cells.every((c) => /^:?-{3,}:?$/u.test(c))) rows.push(cells);
        i++;
      }
      i--;
      out.push(
        <table key={i} className="md-table">
          <tbody>{rows.map((r, k) => <tr key={k}>{r.map((c, j) => (k === 0 ? <th key={j}><HighlightWords text={c} words={words} /></th> : <td key={j}><HighlightWords text={c} words={words} /></td>))}</tr>)}</tbody>
        </table>,
      );
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/u);
    if (h) { out.push(<strong key={i} className="md-h"><HighlightWords text={h[2]!} words={words} /></strong>); continue; }
    if (!line.trim()) continue;
    out.push(<span key={i} className="md-line"><HighlightWords text={line.replace(/\*\*([^*]+)\*\*/gu, '$1')} words={words} /></span>);
  }
  return <>{out}</>;
}
