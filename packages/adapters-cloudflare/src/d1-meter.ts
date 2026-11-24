/**
 * D1 질의 세기 (Day 58). 무료 플랜은 Worker 호출 한 번에 D1 질의 50번까지다.
 * 요청·Cron마다 새로 감싸, 남은 질의로 "지금 처리할지, Cron에 넘길지"를 정한다. batch는 문장 수만큼 센다.
 */
export interface D1Meter { readonly used: number; left(limit?: number): number }

export const D1_FREE_QUERIES = 50;

export function meterD1(db: D1Database): { db: D1Database; meter: D1Meter } {
  let used = 0;
  const raw = new WeakMap<object, D1PreparedStatement>();
  const wrapStmt = (s: D1PreparedStatement): D1PreparedStatement => {
    const p = new Proxy(s, {
      get(t, k) {
        if (k === 'bind') return (...a: unknown[]) => wrapStmt(t.bind(...a));
        if (k === 'run' || k === 'all' || k === 'first' || k === 'raw') {
          const f = Reflect.get(t, k) as (...a: unknown[]) => unknown;
          return (...a: unknown[]) => { used++; return f.apply(t, a); };
        }
        const v = Reflect.get(t, k) as unknown;
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      },
    });
    raw.set(p, s);
    return p;
  };
  const wrapped = new Proxy(db, {
    get(t, k) {
      if (k === 'prepare') return (sql: string) => wrapStmt(t.prepare(sql));
      if (k === 'batch') return (stmts: D1PreparedStatement[]) => { used += stmts.length; return t.batch(stmts.map((s) => raw.get(s) ?? s)); };
      const v = Reflect.get(t, k) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
    },
  });
  return { db: wrapped, meter: { get used() { return used; }, left: (limit = D1_FREE_QUERIES) => limit - used } };
}
