# 설계 요약 — 나만의 취업 준비 워크스페이스

> 원본(그림 포함, 최신): [DropMyInfo 설계서](https://claude.ai/artifact/T4UzUE2JUviPTdu5sSNUqn) · 요구사항: [SRS + PRD v1.0](https://claude.ai/artifact/3wZxT4cbovnVdwrajysRRg)
> 이 파일은 코드와 같이 바뀌는 요약이다. 원본과 다르면 코드가 맞고, 원본을 고친다. 지난 판(Cloudflare 검색 서비스)은 `docs/archive/`.

## 1. 실행 모양

| 무엇 | 어떻게 |
| --- | --- |
| 배포 | 내 PC의 Docker: 이미지 1개(`Dockerfile`, node:22-bookworm-slim), 컨테이너 1개, 볼륨 `dmi-data:/data`, `127.0.0.1:8787`만 연다. 읽기 전용 루트·tmpfs `/tmp`·no-new-privileges |
| 서버 | `apps/server`: Node http가 Hono 앱(`apps/api`)과 웹 정적 파일을 한 포트로. CSP는 `_headers`를 읽어 붙인다 |
| 데이터 | SQLite(`node:sqlite`, FTS5 trigram). D1 호환 층(`sqliteD1`) 위에서 기존 D1 SQL 어댑터를 그대로 쓴다. 원본 파일은 `/data/files`, DB는 `/data/dmi.sqlite` |
| 작업 | 서버 안 작업 루프(기본 5초): 링크 받기·임베딩·분류·`career`(규칙 해석) |
| AI | 러너 자식 프로세스가 `claude -p`를 부른다 (`CLAUDE_CODE_OAUTH_TOKEN`, 도구 끔). 토큰이 없으면 규칙만. `ANTHROPIC_API_KEY`가 있으면 시작하지 않음 |
| 임베딩 | 컨테이너 안 `multilingual-e5-small`(q8, 384차원, 이미지에 포함, 외부 다운로드 없음) |
| 사용자 | 나 하나. 첫 실행 때 `.env`의 이메일·비밀번호로 계정을 만든다. 가입·공유·관리 화면은 없다 |

## 2. 계층 (경량 헥사고날)

```
apps/web (React)  ──HTTP──▶  apps/api 라우트 (Hono, zod 검사)  ──▶  packages/core 유스케이스
                                      ▲                                   │ 포트
apps/server/container.ts (조립) ──────┘                                   ▼
                                     adapters-node(SQLite·파일·e5) / adapters-cloudflare(D1 SQL) / adapters-local(메모리)
apps/runner (claude -p) ◀── 러너 API(임대·완료·실패) ── core/usecases/runner.ts
```

- `packages/core/src/career/`: 도메인 타입, 역량 사전(NCS 직업기초능력 10 + 직무 기술), 규칙 해석(공고·경험), 갭 판정·준비도·다음 할 일, 면접 질문·답 점검, 보드, 프롬프트 만들기·출력 검증, 포트 `CareerRepository`, 유스케이스.
- 포트 하나(`CareerRepository`)에 공고·요구 항목·경험 카드·판정·갭 메타·지원·면접 질문을 둔다. 계약 테스트 `packages/contracts/src/career.ts`를 메모리와 SQLite가 같이 통과한다.
- 의존 규칙은 `.dependency-cruiser.cjs`가 CI에서 검사한다 (core는 아무것도 import하지 않음, 구체 어댑터는 `container.ts`와 테스트만).

## 3. 취업 흐름과 AI 사용

| 단계 | 규칙(바로, 비용 0) | Claude(켜져 있으면 다듬기) | 검증 |
| --- | --- | --- | --- |
| 자료 저장 | 용도 정하기: 공고·경험 화면에서 넣으면 그 용도, 아니면 본문으로 추정(본문이 다 온 뒤) | — | — |
| 공고 해석 (`career`) | 머리글(자격요건·우대·주요업무·전형절차·마감)로 나누고, 제목 줄에서 회사·직무 | `career_ai` (haiku): 항목·역량 이름 다듬기 | 인용이 원문에 있어야 저장 (`locateQuote`) |
| 경험 카드 | 문장 단서로 S(문제)·T(목표)·A("저는")·R(결과) | `career_ai` (haiku): 한 자료에서 카드 1~5장 | 근거 조각이 원문에 있어야, 고친 칸은 유지 |
| 갭 분석 | 임베딩으로 항목마다 후보 경험 3개 → 역량 태그 겹침으로 판정 | `career_gap` (sonnet): 모든 항목을 한 번에 | 후보 밖 경험 버림, 근거 없는 충족은 부분으로, 내 판정 유지, 금지 표현 거름 |
| 면접 | 요구 항목·경험 카드로 질문 7개 안팎, 답 점검(STAR·숫자·직무 연결·길이) | `career_interview` (sonnet) | 답을 쓰기 시작하면 질문을 바꾸지 않음 |
| 보드·지도·트렌드 | 단계 이동과 날짜, 역량별 경험·요구·빈도 | — (LLM 0번) | — |

- `gapFingerprint`(요구 항목 + 경험 카드 상태)가 바뀌면 갭을 다시 계산한다. 같은 상태에 대한 Claude 작업은 한 번만 걸리고, 그사이 상태가 바뀐 작업은 러너에 넘기지 않고 끝낸다.
- 러너는 프롬프트와 결과만 주고받는다 (DB를 모른다). `tier: smart` 작업은 답변 모델(`CLAUDE_ANSWER_MODEL`).

## 4. API (`/api/career/*`, 로그인 필요, 응답에 userId 없음)

| 경로 | 하는 일 |
| --- | --- |
| `GET /postings`, `GET·PATCH /postings/:id` | 공고 카드(준비도·D-day·단계), 공고 하나(요구 항목·원문 인용), 회사·직무·마감 고치기 |
| `PATCH /requirements/:id` | 필수/우대·역량·문장 고치기 |
| `GET /postings/:id/gap`, `PUT /matches/:requirementId` | 갭 분석, 내 판정 (충족은 근거 경험 필수) |
| `POST /postings/:id/interview`, `PUT /questions/:id/answer` | 면접 질문 만들기, 답 저장·점검 |
| `PUT /applications/:postingId` | 단계 옮기기·메모 |
| `GET·POST /experiences`, `GET·PATCH·DELETE /experiences/:id` | 경험 카드 |
| `GET /competencies`, `POST /competencies/:id/merge`, `GET /map?posting=`, `GET /trends?role=` | 역량 사전·합치기, 역량 지도, 직무 트렌드 |
| `GET /today` | 오늘 할 일 추천: 마감 임박·지원 전, 면접 단계·답 안 쓴 질문, 부족한 필수(없으면 우대) 역량을 메울 내 자료, 숫자 없는 근거 카드 (점수로 정렬, LLM 0번) |
| `GET /postings/:id/recommend` | 공고 맞춤 추천: 요구 역량이 겹치는 다른 공고(가중 자카드, 필수 2·우대 1), 부족한 역량이 드러나는 내 자료 |
| `POST /drill`, `GET /practice?posting=` | 대화 연습: 꼬리질문 훈련(지금까지 문답 → 빠진 디테일부터, 이미 말한 숫자·도구는 그 단어로 한 단계 더, 6단계, 새 디테일 없는 답은 "막힘"), 20분 모의 대화 순서(4·8·5·3분). 질문·답 기록은 저장하지 않음, LLM 0번 |
| `GET·POST /practice/notes`, `DELETE /practice/notes/:id` | 대화 연습 메모: 떠오른 생각과 어디서(몇 단계·카드·모의 대화 단계) 떠올렸는지. 사용자별 설정 한 칸(`practice_notes:<userId>`, 최대 200개 × 1000자, 넘치면 오래된 것부터), 탈퇴하면 지움 |
| `POST /essay` | 자소서 도우미: 문항에 맞는 경험 카드 3장(임베딩 + 역량 단어 + 공고 필수), 초안 점검 (LLM 0번) |
| `GET /docs/:itemId`, `PUT /docs/:itemId/purpose` | 자료 용도 보기·바꾸기 (바꾸면 그 자료에서 나온 것을 지우고 다시 해석) |

휴지통에 있는 자료에서 나온 공고·카드는 숨기고, 영구 삭제하면 같이 지운다.

## 5. 화면 (`apps/web/src/features/career/`)

홈 요약(오늘 할 일 추천) · 공고 목록 · 공고 맞춤 추천 · 자소서 도우미 · 대화 연습(꼬리질문·20분 모의·떠오른 생각 메모) · 공고 하나(갭 분석) · 경험 카드 목록·편집 · 면접 준비 · 지원 현황 보드 · 역량 지도(SVG, 키보드로 점 선택) · 자료 화면의 용도 바꾸기.
데스크톱은 왼쪽 메뉴, 모바일은 하단 탭(홈·공고·추가·경험·지원 현황)과 위쪽 아이콘(역량 지도·자료함·우주·설정). 문구는 모두 ko·en 키.
설정의 사용량은 사람이 읽는 순서로: 한 줄 요약 → 누가 했나(Claude·내 PC·AI 없이) → 무엇에 썼나(용도별) → 날마다 → 접힌 토큰 숫자. 마스코트 도큐리(평소·올릴 때·완료·오류)는 `ui/Mascot.tsx`, 쓰는 곳은 [디자인 시스템](design-system.md).
가짜 API(`VITE_API=mock`)는 서버와 같은 core 유스케이스를 메모리 저장소로 돌린다 (`api/mock-career.ts`).

## 6. 테스트

| 층 | 어디 |
| --- | --- |
| 도메인 규칙·유스케이스 | `packages/core/test/career.test.ts`, `recommend.test.ts`, `drill.test.ts`, `practice-notes.test.ts`, `runner.test.ts` |
| 계약 (메모리·SQLite) | `packages/contracts/src/career.ts` → `adapters-local`, `adapters-node/test/sqlite-contracts.test.ts` |
| API | `apps/api/test/career.worker.test.ts` |
| 화면 | `apps/web/test/career-screen.test.tsx`, `usage-screen.test.tsx`, `mascot-screen.test.tsx` |
| 전체 | `scripts/e2e/full.py` 5단계 (3크기 × ko·en) |
