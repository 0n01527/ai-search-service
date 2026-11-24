import type { User } from '../domain/types';
import { utcDay } from '../domain/util';
import type { DailyCounters, ItemRepository, UsageLedger, UserRepository } from '../ports/storage';
import type { Clock } from '../ports/system';
import { LIMITS } from '../policy/limits';

/**
 * 사용량 대시보드 (FR-29). 숫자는 모두 `ai_usage`(호출 한 건씩)와 `usage_daily`(하루 합계)에서만 온다.
 * D1 조회는 기간 합계 두 번이면 끝난다 (무료 플랜 호출당 50회 한도).
 */
export interface UsageDeps { usage: UsageLedger; counters: DailyCounters; items: ItemRepository; clock: Clock }

export interface UsageDay { day: string; calls: number; inputTokens: number; outputTokens: number; neurons: number; saves: number; searches: number }
export interface UsageReport {
  from: string;
  to: string;
  days: UsageDay[];
  providers: { provider: string; calls: number; inputTokens: number; outputTokens: number; neurons: number }[];
  purposes: { purpose: string; calls: number; inputTokens: number; outputTokens: number }[];
  totals: { calls: number; inputTokens: number; outputTokens: number; neurons: number; saves: number; searches: number; dupSaves: number; cacheHits: number };
  /** 저장 1건당 AI 호출·토큰 (저장이 없으면 null) */
  perSave: { calls: number; tokens: number } | null;
  /** 검색 1건당 LLM 호출 (검색 경로에는 LLM이 없다: 0이어야 한다) */
  perSearchLlmCalls: number | null;
  items: number;
  bytes: number;
  /** 성공 지표: AI가 정리한 것 중 사람이 제목·카테고리를 고친 비율 (낮을수록 분류가 잘 맞음) */
  corrections: { classified: number; edited: number };
}

const DAY_MS = 86_400_000;
const round1 = (n: number) => Math.round(n * 10) / 10;
/** 저장할 때 드는 호출 (분류·임베딩). 답변·검색은 저장 1건당 평균에 넣지 않는다 */
const SAVE_PURPOSES = new Set(['classify', 'embed']);

export function lastDays(now: number, n: number): string[] {
  return Array.from({ length: n }, (_, k) => utcDay(now - (n - 1 - k) * DAY_MS));
}

export async function getUsage(d: UsageDeps, user: User, opts: { days?: number } = {}): Promise<UsageReport> {
  const n = Math.min(Math.max(Math.trunc(opts.days ?? 7), 1), 31);
  const days = lastDays(d.clock.now(), n);
  const from = days[0]!, to = days[days.length - 1]!;
  const [rows, daily, stats, corrections] = await Promise.all([d.usage.range(user.id, from, to), d.counters.range(user.id, from, to), d.items.stats(user.id), d.items.correctionStats(user.id)]);

  const byDay = new Map<string, UsageDay>(days.map((day) => [day, { day, calls: 0, inputTokens: 0, outputTokens: 0, neurons: 0, saves: 0, searches: 0 }]));
  const providers = new Map<string, UsageReport['providers'][number]>();
  const purposes = new Map<string, UsageReport['purposes'][number]>();
  let saveCalls = 0, saveTokens = 0, searchLlm = 0;
  for (const r of rows) {
    const dd = byDay.get(r.day);
    if (dd) { dd.calls += r.calls; dd.inputTokens += r.inputTokens; dd.outputTokens += r.outputTokens; dd.neurons += r.neurons; }
    const p = providers.get(r.provider) ?? { provider: r.provider, calls: 0, inputTokens: 0, outputTokens: 0, neurons: 0 };
    p.calls += r.calls; p.inputTokens += r.inputTokens; p.outputTokens += r.outputTokens; p.neurons += r.neurons;
    providers.set(r.provider, p);
    const q = purposes.get(r.purpose) ?? { purpose: r.purpose, calls: 0, inputTokens: 0, outputTokens: 0 };
    q.calls += r.calls; q.inputTokens += r.inputTokens; q.outputTokens += r.outputTokens;
    purposes.set(r.purpose, q);
    if (SAVE_PURPOSES.has(r.purpose)) { saveCalls += r.calls; saveTokens += r.inputTokens + r.outputTokens; }
    if (r.purpose === 'search') searchLlm += r.calls;
  }
  let dupSaves = 0, cacheHits = 0;
  for (const c of daily) {
    const dd = byDay.get(c.day);
    if (dd) { dd.saves += c.uploads; dd.searches += c.searches; }
    dupSaves += c.dupSaves; cacheHits += c.cacheHits;
  }
  const list = [...byDay.values()].map((x) => ({ ...x, neurons: round1(x.neurons) }));
  const sum = (f: keyof Omit<UsageDay, 'day'>) => list.reduce((s, x) => s + x[f], 0);
  const totals = { calls: sum('calls'), inputTokens: sum('inputTokens'), outputTokens: sum('outputTokens'), neurons: round1(sum('neurons')), saves: sum('saves'), searches: sum('searches'), dupSaves, cacheHits };
  return {
    from, to, days: list,
    providers: [...providers.values()].map((p) => ({ ...p, neurons: round1(p.neurons) })).sort((a, b) => b.calls - a.calls || a.provider.localeCompare(b.provider)),
    purposes: [...purposes.values()].sort((a, b) => b.calls - a.calls || a.purpose.localeCompare(b.purpose)),
    totals,
    perSave: totals.saves ? { calls: round1(saveCalls / totals.saves), tokens: Math.round(saveTokens / totals.saves) } : null,
    perSearchLlmCalls: totals.searches ? searchLlm / totals.searches : null,
    items: stats.count, bytes: stats.bytes,
    corrections,
  };
}

/** 관리자 회원 표의 숫자 (자료 수·저장 공간·오늘 AI). 회원 수와 상관없이 D1 세 번 */
export interface MemberUsage { items: number; bytes: number; storageCap: number; aiCallsToday: number; aiCallsCap: number | null }
export async function memberUsage(d: Pick<UsageDeps, 'counters' | 'items' | 'clock'> & { users: UserRepository }): Promise<Map<string, MemberUsage>> {
  const today = utcDay(d.clock.now());
  const [users, stats, counts] = await Promise.all([d.users.list(), d.items.statsAll(), d.counters.range(null, today, today)]);
  const calls = new Map(counts.map((c) => [c.userId, c.aiCalls]));
  return new Map(users.map((u) => {
    const s = stats.get(u.id) ?? { count: 0, bytes: 0 };
    return [u.id, { items: s.count, bytes: s.bytes, storageCap: LIMITS.storageBytes[u.role], aiCallsToday: calls.get(u.id) ?? 0, aiCallsCap: u.role === 'member' ? LIMITS.memberAiCallsPerDay : null }];
  }));
}
