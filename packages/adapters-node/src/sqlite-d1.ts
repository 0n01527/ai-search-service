/**
 * Node 내장 SQLite(node:sqlite) 위에 D1과 같은 모양의 얇은 층.
 * D1 SQL 어댑터(adapters-cloudflare)를 고치지 않고 내 PC에서 그대로 쓰고, 같은 계약 테스트를 통과시킨다 (설계서 L-03).
 */
import type { DatabaseSync, StatementSync } from 'node:sqlite';

type Value = null | number | bigint | string | Uint8Array;

/** D1처럼: boolean → 0/1, undefined → null, ArrayBuffer·뷰 → Uint8Array */
function toSql(v: unknown): Value {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (typeof v === 'number' || typeof v === 'bigint' || typeof v === 'string') return v;
  return String(v);
}
/** D1처럼: BLOB은 ArrayBuffer로 돌려준다 (Float32Array(buf)가 바이트를 다시 해석하도록) */
function fromRow(r: Record<string, unknown>): Record<string, unknown> {
  for (const k of Object.keys(r)) {
    const v = r[k];
    if (v instanceof Uint8Array) r[k] = v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength);
  }
  return r;
}

class Stmt {
  constructor(private db: DatabaseSync, readonly sql: string, private params: Value[] = []) {}
  bind(...args: unknown[]): Stmt { return new Stmt(this.db, this.sql, args.map(toSql)); }
  private prep(): StatementSync { return this.db.prepare(this.sql); }
  async all<T = Record<string, unknown>>() { return this.allSync<T>(); }
  allSync<T>() {
    const rows = this.prep().all(...this.params) as Record<string, unknown>[];
    return { results: rows.map(fromRow) as T[], success: true, meta: { changes: 0, duration: 0 } };
  }
  async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
    const r = this.prep().get(...this.params) as Record<string, unknown> | undefined;
    if (!r) return null;
    const row = fromRow(r);
    return (col ? (row[col] ?? null) : row) as T | null;
  }
  async run() { return this.runSync(); }
  runSync() {
    const s = this.prep();
    // RETURNING이 있는 문장은 행도 돌려준다
    if (/\breturning\b/iu.test(this.sql)) {
      const rows = (s.all(...this.params) as Record<string, unknown>[]).map(fromRow);
      return { results: rows, success: true, meta: { changes: rows.length, last_row_id: 0, duration: 0 } };
    }
    const r = s.run(...this.params);
    return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid), duration: 0 } };
  }
  async raw<T = unknown[]>(): Promise<T[]> {
    const rows = this.prep().all(...this.params) as Record<string, unknown>[];
    return rows.map((r) => Object.values(fromRow(r))) as T[];
  }
  /** batch 안에서: 읽는 문장은 행을, 쓰는 문장은 변경 수를 */
  exec() { return /^\s*(select|with|pragma)\b/iu.test(this.sql) ? this.allSync() : this.runSync(); }
}

export interface D1Like {
  prepare(sql: string): Stmt;
  batch(stmts: Stmt[]): Promise<ReturnType<Stmt['exec']>[]>;
  exec(sql: string): Promise<{ count: number; duration: number }>;
}

/** 모든 batch는 한 트랜잭션: 하나라도 실패하면 전부 되돌린다 (D1과 같음) */
export function sqliteD1(db: DatabaseSync): D1Like {
  return {
    prepare: (sql) => new Stmt(db, sql),
    async batch(stmts) {
      db.exec('BEGIN');
      try {
        const out = stmts.map((s) => s.exec());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    async exec(sql) { db.exec(sql); return { count: 1, duration: 0 }; },
  };
}
