#!/usr/bin/env node
/**
 * D1 백업 (NFR-14): 모든 표의 행을 INSERT 문으로 .sql 파일에 담는다.
 *
 * 왜 `wrangler d1 export`를 쓰지 않나: export는 가상 표(FTS5)가 있는 DB를 지원하지 않는다.
 * 우리 DB에는 chunks_fts(키워드 검색)가 있으므로, 일반 표만 `wrangler d1 execute --json`으로 읽어 쓴다.
 * chunks_fts는 chunks에 넣을 때 트리거가 다시 만든다.
 *
 * 쓰는 법 (apps/api에서 wrangler를 부른다):
 *   node scripts/backup/d1-backup.mjs --remote                      # 배포 DB (노트북에서 wrangler login 뒤)
 *   node scripts/backup/d1-backup.mjs --local --persist-to /tmp/d1  # 로컬 개발 DB
 *   옵션: --db <이름> (기본 remote=dropmyinfo, local=dropmyinfo-local)  --out <폴더> (기본 backups/)
 *
 * 복원은 docs/backup.md: 빈 DB에 마이그레이션 → 이 파일을 `wrangler d1 execute --file`.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const api = join(root, 'apps/api');
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };

const remote = flag('--remote');
if (remote === flag('--local')) { console.error('--remote 또는 --local 중 하나를 주세요'); process.exit(2); }
const db = opt('--db', remote ? 'dropmyinfo' : 'dropmyinfo-local');
const out = resolve(opt('--out', join(root, 'backups')));
const persist = opt('--persist-to');
const PAGE = 500;

const wranglerBin = join(api, 'node_modules/.bin/wrangler');
function query(sql) {
  const a = ['d1', 'execute', db, remote ? '--remote' : '--local', '--json', '--command', sql];
  if (!remote) a.push('--env', 'local');
  if (persist) a.push('--persist-to', persist);
  const txt = execFileSync(wranglerBin, a, { cwd: api, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 });
  const parsed = JSON.parse(txt.slice(txt.indexOf('[')));
  return parsed[0].results;
}

const q = (s) => `'${String(s).replaceAll("'", "''")}'`;
const ident = (s) => `"${s.replaceAll('"', '""')}"`;

/** 백업할 표: 내부 표·가상 표(FTS5)와 그 그림자 표는 뺀다 */
function tables() {
  const all = query("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name");
  const virtual = all.filter((t) => /CREATE VIRTUAL TABLE/iu.test(t.sql ?? '')).map((t) => t.name);
  return all.map((t) => t.name).filter((n) =>
    !n.startsWith('sqlite_') && !n.startsWith('_cf_') && n !== 'd1_migrations' && !virtual.some((v) => n === v || n.startsWith(`${v}_`)));
}

function dumpTable(name, lines) {
  const cols = query(`PRAGMA table_info(${ident(name)})`);
  // BLOB(벡터 등)은 hex로 읽어 X'..'로 쓴다
  const sel = cols.map((c) => (/BLOB/iu.test(c.type) ? `hex(${ident(c.name)}) AS ${ident(c.name)}` : ident(c.name))).join(', ');
  const blob = new Set(cols.filter((c) => /BLOB/iu.test(c.type)).map((c) => c.name));
  let n = 0;
  for (let off = 0; ; off += PAGE) {
    const rows = query(`SELECT ${sel} FROM ${ident(name)} ORDER BY rowid LIMIT ${PAGE} OFFSET ${off}`);
    for (const r of rows) {
      const vals = cols.map((c) => {
        const v = r[c.name];
        if (v === null || v === undefined) return 'NULL';
        if (blob.has(c.name)) return `X'${v}'`;
        if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
        return q(v);
      });
      lines.push(`INSERT INTO ${ident(name)} (${cols.map((c) => ident(c.name)).join(', ')}) VALUES (${vals.join(', ')});`);
      n++;
    }
    if (rows.length < PAGE) break;
  }
  return n;
}

const started = new Date();
const lines = [
  `-- DropMyInfo D1 백업 ${started.toISOString()} (${remote ? 'remote' : 'local'}:${db})`,
  '-- 복원: 빈 DB에 마이그레이션을 먼저 적용한 뒤 이 파일을 실행 (docs/backup.md)',
  'PRAGMA defer_foreign_keys = true;',
];
const counts = {};
for (const t of tables()) counts[t] = dumpTable(t, lines);
mkdirSync(out, { recursive: true });
const file = join(out, `d1-${db}-${started.toISOString().slice(0, 19).replaceAll(':', '')}.sql`);
writeFileSync(file, `${lines.join('\n')}\n`);
writeFileSync(`${file}.counts.json`, `${JSON.stringify(counts, null, 2)}\n`);
console.log(JSON.stringify({ file, counts }));
