# Must 수용 테스트 표 (Day 35, M2)

Must 기능 요구사항마다 통과한 자동 테스트가 어디 있는지 적는다. 모두 `npm run check`(단위·계약·Worker 통합·화면)와 E2E 스크립트로 확인한다.
노트북에서만 할 수 있는 확인(실제 배포·실제 임베딩·실제 `claude -p`)은 `laptop-todo.md`에 따로 있다.

| FR | 요구사항 | 자동 테스트 | E2E (가짜 API 빌드) |
| --- | --- | --- | --- |
| FR-01 | 드래그 앤 드롭·파일 선택·붙여넣기·안드로이드 공유 | `apps/web/test/ingest-screen.test.tsx`, `pwa.test.tsx`(공유 → 저장, 매니페스트) | `must.py` 2단계(파일 선택), Day 13 드롭 측정, `pwa.py`(서비스 워커·공유 POST·오프라인 껍데기) |
| FR-02 | PDF·DOCX·HWP·HWPX·TXT·MD·이미지·URL | `packages/extractors/test/extractors.test.ts`, `ocr.test.ts`, `packages/core/test/url.test.ts`, `packages/adapters-cloudflare/test/page-fetcher.worker.test.ts` | `must.py`(PDF·DOCX) |
| FR-04 | 카톡 대화·이메일·유튜브 수집 | `packages/extractors/test/chat.test.ts`(안드로이드·아이폰·PC·영어 내보내기, 시스템 줄 제외, 30분 대화 묶음), `mail.test.ts`(쪼개진 인코딩 제목, EUC-KR, QP·HTML만, RFC 2231 첨부 이름), `chat-mail-screen.test.tsx`(찾으면 "2026-11-20 15:05 · 민아, 도윤", "자막 03:12"·그 장면 열기), `url.test.ts`(유튜브 주소 모양·자막 조각·자막 없어도 저장 성공), `video.worker.test.ts`(oEmbed·플레이어·자막, 막혀도 제목, 유튜브 밖 자막 주소 거절) | 실제 유튜브 자막 받기는 노트북·배포에서 (`laptop-todo.md`) |
| FR-05 | 드롭 즉시 처리 중 카드, 백그라운드 처리 | `ingest-screen.test.tsx`, `apps/api/test/cron.worker.test.ts` | `must.py` NFR-01 (0.03~0.08초) |
| FR-06 | 같은 파일은 다시 처리하지 않음 | `packages/core/test/ingest.test.ts`, `apps/api/test/items.worker.test.ts` | — |
| FR-07 | 본문·구조·표·쪽 번호 → Markdown | `extractors.test.ts`(PDF 표·쪽, DOCX 목록·표, HWPX 문단·표) | `must.py` 20쪽 PDF(쪽 20개 모두 위치 보존) |
| FR-08 | 이미지·스캔 PDF OCR | `packages/extractors/test/ocr.test.ts` | — |
| FR-09 | URL 본문 추출·사본 보관 | `url.test.ts`(SSRF 차단 포함), `page-fetcher.worker.test.ts` | — |
| FR-10 | AI 1회 호출로 제목·요약·분류·태그 | `packages/core/test/classify.test.ts`, `runner.test.ts`, `apps/runner/test/runner.test.ts` | `must.py` 3단계(가짜 AI) |
| FR-11 | 카테고리는 기존 목록에서, 최대 2단계 | `classify.test.ts`, `policy.test.ts` | — |
| FR-12 | AI 실패 시 규칙 기반 저장과 재시도 | `classify.test.ts`, `cron.worker.test.ts` | — |
| FR-13 | 조각과 원위치 | `packages/core/test/search.test.ts`(Chunker), `ingest.test.ts` | — |
| FR-14 | 조각 임베딩 | `embed.test.ts`, `packages/adapters-cloudflare/test/vectors.worker.test.ts` | — |
| FR-15 | 키워드 + 의미 하이브리드 검색 | `search-items.test.ts`, `apps/api/test/search.worker.test.ts`, `npm run eval` | `must.py` 4단계 |
| FR-16 | 시간·카테고리·형식 단어를 필터로 | `search.test.ts`(QueryParser), `search-items.test.ts` | — |
| FR-17 | 화면에서 고르는 필터 | `search-screen.test.tsx`, `library-screen.test.tsx` | — |
| FR-18 | 결과 카드(형광펜 발췌·쪽·원본 열기) | `search-screen.test.tsx`, `item-screen.test.tsx` | `must.py` 4단계(근거 형광펜) |
| FR-19 | 항목 상세(미리보기·본문·메타데이터·관련 5개) | `item-screen.test.tsx`, `packages/core/test/item.test.ts` | `must.py` 5단계 |
| FR-21 | 메타데이터 수정, 휴지통 30일 | `edit.test.ts`, `edit-screen.test.tsx`, `cron.worker.test.ts` | `must.py` 5단계(제목 수정) |
| FR-23 | 지식 우주 3D | `universe.test.ts`, `layout-math.test.ts`, `universe-layout.test.ts`, `universe-screen.test.tsx`, `apps/api/test/universe.worker.test.ts` | `universe.py`(3크기·패널·행성·WebGL 끔), `must.py` 6단계 |
| FR-25 | 1인칭 비행 (키보드·마우스, 휴대폰 숨김) | `flight.test.ts`(방향 이어받기·WASD·대각선 같은 빠르기·Shift·피치 제한·경계) | `flight.py`(움직임·속도 단계·조준점 별 → 패널·Esc는 비행만 끝·휴대폰 버튼 없음), 50fps는 노트북 GPU에서 |
| FR-26 | 카테고리 단위 공유 링크 | `share.test.ts`, `apps/api/test/shares.worker.test.ts`, `share-screen.test.tsx` | `share.py`, `must.py` 7단계 |
| FR-30 | AI 처리 방식 선택과 처리 큐 | `classify.test.ts`(getAiMode·라우팅), `queue.test.ts`, `settings-screen.test.tsx` | — |
| FR-31 | 전체 내보내기·복원 | `export.test.ts`(zip 파일 수·sha256 = 서버 목록, 이어 받기, 해시 다르면 실패, deflate zip 읽기), `export.worker.test.ts`, `restore.test.ts`(core: 메타데이터 그대로·분류 안 함·중복 건너뜀), `restore.test.tsx`(빈 계정에 복원하면 항목·카테고리·태그 그대로, 두 번째는 모두 건너뜀) | `scripts/backup/verify-local.sh`(D1 백업 → 빈 DB 복원이 같음) |
| FR-32 | 초대 코드 가입, 로그인·로그아웃 | `auth.test.ts`, `apps/api/test/auth.worker.test.ts`, `auth-screen.test.tsx` | `must.py` 1단계 |
| FR-33 | 내 것만 보기(사용자 격리) | 모든 계약 테스트의 "다른 사용자" 케이스(`packages/contracts`), `search-items.test.ts`, `shares.worker.test.ts`(범위 밖 404) | `share.py`(범위 밖 404) |
| FR-28 | 댓글 (주인·회원·손님) | `comments.test.ts`, 댓글 계약(`packages/contracts`), `shares.worker.test.ts`(범위 밖 404·회원 이름), `comments-screen.test.tsx`(스크립트가 글자 그대로) | — |
| FR-29 | AI 사용량 대시보드 | `usage.test.ts`(7일·공급자·저장 1건당·검색당 LLM 0·아낀 호출), DailyCounters·UsageLedger 계약, `admin.worker.test.ts`(D1 합계), `usage-screen.test.tsx`(화면 숫자 = 기록 합계) | — |
| FR-34 | 초대 코드·회원 목록·사용량·정지 | `admin.test.ts`, `usage.test.ts`(회원 표 숫자), `apps/api/test/admin.worker.test.ts`, `admin-screen.test.tsx`, `usage-screen.test.tsx` | — |
| FR-35 | 회원별 AI 한도와 저하 | `policy.test.ts`, `classify.test.ts`(30건·뉴런 예산) | — |
| FR-36 | 배포 주소 접속, 새 가입 막기 | `admin.worker.test.ts`(가입 막기), `health.test.ts` | 배포는 노트북에서 (`laptop-todo.md`) |
| FR-37 | 비밀번호 바꾸기·회원 탈퇴 | `account.test.ts`(모든 저장소 0건·Cron 이어 지우기·다른 사람 것 그대로), `account.worker.test.ts`(D1 모든 표를 훑어 0건, KV 원본 0개, 공유 링크 404), `account-screen.test.tsx` | — |

