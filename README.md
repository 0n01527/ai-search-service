# DropMyInfo — 나만의 검색엔진

파일·링크·메모·카톡 대화·메일을 **던져 두면** AI가 제목·요약·카테고리·태그를 붙여 정리하고,
나중에 **말로 찾으면** 원문의 그 위치(쪽·슬라이드·시각·누가 말했는지)를 근거와 함께 보여 주는 개인 자료 서비스.
생성형 AI와 서비스 개발 기말 프로젝트.

- **추가 비용 0원**: Cloudflare 무료 플랜 + Claude Pro 구독(노트북 러너)만. 유료 API 키를 쓰지 않는다.
- **검색에 LLM 없음**: 키워드(FTS5) + 의미(임베딩) 검색. LLM은 저장할 때 한 번, "요약해줘"라고 할 때만.
- **원본은 그대로**: AI는 메타데이터만 만든다. 전체 내보내기 zip으로 언제든 가져갈 수 있다.

| 화면 | 하는 일 |
| --- | --- |
| 찾기 | 드롭·붙여넣기·안드로이드 공유로 넣기, "지난주 받은 소켓 PDF" 같은 말로 찾기, 근거 발췌, 찾은 자료로 요약 |
| 라이브러리 | 카테고리 나무, 여러 개 골라 다시 분류, 받은 자료함(손님이 보낸 것), 휴지통 |
| 지식 우주 | 자료를 별로: 비슷한 자료가 가까이, 성단 = 카테고리, 타임라인, 1인칭 비행 |
| 설정·사용량 | AI 처리 방식, 7일 사용량(호출·토큰·뉴런), 공유 링크, 내보내기·복원, 계정, (소유자) 초대·회원 |

## 구조

```
apps/
  web/        React 19 화면 (Vite). 텍스트 추출·OCR·zip·우주 배치는 브라우저에서
  api/        Cloudflare Worker (Hono) — HTTP 어댑터, Cron, 조립(container.ts)
  runner/     노트북 러너: 소유자 자료 분류·요약을 claude -p(Pro 구독)로, HWP 추출
packages/
  core/       도메인·포트·유스케이스 (외부 라이브러리 import 없음)
  contracts/  포트 계약 테스트 — 모든 어댑터가 같은 테스트를 통과
  adapters-cloudflare/  D1·KV·Vectorize·Workers AI·HTMLRewriter·유튜브
  adapters-local/       메모리 어댑터 (테스트·가짜 API)
  extractors/ PDF·DOCX·PPTX·XLSX·CSV·HWP(X)·카톡·메일·OCR
  api-contract/ zod 스키마 (웹·API 공용)
  i18n/       ko·en 문구 (ICU), 가짜 언어
docs/  design.md(설계서) · plan.md(60일 계획) · acceptance.md(받아들이기 기준) · operations.md(운영) · backup.md · eval/
```

설계 원칙(P1~P13)과 작업 규칙은 [`CLAUDE.md`](CLAUDE.md), 구조와 결정은 [`docs/design.md`](docs/design.md).

## 처음 실행 (로컬, 로그인·키 필요 없음)

필요한 것: Node 22 이상, (E2E만) Python 3.11+ 와 `pip install playwright && python -m playwright install chromium`.

```bash
npm ci
npm run check                        # 린트·타입·의존 규칙·단위·Worker 테스트 (약 1분)

# 로컬 서버: 로컬 D1·KV, 가짜 LLM, hash 임베딩 (원격 바인딩 없음)
npm run db:migrate:local -w @dmi/api
DMI_OWNER_PASSWORD='password1' node scripts/create-owner.mjs --email me@example.com --name 도윤 --local
npm run dev                          # 웹 빌드 → http://localhost:8787
```

`http://localhost:8787`에서 위 계정으로 로그인한다 (`127.0.0.1`이 아니라 `localhost`여야 `__Host-` 쿠키가 http에서도 붙는다).
Cron(작업 처리)은 `wrangler dev`가 자동으로 돌리지 않는다. 저장 직후 같은 요청에서 처리하는 몫이 대부분이지만, 긴 문서처럼 Cron으로 미룬 일은 이렇게 한 번 돌린다:

```bash
curl -X POST -H 'content-type: application/json' -d '{"cron":"*/2 * * * *"}' \
  'http://127.0.0.1:8787/cdn-cgi/local/explorer/api/local/scheduled?worker=dropmyinfo-local'
```

화면만 볼 때는 서버 없이 가짜 API로:

```bash
cd apps/web && VITE_API=mock npx vite      # 계정 doyun@hoseo.ac.kr / password1, 초대 코드 HOSEO-7K2F
```

## 테스트와 점검

| 명령 | 무엇 |
| --- | --- |
| `npm run check` | 커밋 전에 반드시. CI(`.github/workflows/check.yml`)도 같은 것 |
| `npm run e2e` | 진짜 Worker로 핵심 시나리오 6개 × 3크기 × ko·en (`scripts/e2e/stack.sh`) |
| `python3 scripts/e2e/audit.py <주소>` | 넘침·대비·접근성 (가짜 API 빌드) |
| `bash scripts/backup/verify-local.sh` | D1 백업 → 빈 DB 복원이 같은지 |
| `npm run eval` | 검색 품질 평가 |

## 배포 (Cloudflare 무료 플랜)

처음 한 번만 하는 일은 [`docs/operations.md`](docs/operations.md)의 "처음 배포"를 그대로 따른다. 요약:

```bash
cd apps/api
npx wrangler login                                   # 브라우저 OAuth (직접)
npx wrangler d1 create dropmyinfo                    # 나온 id를 wrangler.jsonc에
npx wrangler kv namespace create BLOBS               # 나온 id를 wrangler.jsonc에
npx wrangler vectorize create chunks-eg2-256 --dimensions=256 --metric=cosine
npx wrangler d1 migrations apply dropmyinfo --remote
openssl rand -base64 36 | npx wrangler secret put RUNNER_TOKEN
npm run deploy                                       # 웹 빌드 + wrangler deploy
DMI_OWNER_PASSWORD='…' node ../../scripts/create-owner.mjs --email me@example.com --name 도윤 --remote
```

## 노트북 러너 (소유자 자료의 AI를 구독으로)

```bash
cp runner.env.example runner.env    # DMI_URL, RUNNER_TOKEN 채우기 (커밋하지 않음)
claude -p "안녕" --output-format json --model haiku --tools ""   # Pro 로그인 확인
docker compose up -d runner         # 또는: bash scripts/runner/install-autostart.sh (Docker 없이, 로그인하면 자동 시작)
```

러너가 꺼져 있으면 소유자 자료는 "AI 정리 대기"로 기다렸다가 켜지면 처리된다 (설정에서 Workers AI로 바꿀 수도 있다). 회원 자료는 러너로 가지 않는다.

## 문서

- [운영(배포·비밀값·장애 대응)](docs/operations.md) · [백업과 복원](docs/backup.md)
- [받아들이기 기준과 측정](docs/acceptance.md) · [무료 한도 리허설](docs/eval/free-limits.md)
- [노트북에서 남은 할 일](docs/laptop-todo.md)
