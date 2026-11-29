#!/usr/bin/env bash
# 전체 E2E: 화면·러너·서버 빌드 → 크기·언어 조합마다 빈 데이터 폴더로 내 PC판 서버(Docker 안과 같은 코드) → full.py → 끄기
# 가짜 LLM(규칙)·해시 임베딩이라 인터넷·Claude 없이 돈다. 작업 루프는 1초마다. 계정은 하나라 조합마다 서버를 새로 띄운다.
# 쓰는 법: bash scripts/e2e/stack.sh [스크린샷 폴더]   (E2E_ONLY=1440-ko 처럼 하나만)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${1:-/tmp/shots/full}"; PORT="${E2E_PORT:-8787}"
cd "$ROOT"
npm run build:server >/dev/null
TAGS="${E2E_ONLY:-1440-ko 1440-en 768-ko 768-en 360-ko 360-en}"
FAIL=0
for TAG in $TAGS; do
  STATE="$(mktemp -d)"
  DATA_DIR="$STATE" PORT="$PORT" DMI_LLM=fake DMI_JOB_INTERVAL_MS=1000 PBKDF2_ITERATIONS=1000 \
    DMI_OWNER_EMAIL=doyun@hoseo.ac.kr DMI_OWNER_PASSWORD=password1 DMI_OWNER_NAME=도윤 VIDEO_FETCH=off \
    node --no-warnings=ExperimentalWarning apps/server/dist/server.mjs > "$STATE/server.log" 2>&1 &
  SRV=$!
  for _ in $(seq 1 30); do curl -sf "http://127.0.0.1:$PORT/api/health" >/dev/null && break; sleep 0.5; done
  E2E_RUNTIME=node E2E_ONLY="$TAG" python3 scripts/e2e/full.py "http://localhost:$PORT" "$OUT" || FAIL=1
  kill $SRV 2>/dev/null || true; wait $SRV 2>/dev/null || true
  rm -rf "$STATE"
done
exit $FAIL
