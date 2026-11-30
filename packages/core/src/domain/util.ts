/** 순수 계산 도구: Date 객체 없이 UTC 날짜를 구한다 (P5) */
const DAY = 86_400_000;

/** epoch 밀리초 → 'YYYY-MM-DD' (UTC) */
export function utcDay(ms: number): string {
  const days = Math.floor(ms / DAY);
  // Howard Hinnant civil_from_days
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const year = m <= 2 ? y + 1 : y;
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** 'YYYY-MM-DD' → 그날 0시 UTC epoch 밀리초 */
export function dayStart(day: string): number {
  const [ys, ms, ds] = day.split('-');
  let y = Number(ys);
  const m = Number(ms);
  const d = Number(ds);
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return (era * 146097 + doe - 719468) * DAY;
}

export const MS = { minute: 60_000, hour: 3_600_000, day: DAY } as const;

export function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0, na = 0, nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0, y = b[i] ?? 0;
    dot += x * y; na += x * x; nb += y * y;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** 목록 커서: 'createdAt:id' */
export function encodeCursor(createdAt: number, id: string): string {
  return `${createdAt}:${id}`;
}
export function decodeCursor(c: string | null | undefined): { createdAt: number; id: string } | null {
  if (!c) return null;
  const i = c.indexOf(':');
  if (i < 0) return null;
  const createdAt = Number(c.slice(0, i));
  return Number.isFinite(createdAt) ? { createdAt, id: c.slice(i + 1) } : null;
}

/**
 * 한국어 문장 채우기: {key}를 값으로 바꾸고, 바로 뒤(따옴표·괄호 뒤도)의 [받침형/받침없는형] 조사를 앞말에 맞게 고른다.
 * 예: '"{req}"[과/와] 관련해' → '"경험"과 관련해'. 숫자는 읽는 소리(영·일·삼·육·칠·팔 = 받침), 영어는 마지막 글자 L·M·N·R만 받침으로 본다.
 */
export function fillKo(t: string, p: Record<string, string>): string {
  const filled = t.replace(/\{(\w+)\}/gu, (_, k: string) => p[k] ?? '');
  return filled.replace(/([^\s"“”'‘’()[\]])(["“”'‘’)]*)\[([^/\]]+)\/([^\]]+)\]/gu, (_, last: string, close: string, withB: string, without: string) => {
    const b = batchim(last);
    // 으로/로: ㄹ 받침은 '로'
    const pick = withB === '으로' && b === 'ㄹ' ? without : b ? withB : without;
    return `${last}${close}${pick}`;
  });
}
/** 받침: 없으면 '', ㄹ이면 'ㄹ', 그 밖이면 'o' */
function batchim(ch: string): '' | 'ㄹ' | 'o' {
  const c = ch.charCodeAt(0);
  if (c >= 0xac00 && c <= 0xd7a3) { const j = (c - 0xac00) % 28; return j === 0 ? '' : j === 8 ? 'ㄹ' : 'o'; }
  if (/\d/u.test(ch)) return '1'.includes(ch) || ch === '8' ? 'ㄹ' : '036'.includes(ch) || ch === '7' ? 'o' : '';
  if (/[a-z]/iu.test(ch)) return /[lr]/iu.test(ch) ? 'ㄹ' : /[mn]/iu.test(ch) ? 'o' : '';
  return '';
}
