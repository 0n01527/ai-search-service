# 잡도리 — 나만의 취업 준비 워크스페이스

채용 공고와 내 경험 자료(과제 보고서·동아리·알바·수상 기록)를 넣으면, 공고가 요구하는 역량을 **원문 문장과 함께** 뽑아
내 경험 카드에 이어 주는 웹 서비스. 내 PC의 Docker 컨테이너 하나에서 돌고, 나 혼자 쓴다.
생성형 AI와 서비스 개발 기말 프로젝트.

> **이름 잡도리**: Job + 도토리. 우리말 "잡도리"(단단히 준비하거나 대책을 세움)이기도 하다. 다람쥐 도큐리가 겨울을 대비해 도토리를 모으듯, 경험을 모아 두었다가 공고와 면접 때 꺼내 쓴다.
> 처음 주제(자료 정리·검색)일 때 이름은 DropMyInfo였다. 저장소·Docker 이미지·내보내기 형식 id(`dropmyinfo-export`)는 기존 자료와 맞추려고 그대로 둔다.

- **추가 비용 0원**: AI는 내 Claude 구독(`claude setup-token`)만 쓴다. 종량제 API 키가 보이면 서버가 시작하지 않는다.
- **합격을 예측하지 않는다**: 요구 항목마다 충족·부분·부족과 그 근거 경험을 보여 주고, 판정은 내가 바꿀 수 있다. 준비도는 겹침 비율일 뿐이다.
- **글은 내가 쓴다**: 자소서를 대신 쓰지 않는다. 경험을 STAR로 정리하고, 면접 답을 점검만 한다.
- **Claude가 없어도 돈다**: 모든 기능은 규칙으로 먼저 결과를 내고, Claude가 켜져 있으면 그 결과를 다듬는다.

| 화면 | 하는 일 |
| --- | --- |
| 첫 화면 | 로그인 전. 가을 숲에서 도토리를 든 도큐리(마우스를 따라 기우는 2.5D). 도토리를 누르면 로그인, 로그인하면 도큐리가 자료 폴더로 폴짝 |
| 홈 | 오늘 할 일 추천(이유와 함께), 다가오는 마감, 넣은 자료 안에서 말로 찾기 |
| 공고 | 공고를 넣으면 필수·우대 요구 항목, 하는 일, 전형 절차, 마감을 뽑는다. 마감 순 목록 |
| 공고 하나 (갭 분석) | 요구 항목마다 판정·근거 경험·원문 문장(형광펜), 준비도, 다음에 할 일, 맞춤 추천(비슷한 공고·메울 내 자료) |
| 경험 | 자료에서 STAR 경험 카드를 만들고 고친다 (고친 칸은 AI가 다시 덮지 않음), 꼬리질문이 들어올 빈 디테일 점검 |
| 자소서 도우미 | 문항에 맞는 경험 카드 3장, 공백 포함 글자 수·STAR 점검 (글은 내가 씀) |
| 면접 준비 | 공고와 내 경험에서 나올 질문, 답을 쓰면 STAR·숫자·직무 연결 점검 |
| 대화 연습 | 내 답에서 단어를 집어 파고드는 꼬리질문 훈련(디테일 7가지 점검), 시간을 재는 20분 모의 대화, 연습하다 떠오른 생각 메모(남음) |
| 지원 현황 | 관심 → 지원 → 서류 합격 → 인적성·코테 → 면접 → 최종 보드, 단계마다 날짜 |
| 역량 지도 | 면접 기본기 기준 여섯 갈래 육각형 + 갈래별 가로 막대(%), 공고를 고르면 그 공고 기준, 빈 필수 역량, 직무 트렌드 |
| 자료함 · 도토리 창고 · 설정 | 확장자 폴더별 자료 목록, 경험 카드가 쌓이면 넓어지는 창고(볼 빵빵 도큐리), 사용량(누가·무엇에·날마다, 토큰은 접어 둠)·대기열·내보내기 |

마스코트 **도큐리**(도큐먼트 + 도토리, 자료를 모으는 다람쥐)가 평소·올릴 때·완료·오류 표정으로 화면 상태를 같이 알려 준다 ([디자인 시스템](docs/design-system.md)).

## 기말 프로젝트 제출 자료 (2026.12.02 발표)

