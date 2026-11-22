import type React from 'react';
/** 서버가 준 범위대로 형광펜을 칠한다 (HTML을 만들지 않고 텍스트로만 그린다: 9장 보안) */
export function Highlight({ text, ranges, prefix, suffix }: { text: string; ranges: { start: number; end: number }[]; prefix?: boolean; suffix?: boolean }) {
  const parts: (string | React.JSX.Element)[] = [];
  let at = 0;
  ranges.forEach((r, i) => {
    if (r.start > at) parts.push(text.slice(at, r.start));
    parts.push(<mark key={i}>{text.slice(r.start, r.end)}</mark>);
    at = r.end;
  });
  if (at < text.length) parts.push(text.slice(at));
  return <>{prefix ? '… ' : ''}{parts}{suffix ? ' …' : ''}</>;
}

/** 낱말 목록으로 직접 칠할 때 (제목·요약) */
export function HighlightWords({ text, words }: { text: string; words: string[] }) {
  const lower = text.toLowerCase();
  const rs: { start: number; end: number }[] = [];
  for (const w of words) {
    const q = w.toLowerCase();
    if (!q) continue;
    let i = lower.indexOf(q);
    while (i >= 0) { rs.push({ start: i, end: i + q.length }); i = lower.indexOf(q, i + q.length); }
  }
  rs.sort((a, b) => a.start - b.start);
  const merged: typeof rs = [];
  for (const r of rs) { const l = merged[merged.length - 1]; if (l && r.start <= l.end) l.end = Math.max(l.end, r.end); else merged.push({ ...r }); }
  return <Highlight text={text} ranges={merged} />;
}
