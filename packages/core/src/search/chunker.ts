import type { Locator } from '../domain/types';

export interface ChunkDraft {
  ord: number;
  text: string;
  locator: Locator;
}
export interface ChunkOptions {
  size?: number;
  overlap?: number;
}

const locKey = (l: Locator) => `${l.page ?? ''}|${l.slide ?? ''}|${l.sheet ?? ''}|${l.time ?? ''}|${l.section ?? ''}`;

/** 끊을 자리: 문장 끝 → 줄바꿈 → 공백 순으로, target 근처에서 찾는다 */
function cutPoint(s: string, target: number): number {
  if (s.length <= target) return s.length;
  const lo = Math.floor(target * 0.6);
  const window = s.slice(lo, target);
  for (const re of [/[.!?。！？다요]\s(?!.*[.!?。！？다요]\s)/su, /\n(?!.*\n)/su, /\s(?!.*\s)/su]) {
    const m = window.match(re);
    if (m && m.index !== undefined) return lo + m.index + m[0].length;
  }
  return target;
}

/**
 * 위치가 붙은 단락들을 약 size자 조각으로 나눈다. 조각은 위치(쪽·슬라이드)를 넘지 않는다.
 * 같은 위치의 짧은 단락은 합치고, 긴 단락은 overlap만큼 겹쳐 자른다.
 */
export function chunkBlocks(blocks: { text: string; locator: Locator }[], opts: ChunkOptions = {}): ChunkDraft[] {
  const size = opts.size ?? 500;
  const overlap = Math.min(opts.overlap ?? 100, Math.floor(size / 2));
  const out: ChunkDraft[] = [];
  const push = (text: string, locator: Locator) => {
    const t = text.trim();
    if (t) out.push({ ord: out.length, text: t, locator });
  };

  // 1) 같은 위치의 단락 묶기
  const groups: { text: string; locator: Locator }[] = [];
  for (const b of blocks) {
    const t = b.text.replace(/[ \t]+/gu, ' ').trim();
    if (!t) continue;
    const last = groups[groups.length - 1];
    if (last && locKey(last.locator) === locKey(b.locator)) last.text += `\n${t}`;
    else groups.push({ text: t, locator: { ...b.locator } });
  }

  // 2) 묶음마다 자르기
  for (const g of groups) {
    let rest = g.text;
    if (rest.length <= size) { push(rest, g.locator); continue; }
    while (rest.length > size) {
      const cut = cutPoint(rest, size);
      push(rest.slice(0, cut), g.locator);
      const back = Math.max(cut - overlap, 1);
      // 겹침 시작을 낱말 경계에 맞춘다
      const sp = rest.indexOf(' ', back);
      const next = sp >= 0 && sp < cut ? sp + 1 : back;
      rest = rest.slice(next);
      if (rest.length <= overlap) { rest = ''; break; }
    }
    if (rest.trim()) push(rest, g.locator);
  }
  return out;
}
