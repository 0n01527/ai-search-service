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
