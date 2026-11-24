#!/usr/bin/env bash
# 전체 E2E (Day 57): 웹 빌드 → 빈 로컬 D1(마이그레이션) → 소유자 → wrangler dev(Cron 시험 켬) → full.py → 끄기
# 원격 바인딩 없이 돈다 (env.local: 가짜 LLM, hash 임베딩, D1 벡터). 로그인·내려받기 필요 없음.
# 쓰는 법: bash scripts/e2e/stack.sh [스크린샷 폴더]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
STATE="$(mktemp -d)"; OUT="${1:-/tmp/shots/full}"; PORT="${E2E_PORT:-8787}"
cd "$ROOT"
npm run build -w @dmi/web >/dev/null
cd apps/api
W=./node_modules/.bin/wrangler
"$W" d1 migrations apply dropmyinfo-local --local --env local --persist-to "$STATE" >/dev/null
SQL=$(DMI_OWNER_PASSWORD=password1 node ../../scripts/create-owner.mjs --email doyun@hoseo.ac.kr --name 도윤 --print)
"$W" d1 execute dropmyinfo-local --local --env local --persist-to "$STATE" --command "$SQL" >/dev/null
"$W" dev --env local --persist-to "$STATE" --port "$PORT" --ip 127.0.0.1 --test-scheduled > "$STATE/dev.log" 2>&1 &
DEV=$!
trap 'kill $DEV 2>/dev/null || true; rm -rf "$STATE"' EXIT
for _ in $(seq 1 60); do curl -sf "http://127.0.0.1:$PORT/api/health" >/dev/null && break; sleep 1; done
curl -sf "http://127.0.0.1:$PORT/api/health" >/dev/null || { tail -30 "$STATE/dev.log"; exit 1; }
cd "$ROOT"
python3 scripts/e2e/full.py "http://localhost:$PORT" "$OUT"