## 비기능 1차 측정

| NFR | 목표 | 측정 (이 작업 환경) | 남은 확인 |
| --- | --- | --- | --- |
| NFR-01 | 드롭 후 1초 안에 처리 중 카드 | 0.03~0.08초 (3크기 × 2언어, `must.py`) | 배포 주소에서 한 번 더 |
| NFR-02 | 20쪽 PDF 60초 안에 처리 | 브라우저 쪽(추출·조각 40개·업로드) 1.24초, 20쪽 위치 모두 보존 | 서버 쪽(분류·임베딩)은 실제 Workers AI로 노트북에서 |
| NFR-03 | 1만 개에서 검색 1초 | 8.8ms (`docs/eval/latency-10k.md`) | 실제 D1·Vectorize로 |
| NFR-04 | 지식 우주 50fps | SwiftShader(CPU)에서 별 100개·5,000개 모두 9~16fps → 병목은 별 수가 아님 (`docs/eval/universe-fps.md`) | 노트북 GPU로 |
| NFR-05~07 | 무료 한도 안에서 동작 | 모든 호출이 D1 질의 50번 안, 하루 올리기 600건(D1 쓰기에서 거꾸로), 뉴런 8,000·9,000에서 저하 (`docs/eval/free-limits.md`, `limits.worker.test.ts`) | 실제 대시보드 지표와 비교 |
| NFR-08 | 프롬프트 주입 | 자료 칸을 벗어나지 못함·엉뚱한 출력은 잘림·러너 도구 끔 (`injection.test.ts`) | — |
| NFR-09 | 보안 헤더 | 화면 CSP(스크립트 우리 것만, eval 없음, frame-ancestors none)·HSTS, API는 sandbox CSP. 진짜 Worker E2E에서 PDF 뷰어·OCR(wasm)이 CSP 아래에서 동작 (`headers.test.ts`, `full.py`) | 배포 주소에서 securityheaders.com 확인 |
| 성공 지표 | 분류를 고친 비율·저장 1건당 토큰 | 설정 → 사용량에 표시 (`correctionStats`, `perSave`) | 시연 데이터로 수치 기록 |

