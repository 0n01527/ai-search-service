# 구현 전 조사 기록 (2026-11-22)

구현 방향을 정하는 외부 사실만 적는다. 바뀌면 이 문서와 코드(LIMITS, 어댑터)를 같이 고친다.

| 주제 | 확인한 사실 | 구현에 반영 |
| --- | --- | --- |
| 임베딩 모델 | `@cf/google/embeddinggemma-2`: 다국어, `input` 문자열 배열, 출력 `data[i].embedding`, `dimensions` 128·256·512·768(Matryoshka), 문맥 8,192토큰, $0.0017/M 토큰(≈ 154.5뉴런/M) | `WorkersAiEmbedder`는 256차원, 질문은 `task: search result \| query: …`, 문서는 `title: … \| text: …` 접두사. 질문·문서 차원 같게 |
| 회원 LLM | `@cf/qwen/qwen3-30b-a3b-fp8`: 입력 4,625·출력 30,475뉴런/M, `response_format`(json_object·json_schema) 지원, Qwen3는 기본으로 생각(thinking) 모드 | 프롬프트 끝에 `/no_think`, 응답에서 `<think>…</think>` 제거, JSON 모드 + core 검증 |
| Vectorize | 무료: 저장 500만 차원, 월 조회 3,000만 차원, 인덱스당 namespace 1,000개, 벡터 ID 64바이트, topK 최대 100(값·메타데이터 반환 시 50), 쓰기는 비동기(바로 조회 안 됨) | 사용자별 namespace(최대 1,000명), 조회 topK 50, 새 항목은 키워드 검색이 먼저 잡고 벡터는 몇 초 뒤 합류 |
| 한글 문서 | `@ssabrojs/hwpxjs`(MIT, 브라우저 ESM 약 730KB): HWP 5.0 `hwpToText`·`hwpToMarkdown`, HWPX `HwpxReader.loadFromArrayBuffer` → `extractText`·`extractMarkdown` | Day 15 추출기를 이 라이브러리로, 동적 import(필요할 때만 받기). 실패하면 "추출 대기" |
| PDF | pdfjs-dist는 `GlobalWorkerOptions.workerSrc` 필수, Vite에서는 `?url` import | Day 14에서 `pdf.worker.min.mjs?url` |

출처: developers.cloudflare.com(embeddinggemma-2 모델 페이지, Workers AI 요금, Vectorize 한도·변경 기록), pkgstats(@ssabrojs/hwpxjs).

## 결정 D-38: 원본 업로드는 multipart 대신 두 단계 (2026-11-22)

- 무료 Workers는 요청당 CPU 10ms다. 25MiB multipart를 Worker가 파싱하면 넘을 위험이 있다.
- 그래서 `POST /api/items`(JSON: 메타 + 조각 최대 200개)로 항목을 만들고, 원본은 `PUT /api/items/:id/file`에 본문 그대로 보내 KV에 스트림으로 흘려 넣는다.
- sha256은 브라우저가 계산하고 서버는 다시 계산하지 않는다(같은 이유). 키에 userId가 들어가 다른 사용자에게 영향이 없다.
- 태그는 `items.tags` JSON 컬럼과 `json_each`로 거른다(별도 tags 표 대신, 쓰기 행 수를 줄임).

## 결정 D-39: 뉴런 예산 지키기 (2026-11-22)

- 호출 전에 뉴런을 넉넉히 어림한다(분류는 입력 2,000·출력 400토큰 상한으로 약 21뉴런). 어림이 실제보다 작으면 예산을 넘는다.
- 합계 확인과 기록이 한 번에 묶이지 않아, 동시에 여러 작업이 돌면 예산(8,000)을 조금 넘을 수 있다. LLM 예산 8,000과 서비스 예산 9,000, 무료 한도 10,000 사이의 여유가 이를 받아 준다. Workers AI가 한도로 거절해도 작업은 다시 시도한 뒤 규칙으로 정리된다.
- 시뮬레이션: 회원 30명이 각자 30건(900건)을 하루에 넣어도 뉴런 합계 ≤ 8,000, 나머지는 규칙으로 저장되고 다음 날 다시 처리된다.
