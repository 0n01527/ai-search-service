/**
 * 도토리 창고 (2026-12): 경험 카드 하나 = 도토리 하나. 모일수록 창고가 넓어지고 도큐리 볼이 빵빵해진다.
 * 지식 우주를 대신해, 쌓인 준비를 마스코트로 한눈에 보여 준다. 숫자 기준만 여기에 두고 그림은 화면이 그린다.
 */
export const STORAGE_LEVELS = [
  { level: 1, min: 0, key: 'hole' },
  { level: 2, min: 3, key: 'basket' },
  { level: 3, min: 6, key: 'shed' },
  { level: 4, min: 10, key: 'barn' },
  { level: 5, min: 15, key: 'castle' },
] as const;

export function storageLevel(acorns: number) {
  const n = Math.max(0, Math.floor(acorns));
  let i = 0;
  while (i + 1 < STORAGE_LEVELS.length && n >= STORAGE_LEVELS[i + 1]!.min) i += 1;
  const cur = STORAGE_LEVELS[i]!;
  const next = STORAGE_LEVELS[i + 1];
  return {
    level: cur.level,
    key: cur.key,
    acorns: n,
    toNext: next ? next.min - n : 0,
    progress: next ? (n - cur.min) / (next.min - cur.min) : 1,
  };
}
