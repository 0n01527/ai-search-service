#!/usr/bin/env bash
# 백업 → 빈 DB에 복원 → 같은지 확인 (로컬 D1만, 로그인 필요 없음). NFR-14 검증용
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
API="$ROOT/apps/api"
W="$API/node_modules/.bin/wrangler"
SRC="$(mktemp -d)"; DST="$(mktemp -d)"; OUT="$(mktemp -d)"
trap 'rm -rf "$SRC" "$DST" "$OUT"' EXIT
run() { (cd "$API" && "$W" d1 "$@" --local --env local 2>/dev/null); }
q() { run execute dropmyinfo-local --persist-to "$1" --json --command "$2" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s.slice(s.indexOf("[")));console.log(JSON.stringify(j[0].results))})'; }

run migrations apply dropmyinfo-local --persist-to "$SRC" >/dev/null
run migrations apply dropmyinfo-local --persist-to "$DST" >/dev/null
# 따옴표·줄바꿈·한글·BLOB·FTS 트리거가 걸린 표까지 넣는다
run execute dropmyinfo-local --persist-to "$SRC" --command "
INSERT INTO users (id, email, display_name, role, locale, status, password_hash, created_at) VALUES ('u1', 'o@ex.com', '도윤 ''O''', 'owner', 'ko', 'active', 'pbkdf2\$x', 1);
INSERT INTO categories (id, user_id, name, parent_id, color, created_at) VALUES ('c1', 'u1', '네트워크', NULL, '#123456', 1);
INSERT INTO items (id, user_id, kind, title, file_name, mime, size, sha256, status, summary_short, summary_long, doc_type, category_id, tags, entities, memo, user_edited, text_length, created_at, updated_at) VALUES ('i1', 'u1', 'pdf', 'UDP 강의', 'udp.pdf', 'application/pdf', 10, 'aa', 'ready', '요약', '첫 줄
둘째 줄', 'lecture', 'c1', '[\"UDP\"]', '[]', 'It''s 메모', '{}', 9, 1, 2);
INSERT INTO chunks (id, item_id, user_id, ord, text, locator) VALUES ('i1:0', 'i1', 'u1', 0, 'UDP 소켓은 데이터 경계가 있다', '{\"page\":1}');
INSERT INTO vectors (user_id, id, item_id, kind, vec) VALUES ('u1', 'item:i1', 'i1', 'item', X'0000803F000000400000404000008040');
" >/dev/null
node "$ROOT/scripts/backup/d1-backup.mjs" --local --persist-to "$SRC" --out "$OUT" > "$OUT/result.json"
FILE=$(node -e 'console.log(require(process.argv[1]).file)' "$OUT/result.json")
run execute dropmyinfo-local --persist-to "$DST" --file "$FILE" >/dev/null

for sql in \
  "SELECT id, display_name FROM users" \
  "SELECT id, title, summary_long, memo, tags FROM items" \
  "SELECT id, name FROM categories" \
  "SELECT hex(vec) AS v FROM vectors" \
  "SELECT c.id FROM chunks_fts f JOIN chunks c ON c.rowid = f.rowid WHERE chunks_fts MATCH '\"경계가\"'"; do
  a=$(q "$SRC" "$sql"); b=$(q "$DST" "$sql")
  if [ "$a" != "$b" ]; then echo "다름: $sql"; echo " 원본 $a"; echo " 복원 $b"; exit 1; fi
  echo "같음: $sql → $b"
done
echo "백업·복원 확인 끝: $(node -e 'console.log(JSON.stringify(require(process.argv[1]).counts))' "$OUT/result.json")"
