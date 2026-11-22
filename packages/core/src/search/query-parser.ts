import type { Category, CategoryId, ItemKind, Locale } from '../domain/types';
import { MS, utcDay } from '../domain/util';
import { QUERY_RULES } from './query-rules';
import type { QueryRules, TimeUnit } from './query-rules';

export interface ParsedQuery {
  raw: string;
  /** 키워드 검색에 쓸 낱말 (조사·불용어 제거) */
  words: string[];
  /** 의미 검색에 보낼 문장: 기간·종류 말을 뺀 원문 */
  semantic: string;
  from?: number;
  to?: number;
  kinds?: ItemKind[];
  categoryHint?: CategoryId;
}

export interface ParseOptions {
  locale: Locale;
  now: number;
  /** 사용자 시간대 (분). 기본 KST +540 */
  tzOffsetMin?: number;
  categories?: Pick<Category, 'id' | 'name'>[];
}

export function normalizeName(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[\s_\-·.]+/gu, '');
}

/** 사용자 시간대 기준 단위의 시작 (epoch ms) */
function startOf(unit: TimeUnit, localMs: number): number {
  const day = Math.floor(localMs / MS.day) * MS.day;
  if (unit === 'day') return day;
  if (unit === 'week') {
    const dow = (Math.floor(localMs / MS.day) + 3) % 7; // 0 = 월요일 (1970-01-01은 목요일)
    return day - dow * MS.day;
  }
  const { y, m } = ym(localMs);
  return unit === 'month' ? monthStart(y, m) : monthStart(y, 1);
}
function ym(localMs: number): { y: number; m: number } {
  const [y, m] = utcDay(localMs).split('-').map(Number);
  return { y: y ?? 1970, m: m ?? 1 };
}
/** y년 m월 1일 0시 (UTC 기준 epoch, 월은 1부터; 범위 밖 월은 넘겨 계산) */
export function monthStart(y: number, m: number): number {
  const yy = y + Math.floor((m - 1) / 12);
  const mm = ((m - 1) % 12 + 12) % 12 + 1;
  const a = mm <= 2 ? yy - 1 : yy;
  const era = Math.floor(a / 400);
  const yoe = a - era * 400;
  const doy = Math.floor((153 * (mm + (mm > 2 ? -3 : 9)) + 2) / 5);
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return (era * 146097 + doe - 719468) * MS.day;
}
function shift(unit: TimeUnit, start: number, n: number): number {
  if (unit === 'day') return start + n * MS.day;
  if (unit === 'week') return start + n * 7 * MS.day;
  const { y, m } = ym(start);
  return unit === 'month' ? monthStart(y, m + n) : monthStart(y + n, 1);
}

function stripParticle(w: string, rules: QueryRules): string {
  for (const p of rules.particles) {
    if (w.length - p.length >= 2 && w.endsWith(p)) return w.slice(0, -p.length);
  }
  return w;
}

export function parseQuery(raw: string, opts: ParseOptions): ParsedQuery {
  const rules = QUERY_RULES[opts.locale];
  const base = raw.normalize('NFKC').trim();
  if (!rules) {
    const words = base.split(/\s+/u).filter(Boolean);
    return { raw, words, semantic: base };
  }
  const tz = (opts.tzOffsetMin ?? 540) * MS.minute;
  const local = opts.now + tz;
  let text = base;
  const out: ParsedQuery = { raw, words: [], semantic: '' };

  for (const rule of rules.time) {
    const m = text.match(rule.re);
    if (!m) continue;
    const r = rule.resolve(m);
    let fromL: number, toL: number;
    if ('unit' in r) {
      const s = startOf(r.unit, local);
      fromL = shift(r.unit, s, r.from);
      toL = shift(r.unit, s, r.to + 1) - 1;
    } else if ('lastDays' in r) {
      const today = startOf('day', local);
      fromL = today - (r.lastDays - 1) * MS.day;
      toL = today + MS.day - 1;
    } else if ('month' in r) {
      if (r.month < 1 || r.month > 12) continue;
      const cur = ym(local);
      // 연도를 안 말하면 지나간 가장 가까운 그 달
      const y = r.year ?? (r.month > cur.m ? cur.y - 1 : cur.y);
      fromL = monthStart(y, r.month);
      toL = monthStart(y, r.month + 1) - 1;
    } else {
      fromL = monthStart(r.year, 1);
      toL = monthStart(r.year + 1, 1) - 1;
    }
    out.from = fromL - tz;
    out.to = toL - tz;
    text = text.replace(m[0], ' ');
    break;
  }

  const tokens = text.split(/[\s,.;:!?'"“”‘’()[\]{}<>/\\|]+/u).filter(Boolean);
  const kept: string[] = [];
  const kinds = new Set<ItemKind>();
  const cats = (opts.categories ?? []).map((c) => ({ id: c.id, key: normalizeName(c.name) }));
  for (const t0 of tokens) {
    const lower = t0.toLowerCase();
    const t = stripParticle(lower, rules);
    const kindRule = rules.kinds.find((k) => k.re.test(t) || k.re.test(lower));
    if (kindRule) { kindRule.kinds.forEach((k) => kinds.add(k)); continue; }
    if (rules.stopwords.has(t) || rules.stopwords.has(lower)) continue;
    const cat = cats.find((c) => c.key === normalizeName(t));
    if (cat && !out.categoryHint) out.categoryHint = cat.id;
    kept.push(t);
  }
  out.words = [...new Set(kept)];
  if (kinds.size) out.kinds = [...kinds];
  out.semantic = out.words.join(' ') || base;
  return out;
}
