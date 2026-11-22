# 실험 기록 (구현 계획서 Day 3~4)

## Day 3 ① 저장·인증 — 2026-11-22, 로컬(Miniflare D1, Node 22 WebCrypto)

| 질문 | 결과 | 결정 |
| --- | --- | --- |
| FTS5 trigram이 한국어 3글자 이상을 찾는가 | `"디스크립터"` MATCH 1건 | 키워드 검색은 FTS5 trigram으로 한다 |
| 2글자 검색어도 찾는가 | `"경계"` MATCH 0건, LIKE 1건 | 3글자 미만 단어는 `LIKE` 보완 질의를 함께 쓴다 (`apps/api/test/experiment-fts.worker.test.ts`) |
| 조각 1개를 넣을 때 쓰기 행 수 | 로컬 보고값: 본문 1행 + FTS 1행 | 문서 1건(조각 ≤ 200개)은 쓰기 약 400행 이하. 원격 D1의 실제 `rows_written`은 노트북 배포 후 다시 잰다 |
| PBKDF2-SHA256 CPU 시간 | 1만 회 1.5ms, 5만 회 6.3ms, 10만 회 12.4ms | 무료 플랜 요청당 CPU 10ms 안에 들도록 **5만 회**로 시작. 해시 문자열에 반복 수를 남겨 나중에 로그인할 때 올린다(D-37) |

PBKDF2 5만 회는 OWASP 권장(60만 회)보다 낮다. 그래서 로그인 횟수 제한(Day 9)을 반드시 함께 넣는다.

## Day 4 ② AI 경로 — 노트북에서 실행

`scripts/experiments/`의 스크립트로 잰다. 결과가 나오면 이 표를 채우고, 다르면 `wrangler.jsonc`의 설정값만 바꾼다.

| 질문 | 스크립트 | 결과 |
| --- | --- | --- |
| embeddinggemma-2(256차원)와 bge-m3의 한국어 검색 품질 | `embed-compare.mjs` | 대기 |
| 회원용 Workers AI LLM이 JSON을 안정적으로 내는가 | `member-llm-json.mjs` | 대기 |
| Docker 안 `claude -p`가 setup-token으로 동작하는가 | `claude-p-check.sh` | 대기 |
