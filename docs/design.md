# DropMyInfo 설계서 — 변경에 강한 구현 설계

> 이 파일은 설계서의 사본이다. 원본(그림 포함, 최신): https://claude.ai/artifact/Xsa69sF5o2GBJsSS9utGcj  
> 요구사항(SRS + PRD): https://claude.ai/artifact/3wZxT4cbovnVdwrajysRRg · 화면: `design/dropmyinfo-prototype.html`

Nov 20, 2026 · @오도윤

## 1. 개요

이 설계서는 SRS와 HTML 프로토타입을 동작하는 서비스로 만드는 방법을 정한다. 핵심은 **바뀔 가능성이 큰 것(AI 모델·검색 엔진·저장소)을 어댑터 뒤에 숨기고, 그 안쪽의 규칙을 테스트로 고정하는 것**이다.

| 구분 | 내용 |
| --- | --- |
| 기준 문서 | [SRS + PRD](https://claude.ai/artifact/3wZxT4cbovnVdwrajysRRg)(무엇을), `design/dropmyinfo-prototype.html`(어떻게 보이는가), 이 설계서(어떻게 만드는가) |
| 저장소 | GitHub `0n01527/ai-search-service`, 노트북 `C:\Users\samsung\src\ai-search-service` |
| 언어·런타임 | TypeScript 하나로 통일. 백엔드는 Cloudflare Workers, 프론트는 브라우저, 러너는 Node |
| 배포 | Cloudflare 무료 플랜(Wrangler로 배포). 노트북 Docker는 개발 환경과 러너만 |

**이번에 바뀐 결정**

- 백엔드를 FastAPI·PostgreSQL(Docker)에서 **Cloudflare Workers·D1·Vectorize**로 바꾼다. 1주차 Python 뼈대는 구현 0단계에서 지운다(Git 기록에는 남음).
- 서비스는 Cloudflare에서 항상 켜져 있고, 노트북은 소유자 자료의 AI 정리(Claude 구독)만 맡는다. 노트북이 꺼져 있어도 저장·검색·열람은 된다.
- Cloudflare Tunnel(D-22)은 필요 없어졌다. 배포 주소(workers.dev)로 PC·모바일 어디서나 접속한다.
- 무료 한도에 맞춰 파일 크기 상한과 저장 용량을 줄인다(13장).

## 2. 핵심 설계 원칙

구현하는 동안 아래 13가지는 예외 없이 지킨다. 같은 내용을 저장소의 `CLAUDE.md`에도 두어, 사람이든 코딩 에이전트든 작업을 시작할 때 가장 먼저 읽는다. 리뷰에서는 "P3 위반"처럼 ID로 가리킨다.

| ID | 원칙 | 지키는 방법 |
| --- | --- | --- |
| P1 | 의존성은 안쪽으로만 | `packages/core`는 Cloudflare·Hono·D1·Workers AI·브라우저 API 등 외부 라이브러리를 import하지 않는다. dependency-cruiser 규칙으로 CI에서 검사 |
| P2 | 외부 세계는 모두 포트 뒤에 | AI 모델(LLM·임베딩), 검색 엔진(키워드·벡터), 저장소(DB·파일), 작업 큐, 시계, ID, 해시, 텍스트 추출, 레이아웃 계산은 포트로 정의하고 어댑터로 구현 |
| P3 | 조립은 한 곳에서 | 구체 어댑터를 아는 곳은 각 앱의 composition root(`container.ts`)뿐. 팩토리 함수로 주입하고 전역 싱글턴·서비스 로케이터 금지. 어댑터 선택은 설정값으로 |
| P4 | 테스트가 먼저(TDD) | 새 동작은 실패하는 테스트로 시작(Red → Green → Refactor). 모든 포트는 계약 테스트를 갖고, 모든 어댑터는 같은 계약을 통과해야 한다 |
| P5 | 결정적인 테스트 | 시간·난수·ID·네트워크는 주입한다. 단위 테스트는 네트워크 없이 돌아간다 |
| P6 | 추가 비용 0원 | 유료 API 키 금지(Claude Pro 구독 + Cloudflare 무료 플랜만). 무료 한도는 `QuotaPolicy`로 코드에서 지키고, 한도에 닿으면 AI 없이 동작 |
| P7 | 원본 불변 | 원본 파일은 바꾸지 않는다. AI는 메타데이터(제목·요약·분류·태그)만 만든다 |
| P8 | 검색에 LLM 없음 | LLM은 저장할 때 1회, 요약을 요청할 때 1회만. 검색은 키워드 + 벡터 |
| P9 | 사용자 격리 | 모든 데이터 접근은 `userId` 범위 안에서. 격리 테스트는 필수 |
| P10 | 문자열 하드코딩 금지 | 화면 문구는 i18n 키(ko·en 기본), API는 에러 코드만. 날짜·숫자·상대 시간은 `Intl` |
| P11 | 모바일 우선 반응형 | 360px부터 설계, 터치 목표 44px 이상, 키보드로 모든 기능 사용 가능 |
| P12 | 요청당 작업량 상한 | Workers 무료 플랜(요청당 CPU 10ms, 하위 요청 50개)에 맞춰 무거운 일은 브라우저·러너·작업 단계로 나눈다 |
| P13 | 작은 커밋 | 테스트가 통과한 상태로 작업 단위마다 한글 메시지로 커밋하고 바로 푸시 |

P1·P3은 자동 검사로, P4·P5·P9는 테스트로, P6·P12는 코드의 한도 정책으로 강제한다. 사람의 주의에만 기대는 원칙은 두지 않는다.

## 3. 시스템 구성

서비스는 Cloudflare의 Worker 하나가 API와 화면을 함께 제공하고, 노트북은 소유자 자료의 AI 정리에만 참여한다. 무거운 계산(텍스트 추출, 조각 나누기, 우주 배치)은 브라우저가 맡아 Worker의 요청당 CPU 한도를 피한다.

> 그림: 시스템 구성 · Cloudflare 1개 Worker + 바인딩 4개 + 노트북 러너 (그림은 원본 설계서에서 볼 수 있음)

러너는 Worker에 작업을 가져가는 쪽이라, 노트북에 방화벽 구멍을 낼 필요가 없다. 노트북이 꺼져 있으면 소유자 자료의 분류는 기다렸다가 켜질 때 처리되고, 요약 답변은 Workers AI가 대신한다.

| 구성 요소 | 맡는 일 |
| --- | --- |
| 브라우저(화면) | 화면 표시, 파일에서 텍스트 추출·조각 나누기, sha256 계산, 지식 우주 레이아웃 계산 |
| Worker | 인증, 입력 검증, 유스케이스 실행, 한도 관리, 작업 큐, 정적 화면 제공 |
| D1 · Vectorize · KV | 관계 데이터와 키워드 색인 · 의미 벡터 · 원본 파일 |
| Workers AI | 문서·검색어 임베딩, 회원 자료의 분류·요약 |
| 러너(노트북) | 소유자 자료의 분류·요약(`claude -p`), 브라우저가 못 한 추출(HWP 이진·OCR) |
| Cron(2분마다) | 멈춘 작업 재시도, 한도 때문에 미룬 작업 다시 처리 (호출당 D1 질의 50번 안에서 끝낼 수 있는 만큼) |

## 4. 경량 헥사고날 구조

규칙(어떻게 저장하고 찾고 나눌지)은 `core`에만 있고, 바깥 기술(Cloudflare, AI, 브라우저)은 전부 어댑터다. 헥사고날의 무거운 격식(계층별 DTO 변환, 추상 팩토리, DI 컨테이너)은 빼고 "포트 = TypeScript 인터페이스, 유스케이스 = 함수, 조립 = 한 파일"로 단순화했다.

> 그림: 경량 헥사고날 · core + 드라이빙 4종 + 드리븐 4종 (그림은 원본 설계서에서 볼 수 있음)

테스트 코드도 HTTP·러너와 똑같은 드라이빙 어댑터다. 그래서 유스케이스는 서버 없이 바로 호출해 시험할 수 있다.

**저장소 구성** (npm workspaces 모노레포)

```text
ai-search-service/
├─ CLAUDE.md                핵심 설계 원칙(P1~P13)
├─ docs/design.md           이 설계서 사본
├─ design/                  HTML 프로토타입
├─ packages/
│  ├─ core/                 도메인·유스케이스·포트 (외부 의존 0)
│  ├─ contracts/            포트 계약 테스트 스위트
│  ├─ adapters-cloudflare/  D1·KV·R2·Vectorize·Workers AI·HTMLRewriter
│  ├─ adapters-local/       메모리(가짜)·claude-cli·Ollama·파일 저장소
│  ├─ extractors/           PDF·DOCX·HWPX·PPTX·XLSX·HWP 추출(브라우저·Node 공용)
│  ├─ i18n/                 ko·en 카탈로그, 지원 언어 목록
│  └─ api-contract/         zod 스키마, 에러 코드(화면·서버 공유)
├─ apps/
│  ├─ api/                  Worker(Hono) + container.ts + wrangler.jsonc + migrations
│  ├─ web/                  React 화면(반응형·다국어·Three.js) + container.ts
│  └─ runner/               노트북 러너(Node) + container.ts
└─ docker/                  dev·runner 이미지, compose.yaml
```

**허용되는 import** (dependency-cruiser로 강제): `apps/*` → `packages/*`, `adapters-*` → `core`, `contracts` → `core`. `core`는 어느 패키지도 import하지 않는다. `adapters-*`를 import할 수 있는 파일은 각 앱의 `container.ts`와 테스트뿐이다.

## 5. 포트와 어댑터

AI 모델·검색 엔진·저장소는 각각 포트 하나 뒤에 있고, 바꿀 때는 어댑터를 하나 더 만들어 계약 테스트를 통과시킨 뒤 설정값 하나만 바꾼다. 유스케이스 코드는 한 줄도 바뀌지 않는다.

**드리븐 포트(바깥 세계를 쓰는 쪽)**

| 포트 | 하는 일 | 배포 어댑터 | 교체 후보 | 테스트용 |
| --- | --- | --- | --- | --- |
| `LanguageModel` | 분류·요약 JSON 생성 | 소유자: `ClaudeCliModel`(러너), 회원: `WorkersAiModel` | `OllamaModel`, 다른 Workers AI 모델 | `FakeModel`(정해진 답, 프롬프트 기록) |
| `Embedder` | 문서·질문을 벡터로 | `WorkersAiEmbedder`(embeddinggemma-2, 256차원) | bge-m3(1024차원), Ollama | `HashEmbedder`(같은 단어 → 비슷한 벡터, 결정적) |
| `KeywordIndex` | 키워드 검색·하이라이트 위치 | `D1FtsIndex`(FTS5 trigram + 2글자 LIKE 보완) | 외부 검색 서비스 | `MemoryKeywordIndex` |
| `VectorIndex` | 의미 검색, 비슷한 항목 | `VectorizeIndex`(사용자별 namespace) | `D1BruteForceIndex` | `MemoryVectorIndex` |
| `ItemRepository` 외 Repository들 | 항목·조각·카테고리·태그·사용자·세션·초대·공유·댓글 | `D1*Repository` | 다른 SQL DB | `Memory*Repository` |
| `BlobStorage` | 원본 파일 | `KvBlobStorage`(카드 등록 불필요) | `R2BlobStorage`, `FsBlobStorage` | `MemoryBlobStorage` |
| `JobQueue` | 처리 단계 예약·임대·완료 | `D1JobQueue`(임대 시간 방식) | Cloudflare Queues | `MemoryJobQueue` |
| `UsageLedger` | 토큰·뉴런·저장량 기록, 일일 합계 | `D1UsageLedger` | — | `MemoryUsageLedger` |
| `PageFetcher` | URL 본문 가져오기 | `HtmlRewriterFetcher` | 러너 측 크롤러 | 고정 HTML |
| `TextExtractor` | 파일에서 쪽·슬라이드 단위 텍스트 | 브라우저 `ExtractorRegistry` | 러너(같은 코드, Node) | 샘플 파일 |
| `OcrEngine` | 이미지 속 글자 | 러너 Tesseract | 브라우저 tesseract.js | 고정 텍스트 |
| `LayoutEngine` | 지식 우주 좌표 | 브라우저 `UmapLayout`(Web Worker) | `PcaLayout` | 고정 좌표 |
| `PasswordHasher` | 비밀번호 해시 | `Pbkdf2Hasher`(WebCrypto) | 패스키(WebAuthn) | 빠른 가짜 해시 |
| `Clock`, `IdGenerator`, `TokenGenerator` | 시간·ID·무작위 토큰 | 시스템 시계, `crypto.randomUUID` | — | 고정 시각, 순번 ID |
| `RunnerPresence` | 노트북 러너가 켜져 있나 | `D1RunnerPresence`(하트비트) | — | 켜짐/꺼짐 스위치 |

**드라이빙 포트(안쪽을 부르는 쪽) = 유스케이스**

| 묶음 | 유스케이스 |
| --- | --- |
| 계정 | `RegisterWithInvite`, `Login`, `Logout`, `CreateInvite`, `ChangeLocale` |
| 수집·처리 | `PrecheckUpload`, `BeginIngest`, `AppendChunks`, `EmbedChunks`, `RouteAiTask`, `ApplyClassification`, `PlaceInUniverse` |
| 검색·답변 | `SearchItems`, `AnswerQuestion`, `GetRelatedItems` |
| 자료 관리 | `GetItem`, `UpdateItemMeta`, `TrashItem`, `RestoreItem`, `ListLibrary`, `MergeCategories` |
| 지식 우주 | `GetUniverse`, `SaveLayout` |
| 협업 | `CreateShare`, `OpenShare`, `SendToInbox`, `AddComment` |
| 관리·러너 | `GetUsage`, `ManageMembers`, `RunnerHeartbeat`, `LeaseJobs`, `CompleteJob`, `FailJob` |

**순수 도메인 서비스(포트 없이 테스트)**: `QueryParser`(+언어별 규칙), `Chunker`, `RankFusion`(RRF), `Highlighter`, `CategoryMatcher`, `AiRoutingPolicy`, `QuotaPolicy`, `PromptBuilder`(언어별 템플릿), `AnswerCacheKey`.

임베딩 모델을 바꾸면 벡터를 모두 다시 만들어야 한다. 그래서 벡터 인덱스 이름에 모델과 차원을 넣고(`chunks-eg2-256`), `ReindexEmbeddings` 작업으로 새 인덱스를 채운 뒤 설정을 전환한다.

## 6. 의존성 주입과 조립

DI 컨테이너 라이브러리 없이 **팩토리 함수 + 타입**으로 주입한다(경량). 유스케이스는 필요한 포트만 받고, 구체 어댑터는 앱마다 하나뿐인 `container.ts`가 고른다.

```ts
// packages/core/src/ports/embedder.ts — 포트는 core에
export interface Embedder {
  readonly space: { model: string; dimensions: number };
  embed(texts: string[], purpose: 'query' | 'document'): Promise<Float32Array[]>;
}

// packages/core/src/usecases/search-items.ts — 필요한 포트만 Pick
export type SearchDeps = Pick<Deps, 'keywordIndex' | 'vectorIndex' | 'embedder' | 'items' | 'clock' | 'queryRules'>;
export const makeSearchItems = (d: SearchDeps) =>
  async (userId: UserId, input: SearchInput): Promise<SearchResult> => { /* 순수 로직 */ };

// apps/api/src/container.ts — 구체 어댑터를 아는 유일한 곳
export function buildDeps(env: Env): Deps {
  const cfg = readConfig(env); // 환경 변수 → zod로 검증한 설정
  return {
    items: new D1ItemRepository(env.DB),
    keywordIndex: new D1FtsIndex(env.DB),
    vectorIndex: cfg.vectorIndex === 'vectorize' ? new VectorizeIndex(env.VECTORS) : new D1BruteForceIndex(env.DB),
    embedder: new WorkersAiEmbedder(env.AI, cfg.embedding),
    blobs: cfg.blobStore === 'r2' ? new R2BlobStorage(env.FILES) : new KvBlobStorage(env.BLOBS),
    memberModel: makeLanguageModel(cfg.memberModel, env),
    clock: systemClock, ids: uuidIds,
    // ...
  };
}

// packages/core/test/support/test-deps.ts — 테스트는 가짜 어댑터로 조립
export const testDeps = (o: Partial<Deps> = {}): Deps => ({
  items: new MemoryItemRepository(), embedder: new HashEmbedder(64),
  clock: fixedClock('2026-11-20T09:00:00+09:00'), ids: sequentialIds(), ...o,
});
```

HTTP 핸들러(Hono)는 얕은 드라이빙 어댑터다. 입력을 zod로 검증 → 유스케이스 호출 → 결과나 도메인 오류를 HTTP 응답과 에러 코드로 바꾸는 일만 한다. `buildDeps`는 요청마다 불리지만 객체 생성만 하므로 비용이 거의 없다.

**환경별 프로필** (같은 코드, 설정만 다름)

| 프로필 | 실행 위치 | 저장소·파일 | 검색 | 임베딩 | LLM |
| --- | --- | --- | --- | --- | --- |
| prod | Cloudflare | D1 + KV | D1 FTS5 + Vectorize | Workers AI | 소유자: 러너 `claude -p`, 회원: Workers AI |
| dev | 노트북 Docker `wrangler dev` | 로컬 D1·KV(Miniflare) | 로컬 FTS5 + D1 벡터 | Workers AI(원격) 또는 `HashEmbedder` | 러너 또는 `FakeModel` |
| test | Vitest | 메모리 또는 로컬 D1 | 메모리 또는 로컬 FTS5 | `HashEmbedder` | `FakeModel` |
| e2e | Playwright + `wrangler dev` | 로컬 D1·KV | 로컬 | `HashEmbedder` | `FakeModel` |

**주요 설정값**: `EMBEDDER`(예: `workers-ai:@cf/google/embeddinggemma-2:256`), `VECTOR_INDEX`(`vectorize` | `d1-brute`), `BLOB_STORE`(`kv` | `r2`), `MEMBER_LLM`(`workers-ai:<모델>` | `ollama` | `off`), `OWNER_LLM`(`runner` | `workers-ai` | `off`), `DAILY_NEURON_BUDGET`, `MEMBER_DAILY_AI_LIMIT`. 설정은 `readConfig`가 zod로 검증하고, 잘못된 값이면 배포 전에 실패한다.

## 7. 핵심 흐름

드롭하면 2단계에서 응답이 나가고, 그 뒤 임베딩과 AI 분류는 백그라운드에서 따라온다. 임베딩이 끝나면 AI 분류 전이라도 검색된다.

> 그림: 드롭부터 완료까지 · 7단계, 실행 주체 4곳 (그림은 원본 설계서에서 볼 수 있음)

각 단계는 `jobs` 테이블의 작업 하나다. 실패하면 최대 3번 다시 시도하고, 러너가 임대한 작업은 2분 안에 끝내지 않으면 다시 대기열로 돌아간다. 완료 보고는 작업 버전을 확인해 두 번 반영되지 않게 한다.

**검색** (`SearchItems`, LLM 없음)

1. `QueryParser`가 검색어를 단어·기간·종류·카테고리 힌트로 나눈다(사용자 언어 규칙).
2. 키워드 검색(D1 FTS5)과 의미 검색(검색어 임베딩 → Vectorize 상위 50개)을 동시에 돌린다.
3. `RankFusion`이 두 결과를 RRF로 합치고, 항목별로 가장 좋은 조각을 근거로 고른다.
4. 기간·종류·카테고리 필터를 적용하고 상위 20개를 돌려준다.
5. `Highlighter`가 근거 조각 안의 맞은 위치를 계산해 화면이 형광펜을 칠한다.

**요약 답변** (`AnswerQuestion`, LLM 1회)

1. 검색 상위 조각을 최대 8개, 약 3,000토큰까지 모은다.
2. `AnswerCacheKey`(질문 + 조각 ID + 언어 + 모델)로 캐시를 본다. 있으면 AI 호출 없이 끝.
3. 없으면 `AiRoutingPolicy`로 경로를 고른다. 소유자는 러너가 켜져 있으면 러너, 꺼져 있으면 Workers AI(무료 할당)로 대신하고, 회원은 Workers AI다.
4. 답변의 문장마다 근거 번호를 달고, 근거에 없는 내용은 쓰지 않도록 프롬프트로 제한한다. 사용량을 `ai_usage`에 남긴다.

**지식 우주 배치**: 새 항목은 Worker가 비슷한 항목 5개의 좌표 평균 근처에 놓는다(계산이 가벼움). 전체 재배치(UMAP)는 항목이 20% 늘었을 때 브라우저가 Web Worker에서 계산하고 `PUT /api/universe/layout`으로 저장한다. 이전 좌표에서 시작해 배치가 크게 흔들리지 않는다.

## 8. 데이터 모델과 사용자 격리

저장은 세 곳에 나뉜다. 관계 데이터와 키워드 색인은 D1, 의미 벡터는 Vectorize, 원본 파일은 KV다. 스키마는 `apps/api/migrations/*.sql`로 관리하고 `wrangler d1 migrations apply`로 적용한다.

| 테이블(D1) | 주요 컬럼 | 역할 |
| --- | --- | --- |
| users | id, email, password\_hash, role(owner·member), locale, blob\_bytes, disabled\_at | 회원과 언어 설정 |
| sessions | id\_hash, user\_id, expires\_at | 로그인 세션(쿠키에는 원본 ID, DB에는 해시) |
| invites | code, created\_by, used\_by, expires\_at | 초대 코드(1회용, 7일) |
| items | id, user\_id, kind, mime, original\_name, source\_url, blob\_key, sha256, size, title, summary\_short, summary\_long, doc\_type, doc\_date, lang, category\_id, status, ai\_status, created\_at, deleted\_at, x, y, z, x2, y2 | 항목과 AI 메타데이터, 우주 좌표 |
| chunks | id, item\_id, user\_id, ord, text, locator(예: p.7, 슬라이드 3), vector\_id | 검색·근거 단위 |
| chunks\_fts | FTS5 가상 테이블(content=chunks, tokenize=trigram) + 트리거 3개 | 키워드 검색 |
| categories | id, user\_id, parent\_id, name, color | 사용자별 카테고리(최대 2단계) |
| tags, item\_tags | id, user\_id, name / item\_id, tag\_id | 태그 |
| jobs | id, user\_id, item\_id, type, route(cloud·runner), status, attempts, lease\_until, cursor, error | 처리 단계 큐 |
| ai\_usage | user\_id, item\_id, purpose, provider, model, input\_tokens, output\_tokens, neurons, ms, created\_at | 토큰·뉴런 기록 |
| usage\_daily | day, user\_id(전체는 '\*'), neurons, ai\_calls, kv\_writes, uploads | 무료 한도 감시용 일일 합계 |
| answers | cache\_key, user\_id, answer, chunk\_ids, locale, created\_at | 요약 답변 캐시 |
| shares, comments | token, owner\_id, scope, target\_id, access, can\_upload, expires\_at / item\_id, author\_id, body | 공유·댓글 |
| runner\_presence | runner\_id, last\_seen, capabilities | 러너 하트비트 |

**Vectorize**: 인덱스 `chunks-eg2-256`(cosine, 256차원). 벡터 ID는 chunk id, namespace는 user id, 메타데이터는 item\_id와 created\_at. 항목 단위 벡터(조각 평균)는 `item:<id>`로 함께 넣어 비슷한 항목과 우주 배치에 쓴다.

**KV**: 키 `blob/<userId>/<sha256>`, 값은 원본 바이트(최대 25MiB), 메타데이터는 mime과 크기.

**사용자 격리를 지키는 방법**

- 모든 Repository 메서드는 첫 인자로 `userId`를 받고, D1 어댑터는 모든 SQL에 `user_id = ?`를 넣는다. `userId`를 빠뜨린 쿼리는 타입 오류가 나도록 `UserId` 브랜드 타입을 쓴다.
- 벡터는 사용자별 namespace, 파일은 사용자별 키 접두사로 물리적으로 나눈다.
- 공유는 격리의 예외가 아니라 별도 유스케이스(`OpenShare`)다. 토큰이 가리키는 범위만 읽기 전용으로 돌려준다.
- 모든 Repository·인덱스 계약 테스트에 "다른 사용자의 데이터는 보이지 않는다" 케이스를 넣는다.

## 9. API 설계

REST + JSON이고, 요청·응답 스키마는 `packages/api-contract`의 zod 스키마 하나를 프론트와 백엔드가 같이 쓴다. 그래서 한쪽이 바뀌면 다른 쪽이 컴파일 단계에서 깨진다. 에러는 사람이 읽는 문장 대신 코드만 보낸다: `{ "error": { "code": "QUOTA_EXCEEDED", "params": { "limit": 30 } } }`.

| 메서드 | 경로 | 하는 일 |
| --- | --- | --- |
| POST | `/api/auth/signup` | 초대 코드 + 이메일 + 비밀번호 + 언어로 가입 |
| POST | `/api/auth/login`, `/api/auth/logout` | 세션 쿠키 발급·폐기 |
| GET·PATCH | `/api/me` | 내 정보, 언어 변경 |
| POST | `/api/items/precheck` | sha256·크기로 중복·용량 미리 확인 |
| POST | `/api/items` | multipart(메타 + 조각 최대 200개 + 원본). 202와 항목 ID |
| POST | `/api/items/:id/chunks` | 긴 문서의 나머지 조각을 200개씩 추가 |
| GET | `/api/items` | 목록(상태·카테고리·커서). 처리 중일 때 클라이언트가 3초 간격으로 폴링 |
| GET·PATCH·DELETE | `/api/items/:id` | 상세, 메타데이터 수정, 휴지통 |
| POST | `/api/items/:id/restore` | 휴지통에서 복구 |
| GET | `/api/items/:id/file`, `/api/items/:id/related` | 원본 내려받기, 비슷한 자료 5개 |
| GET | `/api/search?q=&kind=&from=&to=&category=` | 하이브리드 검색(LLM 없음) |
| POST | `/api/answer` | 상위 근거로 요약. 캐시 적중이면 즉시, 아니면 작업 ID |
| GET | `/api/jobs/:id` | 답변·처리 작업 상태 |
| GET·PATCH | `/api/categories`, `/api/categories/:id` | 카테고리 목록, 이름 변경 |
| POST | `/api/categories/merge` | 카테고리 합치기 |
| GET·PUT | `/api/universe`, `/api/universe/layout` | 우주 노드·연결선, 브라우저가 계산한 좌표 저장 |
| GET | `/api/universe/vectors` | 재배치용 항목 벡터(압축, 버전 태그로 캐시) |
| POST·GET·DELETE | `/api/shares` | 공유 링크 만들기·목록·없애기 |
| GET | `/api/s/:token`, `/api/s/:token/search` | 비회원 열람·검색(공유 범위 안) |
| POST | `/api/s/:token/inbox` | 받은 자료함에 보내기 |
| GET·POST | `/api/items/:id/comments` | 댓글 |
| GET | `/api/usage` | 내 사용량(관리자는 전체) |
| POST·GET·PATCH | `/api/admin/invites`, `/api/admin/members` | 초대 코드, 회원 관리 |
| POST | `/api/runner/heartbeat`, `/api/runner/jobs/lease`, `/api/runner/jobs/:id/complete`, `/api/runner/jobs/:id/fail` | 노트북 러너 전용(러너 토큰) |

**보안 규칙**

- 세션: `__Host-sid` 쿠키(HttpOnly·Secure·SameSite=Lax), 30일 슬라이딩. 상태를 바꾸는 요청은 Origin 검사와 사용자 정의 헤더로 CSRF를 막는다.
- 로그인은 이메일·IP별 횟수 제한. 비밀번호 해시는 알고리즘·반복 수를 해시 문자열에 남겨 나중에 강화할 수 있게 한다(로그인 때 재해시).
- 러너 토큰은 Wrangler secret으로 두고, 소유자 작업만 가져갈 수 있다.
- 문서 본문은 신뢰하지 않는 데이터다. 프롬프트에서 구분해 넣고, LLM 출력은 zod 스키마로 검증하며 화면에는 텍스트로만 그린다.
- 정적 파일에는 CSP·X-Content-Type-Options 헤더를 붙인다.

## 10. 반응형 프론트엔드 설계

화면은 360px 폭 모바일부터 설계하고, 넓어질수록 정보를 옆으로 펼친다. 시각 스타일은 HTML 프로토타입의 CSS 변수를 `ui/tokens.css`로 옮겨 그대로 쓴다.

**프론트 구조** (프론트도 같은 원칙)

- React + Vite + TypeScript. 서버 상태는 TanStack Query(캐시·폴링), 화면 이동은 React Router.
- `features/`(search, ingest, library, item, universe, settings, auth)는 화면과 훅만 갖고, 바깥 일은 포트로 부른다: `ApiClient`(HTTP ↔ 가짜), `ExtractorRegistry`, `LayoutEngine`, `PrefsStore`.
- 조립은 `apps/web/src/container.ts` 한 곳. 컴포넌트 테스트는 `MockApiClient`로 돌린다.
- Three.js는 `features/universe/scene/` 안에만 있고 `SceneRenderer` 포트 뒤에 둔다. WebGL이 없으면 2D 캔버스 구현으로 바꾼다.

**화면 폭별 배치**

| 화면 | 모바일 (< 640px) | 태블릿 (640–1023px) | 데스크톱 (≥ 1024px) |
| --- | --- | --- | --- |
| 내비게이션 | 하단 탭 4개 + 가운데 "추가" 버튼 | 아이콘만 있는 왼쪽 레일 | 왼쪽 레일 232px(프로토타입) |
| 드롭·추가 | 추가 시트: 파일 선택·카메라·붙여넣기 | 드래그 앤 드롭 + 버튼 | 화면 어디든 드래그 앤 드롭 |
| 검색 결과 | 카드 1열, 필터는 하단 시트 | 필터는 상단 칩 줄 | 필터 사이드바 + 카드 |
| 항목 상세 | 원본 → AI 정보 → 비슷한 자료 → 댓글 세로 배치 | 2열(본문이 넓게) | 2열(본문 + 320px 사이드) |
| 라이브러리 | 카테고리는 가로 스크롤 칩, 카드 2열 | 트리 접기 + 카드 3열 | 트리 + 카드 자동 열 |
| 지식 우주 | 전체 화면, 자세히 보기는 하단 시트, 범례는 접음 | 오른쪽 패널 접기 | 오른쪽 패널 + 범례 |

**모바일에서 다르게 하는 것**

- 자료가 흩어지는 곳이 휴대폰(카톡·스크린샷·인스타)이라, PWA로 설치하면 안드로이드의 "공유 → DropMyInfo"로 바로 저장한다(Web Share Target). 아이폰은 파일 선택과 붙여넣기로 대신한다.
- 지식 우주: 한 손가락 회전, 두 손가락 확대, 더블탭으로 성단 들어가기. 픽셀 비율은 최대 1.5, 배경 별과 라벨 수를 줄이고, 저사양 기기는 2D 지도로 시작한다.
- 긴 작업(텍스트 추출, 우주 재배치)은 Web Worker에서 돌려 화면이 멈추지 않게 한다.

**접근성 기준**: 터치 목표 44px 이상, 보이는 포커스 표시, 글자 대비 4.5:1, `prefers-reduced-motion`이면 자동 회전·타이핑 효과를 끈다. 지식 우주는 "목록으로 보기"를 함께 둬서 화면 낭독기로도 같은 정보에 접근한다.

**검증**: Playwright로 360×800, 768×1024, 1440×900 세 크기에서 핵심 시나리오를 돌리고 스크린샷을 비교한다.

## 11. 다국어 설계

한국어(ko)와 영어(en)를 기본으로 제공하고, 언어는 **파일을 추가하는 것만으로** 늘어난다. 다국어가 걸리는 곳은 화면 문구만이 아니라 다섯 군데다.

| 영역 | 설계 | 다른 언어를 넣을 때 |
| --- | --- | --- |
| 화면 문구 | ICU 메시지 형식(FormatJS, react-intl). 카탈로그는 `packages/i18n/locales/{ko,en}.json`, 키는 `화면.요소` 형식(예: `search.placeholder`) | `locales/ja.json` 추가 |
| 날짜·숫자·복수형 | `Intl.DateTimeFormat`, `Intl.RelativeTimeFormat`("3일 전" / "3 days ago"), `Intl.NumberFormat`, ICU plural | 자동 |
| API·오류 | 서버는 에러 코드와 인자만 보내고, 문장은 화면이 카탈로그에서 만든다(`errors.QUOTA_EXCEEDED`) | 카탈로그에 오류 문구만 추가 |
| AI 출력 | 요약·카테고리 이름은 사용자 언어로 만든다. 프롬프트는 `core/prompts/{ko,en}/`의 언어별 템플릿, 없으면 영어 템플릿 + "답은 {언어}로" 지시 | 템플릿 폴더 추가(선택) |
| 검색어 해석 | `QueryParser`가 언어별 규칙 묶음을 쓴다: 시간 표현(지난주 / last week), 종류 단어(사진 / photo), 불용어(찾아줘 / find). 규칙이 없는 언어는 해석 없이 키워드 + 의미 검색만 한다 | `query-rules/ja.ts` 추가(선택) |

검색 자체는 언어에 묶이지 않는다. 키워드 색인은 글자 3개 단위(trigram)라 띄어쓰기가 없는 언어에도 맞고, 임베딩은 다국어 모델이라 한국어로 물어도 영어 문서가 찾아진다.

**언어 고르는 순서**: 계정 설정(`users.locale`) → 이 기기에 저장한 값 → 브라우저 언어(`navigator.languages`) → 한국어. 카탈로그에 키가 없으면 영어로, 그래도 없으면 키 자체를 보여 빠진 번역이 눈에 띄게 한다. 언어를 바꾸면 `<html lang>`도 함께 바꾼다.

**언어 추가 절차** (예: 일본어)

1. `packages/i18n/locales/ja.json`을 만들고 번역한다.
2. `packages/i18n/src/locales.ts`의 `SUPPORTED_LOCALES`에 `'ja'`를 넣는다.
3. (선택) AI 프롬프트 템플릿과 검색어 규칙을 추가한다.
4. `npm test`를 돌린다. 빠진 키가 있으면 카탈로그 완전성 테스트가 실패한다.

**화면이 깨지지 않게**: 영어는 한국어보다 30\~40% 길어질 수 있어 버튼·탭에 고정 폭을 주지 않는다. 여백은 CSS 논리 속성(`margin-inline-start`)을 써서 나중에 오른쪽에서 쓰는 언어도 받을 수 있게 한다. 글꼴은 한글·라틴을 모두 갖춘 Pretendard를 기본으로 한다. 길이를 부풀린 가짜 언어(pseudo-locale)로 E2E를 한 번 더 돌려 넘치는 곳을 찾는다.

## 12. 테스트 전략

테스트는 다섯 층이고, 빠르고 많은 단위 테스트가 바닥을 받친다. 포트 덕분에 유스케이스는 가짜 어댑터만으로 대부분의 경우를 시험할 수 있다.

| 종류 | 무엇을 | 도구 | 언제 |
| --- | --- | --- | --- |
| 단위 | `core`의 유스케이스·도메인 서비스(가짜 어댑터) | Vitest | 저장할 때마다(watch) |
| 계약 | 포트별 테스트 스위트 하나를 모든 어댑터에 | Vitest(메모리), `@cloudflare/vitest-plugin`(로컬 D1·KV) | 커밋 전 |
| API 통합 | Hono 앱 + 로컬 D1·KV + 가짜 AI, 인증·격리·오류 코드 | `@cloudflare/vitest-plugin` | 커밋 전 |
| 화면 | 컴포넌트 + `MockApiClient`, 키보드 조작 | Vitest + Testing Library | 커밋 전 |
| E2E | 핵심 시나리오 6개 × 화면 3크기 × 언어 2개 | Playwright + `wrangler dev` | 푸시 전, CI |

그 밖에 검색 품질 평가(질문 50개의 정답 목록으로 상위 5개 적중률 80% 이상, 실제 임베딩으로 주 1회), 아키텍처 규칙 검사(dependency-cruiser), 번역 카탈로그 완전성, 프롬프트 스냅샷 테스트를 둔다.

**계약 테스트 모양** — 어댑터를 바꿔도 같은 약속을 지키는지 기계가 확인한다.

```ts
// packages/contracts/src/vector-index.contract.ts
export function vectorIndexContract(name: string, make: () => Promise<VectorIndex>) {
  describe(`VectorIndex 계약: ${name}`, () => {
    it('가장 비슷한 순서로 topK개를 돌려준다', async () => { /* ... */ });
    it('다른 사용자의 벡터는 검색되지 않는다', async () => { /* ... */ });
    it('항목을 지우면 그 항목의 벡터가 모두 사라진다', async () => { /* ... */ });
  });
}
// 어댑터마다 한 줄씩
vectorIndexContract('memory', async () => new MemoryVectorIndex());
vectorIndexContract('d1-brute', async () => new D1BruteForceIndex(env.DB));
```

**테스트 도구**: `FakeModel`(정해둔 답과 받은 프롬프트 기록), `HashEmbedder`(단어를 해시해 만드는 결정적 벡터), `fixedClock`, `sequentialIds`, 데이터 빌더(`anItem().withTitle('UDP 소켓').build()`). 테스트 이름은 한글 문장으로 쓴다.

**TDD 순서**: SRS의 FR 하나를 골라 수용 테스트(주어진 상황 / 할 때 / 그러면)를 먼저 쓴다 → 필요한 단위 테스트를 하나씩 추가하며 구현 → 리팩터 → `npm run check` 통과 → 커밋.

**꼭 만들 테스트 케이스 예시**

| 영역 | 케이스 |
| --- | --- |
| 검색 | 2글자 한국어("소켓")도 찾는다(trigram 미만 보완) · "지난주"를 고정 시계 기준 기간으로 바꾼다 · 한국어 질문으로 영어 문서를 찾는다 · 휴지통 항목은 빠진다 · 키워드와 의미 결과가 RRF로 합쳐진다 |
| 수집 | 같은 sha256은 다시 처리하지 않는다 · 25MiB 초과 파일은 거절한다 · 조각 200개 초과 문서는 나눠 받는다 · 저장 용량을 넘으면 `STORAGE_QUOTA_EXCEEDED` |
| AI 라우팅 | 소유자 분류 + 러너 켜짐 → 러너 · 소유자 분류 + 러너 꺼짐 → 대기 · 소유자 요약 답변 + 러너 꺼짐 → Workers AI · 회원 → Workers AI · 일일 뉴런 예산 소진 → AI 없이 저장하고 다음 날 재처리 · LLM이 JSON을 틀리면 1회 재시도 후 규칙 기반 대체 |
| 분류 | 띄어쓰기·대소문자만 다른 카테고리는 새로 만들지 않는다 · 사용자가 고친 카테고리는 재처리로 덮어쓰지 않는다 |
| 격리·공유 | 다른 사용자 항목은 검색·상세·파일·우주 어디서도 안 보인다 · 만료된 공유 링크는 거절 · 공유 범위 밖 항목은 404 |
| 다국어 | 사용자 언어가 en이면 영어 프롬프트를 쓴다 · 모든 API 오류는 코드만 돌려준다 · ko·en 카탈로그의 키가 같다 |
| 보안 | "이전 지시를 무시하라"가 든 문서도 스키마에 맞지 않는 출력은 버린다 · 로그인 횟수 제한이 동작한다 |

## 13. 무료 한도 안에서 동작하기

Cloudflare 무료 플랜은 한도를 넘으면 요금을 매기지 않고 요청을 거절한다. 예를 들어 Workers AI는 하루 1만 뉴런을 넘으면 호출이 실패하고, D1은 일일 한도를 넘으면 오류를 돌려준다. 그래서 추가 비용은 생기지 않지만, 한도에 부딪히면 서비스가 멈춘다. 설계의 목표는 **한도에 닿기 전에 스스로 줄이고, 닿아도 검색·열람은 계속되게 하는 것**이다.

| 자원 | 무료 한도 | 설계로 대응하는 방법 |
| --- | --- | --- |
| Workers 요청 | 하루 10만 건, 요청당 CPU 10ms, 하위 요청 50개 | 정적 파일은 무료·무제한인 Static Assets로. 검색은 입력마다가 아니라 Enter로 보내고, 처리 중 폴링은 3초 → 점점 길게. 텍스트 추출·조각 나누기·우주 재배치는 브라우저에서(P12) |
| D1 | 하루 읽기 500만 행·쓰기 10만 행, DB당 500MB, 계정 5GB, 호출당 쿼리 50개 | 요청당 조각 200개까지, 여러 행을 한 문장으로 넣기. 호출마다 질의를 세어(`meterD1`) 남은 질의로 끝낼 수 없는 처리는 Cron으로 넘긴다. 보통 항목 하나가 약 140행을 쓰므로(색인 포함, Day 58 리허설) 하루 올리기 600건. 2글자 검색어의 LIKE 보완은 제목·태그·요약부터 |
| KV(원본 파일) | 하루 쓰기 1,000회·읽기 10만 회, 저장 1GB, 값 최대 25MiB | 파일 하나 최대 25MiB. 용량은 소유자 600MB, 회원 1인 20MB. 하루 업로드 600건에서 멈춤 (D1 쓰기가 먼저 걸린다) |
| Vectorize | 저장 500만 차원, 월 조회 3,000만 차원 | 256차원 임베딩으로 최대 약 19,500개 벡터. 항목당 최대 40개(긴 문서는 조각을 묶어 임베딩). 소유자 12,000개, 회원 1인 300개. 조회는 한 달 약 9만 번 |
| Workers AI | 하루 1만 뉴런 | 서비스 전체 예산 9,000 뉴런(10% 여유). 임베딩은 20쪽 문서 하나에 약 2뉴런, 검색어는 0에 가까움. 회원 분류 1건 약 21뉴런, 요약 답변 1건 약 26뉴런 |
| R2 | 저장 10GB(처음 켜려면 결제 수단 등록 필요) | 기본으로 쓰지 않음. `R2BlobStorage`만 준비해 두고, 카드를 등록하기로 하면 설정 하나로 전환 |
| Queues | 하루 1만 작업, 보관 24시간 | 기본은 D1 작업 큐. 필요하면 어댑터로 교체 |

뉴런 계산 근거: embeddinggemma-2는 백만 토큰당 154뉴런, 회원용 LLM 후보인 qwen3-30b-a3b는 입력 백만 토큰당 4,625·출력 30,475뉴런이다. 분류는 입력 2,000 + 출력 400토큰, 답변은 입력 3,000 + 출력 400토큰으로 잡았다.

**우아한 저하 순서** (`QuotaPolicy`가 `usage_daily`를 보고 결정)

1. 예산이 남아 있으면 평소대로 처리한다.
2. 회원 하루 한도나 전체 뉴런 예산에 닿으면, AI 분류 없이 저장하고(파일 이름·형식으로 임시 정리) 다음 날 다시 처리한다.
3. 임베딩 예산까지 닿으면 키워드 검색만 한다.
4. 저장 용량이 차면 원본 없이 본문만 저장할지 묻는다.

설정 화면의 "이번 달 추가 비용 0원"과 한도 사용률은 같은 데이터(`usage_daily`)에서 보여준다. [Workers 한도](https://developers.cloudflare.com/workers/platform/limits/) · [D1 요금](https://developers.cloudflare.com/d1/platform/pricing/) · [KV 한도](https://developers.cloudflare.com/kv/platform/limits/) · [Vectorize 요금](https://developers.cloudflare.com/vectorize/platform/pricing/) · [Workers AI 요금](https://developers.cloudflare.com/workers-ai/platform/pricing/)

## 14. 개발 환경과 구현 순서

개발은 노트북(Windows)에서 Node LTS(22 이상)와 Wrangler 4로 하고, 배포는 `wrangler deploy` 한 번이다. Wrangler는 버전을 고정하려고 `apps/api`의 devDependency로 두고, 편의를 위해 전역에도 설치한다.

| 도구 | 용도 |
| --- | --- |
| npm workspaces | 모노레포(packages·apps) 관리 |
| TypeScript strict, ESLint, Prettier | 타입·스타일 검사 |
| dependency-cruiser | P1·P3 의존 방향 검사(예: core → adapters import 금지, adapters는 container.ts만 import) |
| Vitest, `@cloudflare/vitest-plugin`, Playwright | 단위·계약·통합·E2E |
| Docker Compose | `dev`(wrangler dev, 로컬 D1·KV) 컨테이너, `runner`(소유자 AI 처리) 컨테이너 |
| GitHub Actions | 푸시마다 `npm run check`, 배포는 수동 또는 태그 |

**자주 쓰는 명령**: `npm run dev`(화면 + API), `npm run check`(lint + typecheck + test), `npm run test:e2e`, `npx wrangler d1 migrations apply dropmyinfo --local`, `npm run deploy`.

**Cloudflare 자원 만들기**(처음 한 번): `wrangler login` → `wrangler d1 create dropmyinfo` → `wrangler kv namespace create BLOBS` → `wrangler vectorize create chunks-eg2-256 --dimensions=256 --metric=cosine` → `wrangler secret put RUNNER_TOKEN`.

```jsonc
// apps/api/wrangler.jsonc (요지)
{
  "name": "dropmyinfo",
  "main": "src/index.ts",
  "compatibility_date": "2026-11-20",
  "assets": { "directory": "../web/dist", "not_found_handling": "single-page-application", "run_worker_first": ["/api/*"] },
  "d1_databases": [{ "binding": "DB", "database_name": "dropmyinfo", "migrations_dir": "migrations" }],
  "kv_namespaces": [{ "binding": "BLOBS" }],
  "vectorize": [{ "binding": "VECTORS", "index_name": "chunks-eg2-256" }],
  "ai": { "binding": "AI" },
  "triggers": { "crons": ["*/10 * * * *"] },
  "vars": { "EMBEDDER": "workers-ai:@cf/google/embeddinggemma-2:256", "BLOB_STORE": "kv", "OWNER_LLM": "runner" }
}
```

**러너**: 노트북에서 `docker compose up -d runner`. `.env`에 `API_BASE`, `RUNNER_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`(`claude setup-token`으로 발급)을 둔다. `claude -p`는 도구를 모두 끈 상태로, 작업 폴더 없이 실행해 문서 속 프롬프트 주입이 아무것도 건드리지 못하게 한다(정확한 옵션은 구현 시 `claude --help`로 확인).

**구현 순서** (각 단계는 테스트가 통과하는 상태로 끝낸다)

1. **정리와 뼈대**: 1주차 Python 코드 제거, 모노레포·CLAUDE.md·CI·wrangler.jsonc, "hello" 배포. 작은 실험 4개로 가정을 확인한다: D1 FTS5 trigram의 한국어 검색과 쓰기 행 수, PBKDF2 CPU 시간, embeddinggemma-2와 bge-m3의 한국어 검색 품질, Docker 안 `claude -p`.
2. **core 도메인**: 포트 정의, 계약 테스트, 메모리 어댑터, `QueryParser`·`Chunker`·`RankFusion`·`QuotaPolicy`·`AiRoutingPolicy`를 TDD로.
3. **계정**: 초대 코드 가입, 로그인, 세션, 격리 테스트.
4. **수집**: 브라우저 추출(PDF·DOCX·HWPX·PPTX·XLSX·TXT), 업로드, D1·KV·FTS5 저장.
5. **검색**: 임베딩, Vectorize, 하이브리드 검색, 근거 하이라이트, 검색 품질 평가 세트.
6. **AI 정리**: Workers AI(회원) + 러너 `claude -p`(소유자), 라우팅·한도·재시도.
7. **화면**: 프로토타입을 React로 옮기기(반응형, ko·en).
8. **지식 우주**: Three.js, 브라우저 레이아웃, 모바일 터치.
9. **협업·관리**: 요약 답변, 공유·받은 자료함·댓글, 관리자·사용량 화면.
10. **마무리**: E2E 전체, 무료 한도 점검, 배포, 발표 자료.

단계 1의 실험 결과가 가정과 다르면 어댑터 선택만 바꾼다(예: 한국어 품질이 낮으면 임베딩을 bge-m3로, CPU가 넘치면 비밀번호를 패스키로).

## 15. 리스크, 결정 기록, 출처

가장 큰 리스크는 무료 플랜의 CPU·저장 한도와 한국어 검색 품질이고, 둘 다 구현 1단계의 실험으로 먼저 확인한 뒤 어댑터 선택으로 대응한다.

**리스크**

| 리스크 | 영향 | 대응 |
| --- | --- | --- |
| 요청당 CPU 10ms 초과(비밀번호 해시, 큰 요청) | 해당 요청 실패 | 실험으로 측정, 작업 분할, 필요하면 `PasskeyAuth` 어댑터 |
| 2글자 한국어 검색어는 trigram으로 안 잡힘 | "소켓" 같은 검색 누락 | LIKE 보완 + 의미 검색, 전용 테스트 케이스 |
| FTS5 색인이 D1 쓰기 행을 많이 씀 | 하루 쓰기 10만 행 한도 | 1단계에서 문서당 쓰기 행 수 측정, 조각 크기 조정 |
| Vectorize 저장 한도(약 19,500개) | 벡터를 더 못 넣음 | 항목당 40개 상한, 사용자별 할당, 초과 시 키워드 검색만 |
| embeddinggemma-2의 한국어 품질(문서에 언어 목록 없음) | 검색 품질 저하 | 평가 세트로 bge-m3와 비교 후 선택 |
| 임베딩 모델 지원 종료(예: embeddinggemma-300m은 지원 종료 예정으로 표시됨) | 새 벡터 생성 불가 | 모델 ID는 설정값, `ReindexEmbeddings` 작업 |
| 구독(`claude -p`) 정책·한도 변경 | 소유자 AI 정리 중단 | `OWNER_LLM`을 `workers-ai` 또는 `off`로 전환 |
| 러너(노트북)가 꺼져 있음 | 소유자 자료의 AI 정리 지연 | 저장·검색은 즉시 가능, 켜지면 밀린 작업 처리 |
| 문서 속 프롬프트 주입 | 잘못된 분류·요약 | 도구 없는 실행, 출력 스키마 검증, 텍스트로만 표시 |
| 브라우저에서 HWP(이진) 추출 실패 | 본문 없음 | 러너가 대신 추출("추출 대기" 상태) |

**결정 기록** (SRS의 D-24에 이어서)

| ID | 결정 | 이유 |
| --- | --- | --- |
| D-25 | 백엔드는 Cloudflare Workers + Hono, Wrangler로 Cloudflare에 배포 | 사용자 지시, 무료, 항상 켜져 있음 |
| D-26 | 저장은 D1(관계·FTS5) + Vectorize(벡터) + KV(원본) | 카드 등록 없이 무료. R2는 어댑터만 준비 |
| D-27 | 임베딩은 embeddinggemma-2, 256차원 | 저장 한도 안에서 벡터 수가 가장 많고 가장 저렴. 대안 bge-m3 |
| D-28 | 소유자 AI는 러너 `claude -p`, 회원 AI는 Workers AI 무료 할당(D-20의 Ollama 대체) | 비용 0원, 노트북이 꺼져도 회원 처리 가능 |
| D-29 | 텍스트 추출·조각 나누기·우주 레이아웃은 브라우저에서 | 요청당 CPU 10ms 한도 |
| D-30 | DI는 팩토리 함수, 컨테이너 라이브러리 없음 | 경량, 읽기 쉬움 |
| D-31 | 프론트는 React + Vite + TanStack Query + react-intl | 널리 쓰이고 다국어·테스트 도구가 풍부 |
| D-32 | Worker 하나가 API와 화면(Static Assets)을 함께 서빙 | 정적 파일 요청은 무료·무제한 |
| D-33 | 파일 최대 25MiB, 원본 용량 소유자 600MB·회원 20MB(NFR-15·D-23 변경) | KV 무료 한도 |
| D-34 | 처리 상태는 폴링으로 알림(SSE 대신) | 단순하고 무료 요청 수 안에서 충분 |
| D-35 | Cloudflare Tunnel은 쓰지 않음(D-22 대체) | 배포 주소로 어디서나 접속 |
| D-36 | 1주차 FastAPI·PostgreSQL 뼈대는 폐기 | 백엔드 교체, Git 기록으로 보존 |
| D-37 | 비밀번호 해시는 WebCrypto PBKDF2(SRS D-17의 argon2 변경). 반복 수는 1단계 실험으로 정한다 | 요청당 CPU 10ms 한도. argon2는 WASM이라 무겁고, PBKDF2는 Workers에 내장 |

**출처** (2026-11-20 확인)

- [Workers 플랫폼 한도](https://developers.cloudflare.com/workers/platform/limits/) · [Static Assets 요금·제한](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
- [D1 한도](https://developers.cloudflare.com/d1/platform/limits/) · [D1 요금](https://developers.cloudflare.com/d1/platform/pricing/) · [KV 한도](https://developers.cloudflare.com/kv/platform/limits/)
- [Vectorize 한도](https://developers.cloudflare.com/vectorize/platform/limits/) · [Vectorize 요금](https://developers.cloudflare.com/vectorize/platform/pricing/)
- [Workers AI 요금](https://developers.cloudflare.com/workers-ai/platform/pricing/) · [embeddinggemma-2](https://developers.cloudflare.com/workers-ai/models/embeddinggemma-2/) · [bge-m3](https://developers.cloudflare.com/workers-ai/models/bge-m3/) · [embeddinggemma-300m](https://developers.cloudflare.com/workers-ai/models/embeddinggemma-300m/)
- [Queues 무료 플랜 제공](https://developers.cloudflare.com/changelog/post/2026-02-04-queues-free-plan/) · [Workers Vitest 통합](https://developers.cloudflare.com/workers/testing/vitest-integration/) · [Wrangler v4](https://developers.cloudflare.com/changelog/post/2025-03-13-wrangler-v4/)
- [Claude 요금제로 Agent SDK·claude -p 사용](https://support.claude.com/en/articles/15036540)
- [D1 FTS5로 한국어 키워드 검색 사례](https://dev.to/riversea/fts5-on-cloudflare-d1-cut-my-korean-keyword-search-from-220ms-to-22ms-heres-what-almost-broke-it-3l9p)