## 다시 돌리는 법

```bash
npm run check                                   # 린트·타입·의존 규칙·테스트
cd apps/web && VITE_API=mock npx vite build --outDir /tmp/webmock && npx vite preview --outDir /tmp/webmock --port 4173 &
python3 scripts/e2e/must.py                     # Must 시나리오 3크기 × 2언어
python3 scripts/e2e/universe.py                 # 지식 우주 (3크기·패널·행성·WebGL 끔·5,000개)
python3 scripts/e2e/share.py                    # 게스트 화면 (범위 밖 404)
```

## 다국어·접근성 점검 (Day 51, M3)

`python3 scripts/e2e/audit.py http://127.0.0.1:4173` — 3크기(360·768·1440) × ko·en·가짜 언어 × 라이트·다크, 9개 화면(로그인·홈·찾기·라이브러리·상세·설정·받은 자료함·휴지통·손님 공유).
검사: 가로 넘침, 잘린 글, 화면 밖 요소, 대비(4.5:1·큰 글 3:1), 이름 없는 버튼·링크·입력, alt 없는 이미지, 중복 id, 양수 tabindex, 키보드 포커스 표시, `<html lang>`, `<main>`.
결과: **문제 있는 화면 0** (처음 135 → 대비 토큰·어두운 화면의 고정 색·설정 격자·하단 탭 줄바꿈을 고침). 가짜 언어 카탈로그는 `packages/i18n/test/pseudo.test.ts`가 ICU 문법을 지키는지 확인.


## 전체 E2E (Day 57)

`bash scripts/e2e/stack.sh` — 진짜 Worker(`wrangler dev --env local`, 로컬 D1·KV, 가짜 LLM·hash 임베딩)와 빌드한 웹으로
초대 가입 → 드롭(PDF·DOCX)·AI 정리(Cron) → 검색·근거·편집 → "찾은 자료로 요약해줘"(근거 번호) → 지식 우주 → 공유 링크를 로그인 없는 브라우저에서 + 전체 내보내기 zip,
화면 3크기(1440·768·360) × ko·en = 6조합 **모두 통과**. CI(`.github/workflows/check.yml`의 e2e)에서도 같은 스크립트를 돌리고 스크린샷을 남긴다.
이때 찾은 버그: 영어 질문의 "message"가 대화 종류 필터가 되어 0건 → 내용과 헷갈리는 종류 낱말(message·page·word·표·대화·발표 등)을 뺐다(회귀 테스트 `search.test.ts`). 카테고리 "전체"가 영어에서 "Any time"으로 보이던 것도 고쳤다.