| 자료 | 링크 |
|---|---|
| 기말 발표 자료 PDF | [presentation/잡도리_기말발표.pdf](presentation/잡도리_기말발표.pdf) |
| 발표 대본 | [presentation/잡도리_발표대본.md](presentation/잡도리_발표대본.md) |
| 개발 과정 (날짜별 단계) | [아래 '개발 과정'](#개발-과정-커밋-기록으로-보기) |
| 전체 커밋 기록 | [commits/main](https://github.com/0n01527/ai-search-service/commits/main/) |

## 켜기 (Windows, Docker Desktop)

1. Docker Desktop을 켠다.
2. Claude 구독 토큰을 만든다 (한 번, 1년 유효): 터미널에서 `claude setup-token` → 나온 `sk-ant-oat01-…`를 복사.
3. `start.bat`을 두 번 누른다. 처음에는 `.env`가 열린다: 이메일·비밀번호·토큰을 채우고 저장한 뒤 다시 `start.bat`.
4. 브라우저에서 http://localhost:8787 (내 PC에서만 열린다).

끄기는 `stop.bat`. 자료는 Docker 볼륨 `dmi-data`에 남는다. 명령으로 하려면:

```bash
cp .env.example .env          # 채우기. .env는 커밋하지 않는다
docker compose up -d --build  # 켜기
docker compose logs -f app    # 로그
docker compose stop           # 끄기
```

토큰을 비워 두면 Claude 없이 규칙만으로 돈다. 나중에 토큰을 넣고 다시 켜면 그때부터 Claude가 다듬는다.

## 시연 자료 넣기

사진·개인 자료가 없는 가상의 공고 3개, 경험 5개, 메모 1개가 `scripts/demo/data/career/`에 있다.

```bash
pip install playwright && python -m playwright install chromium
python3 scripts/demo/seed.py http://localhost:8787 <이메일> <비밀번호>
```

서버 없이 화면만 보여 줄 때는 **시연판**: `npm run build:demo` → `apps/web/dist-demo/`를 아무 정적 서버로 연다.
로그인된 가짜 API에 같은 시연 자료가 들어 있고, 서버와 같은 core 규칙으로 돈다 (Claude 다듬기·PDF·OCR만 빠짐, 새로고침하면 처음으로).

## 구조 (경량 헥사고날)

```
apps/
  server/     내 PC판 서버: Node http + Hono 앱, SQLite(node:sqlite), 작업 루프, 러너 자식 프로세스 (container.ts가 조립)
  api/        HTTP 라우트(Hono)·작업 처리·마이그레이션 (서버가 그대로 쓴다)
  runner/     claude -p 를 부르는 러너 (서버가 만든 프롬프트만 받는다)
  web/        React 19 화면 (Vite). 글자 뽑기·OCR·zip은 브라우저에서
packages/
  core/       도메인·포트·유스케이스. career/ = 취업 준비 (외부 라이브러리 import 없음)
  contracts/  포트 계약 테스트 — 메모리·SQLite 어댑터가 같은 테스트를 통과
  adapters-node/  SQLite(D1 호환 층)·파일 저장소·e5 임베딩
  adapters-cloudflare/ D1 SQL 어댑터 (SQLite 위에서 그대로 재사용)
  adapters-local/ 메모리 어댑터 (테스트·가짜 API)
  extractors/ PDF·DOCX·PPTX·XLSX·HWP(X)·카톡·메일·OCR
  api-contract/ zod 스키마 (화면·API 공용)
  i18n/       ko·en 문구
```

설계 원칙과 작업 규칙은 [`CLAUDE.md`](CLAUDE.md), 설계 요약은 [`docs/design.md`](docs/design.md)
(원본: [설계서](https://claude.ai/artifact/T4UzUE2JUviPTdu5sSNUqn) · [SRS+PRD](https://claude.ai/artifact/3wZxT4cbovnVdwrajysRRg)).

## 개발 과정 (커밋 기록으로 보기)

전체 과정은 [커밋 기록](https://github.com/0n01527/ai-search-service/commits/main/)에 그대로 남아 있다. 작업 하나에 커밋 하나, 모든 커밋은 `npm run check`(린트·타입·테스트)를 통과한 뒤에만 남겼다.

| 날짜 | 단계 | 무엇을 했나 |
| --- | --- | --- |
| 11/20 | 처음 구상 | Docker Compose 뼈대, 드롭 API, 작업 큐, HTML 프로토타입 |
| 11/22 ~ 11/25 | 1판: 자료 검색 서비스 (DropMyInfo) | Day 1~59 계획대로: 모노레포·규칙 검사 → 도메인·포트·계약 테스트 → 로그인 → 업로드·글자 뽑기(PDF·HWP·OCR) → 임베딩·하이브리드 검색 → 분류·노트북 러너 → 3D 지식 우주 → 내보내기·PWA·다국어 → 전체 E2E·보안 점검 |
| 11/27 | 방향 전환: 취업 준비 | 내 PC판(Node + SQLite + Docker)으로 옮기고, 공고 해석·경험 카드·갭 분석·면접·지원 보드 추가 |
| 11/29 ~ 11/30 | 기능 늘리기·실제 점검 | 추천, 대화 연습, 새 디자인, 마스코트 도큐리, 노트북 실제 브라우저·실제 Claude 점검에서 나온 문제 고치기, 이름을 잡도리로 |
| 12/01 | 채용 동향·실제 공고 | 2026 채용 흐름 반영(AI 활용 역량 질문·자소서 점검), 공공데이터포털 공식 API로 실제 공공기관 공고, 경험과 맞는 순 추천 |
| 12/02 | 발표 전 다듬기 | 갭 분석을 사람 말로(갖춘 것·보완할 것·지원 조건), 공고에 '하게 될 일', 휴지통 자료 제외, 여백·정렬·도토리 창고 |

1판의 Day 계획과 설계 문서는 [지난 판 문서](docs/archive/)에, 노트북에서 실제로 확인하고 고친 기록은 [내 PC에서 확인할 것](docs/laptop-todo.md)에 있다.

## 개발

필요한 것: Node 22 이상. E2E는 Python 3.11+와 Playwright.

```bash
npm ci
npm run check                 # 린트·타입·의존 규칙·단위·계약·API 테스트 (커밋 전에 반드시, CI도 같음)
npm run build:server && DMI_OWNER_EMAIL=me@example.com DMI_OWNER_PASSWORD=password1 npm run start:local
cd apps/web && VITE_API=mock npx vite   # 서버 없이 화면만 (가짜 API가 서버와 같은 core 규칙을 메모리로 돌림)
npm run e2e                   # 서버 빌드 → 빈 데이터로 6개 조합(3크기 × ko·en) 전체 시나리오
```

## 문서

- [설계 요약](docs/design.md) · [디자인 시스템](docs/design-system.md) · [받아들이기 기준](docs/acceptance.md) · [운영(켜기·백업·문제 해결)](docs/operations.md)
- [남은 일](docs/plan.md) · [내 PC에서 확인할 것](docs/laptop-todo.md) · [지난 판(Cloudflare) 문서](docs/archive/)
