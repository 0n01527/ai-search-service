export interface Range {
  start: number;
  end: number;
}

/** 낱말이 나온 자리 (대소문자 무시, 겹치면 합침) */
export function findRanges(text: string, words: string[]): Range[] {
  const t = text.toLowerCase();
  const rs: Range[] = [];
  for (const w of words) {
    const q = w.toLowerCase().trim();
    if (!q) continue;
    let i = t.indexOf(q);
    while (i >= 0) { rs.push({ start: i, end: i + q.length }); i = t.indexOf(q, i + 1); }
  }
  rs.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Range[] = [];
  for (const r of rs) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  return merged;
}

/** 맞은 자리가 가장 많이 모인 곳을 중심으로 발췌한다. 범위는 발췌 기준으로 옮긴다 */
export function highlight(text: string, words: string[], maxLen = 160): { snippet: string; ranges: Range[]; prefix: boolean; suffix: boolean } {
  const all = findRanges(text, words);
  if (text.length <= maxLen) return { snippet: text, ranges: all, prefix: false, suffix: false };
  let start = 0;
  if (all.length) {
    let best = 0, bestCount = -1;
    for (let i = 0; i < all.length; i++) {
      const s = all[i]!.start;
      const count = all.filter((r) => r.start >= s && r.end <= s + maxLen).length;
      if (count > bestCount) { bestCount = count; best = i; }
    }
    start = Math.max(0, all[best]!.start - Math.floor(maxLen / 4));
    const sp = text.lastIndexOf(' ', start);
    if (sp > start - 15 && sp >= 0) start = sp + 1;
  }
  start = Math.min(start, Math.max(0, text.length - maxLen));
  const end = Math.min(text.length, start + maxLen);
  const ranges = all.filter((r) => r.start >= start && r.end <= end).map((r) => ({ start: r.start - start, end: r.end - start }));
  return { snippet: text.slice(start, end), ranges, prefix: start > 0, suffix: end < text.length };
}

/** 키워드 점수: 담은 낱말 수가 먼저, 다음은 등장 횟수 (모든 KeywordIndex 어댑터가 같은 규칙) */
export function keywordScoreText(text: string, words: string[]): number {
  const t = text.toLowerCase();
  let distinct = 0, total = 0;
  for (const w of words) {
    const q = w.toLowerCase();
    if (!q) continue;
    let k = 0, i = t.indexOf(q);
    while (i >= 0) { k++; i = t.indexOf(q, i + q.length); }
    if (k) { distinct++; total += k; }
  }
  return distinct ? distinct + Math.min(total, 20) / 100 : 0;
}
