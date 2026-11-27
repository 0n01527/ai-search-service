# 노트북에서 할 일

클라우드 작업 공간에서는 할 수 없어 노트북으로 미룬 일. 끝나면 줄을 지운다.

- [ ] Day 2: `wrangler login` → `wrangler d1 create dropmyinfo` → `wrangler kv namespace create BLOBS` → `wrangler vectorize create chunks-eg2-256 --dimensions=256 --metric=cosine` → 나온 ID를 `apps/api/wrangler.jsonc`에 채우기 → `npm run deploy -w @dmi/api`
- [ ] Day 4: `scripts/experiments/`의 세 실험을 돌려 `docs/experiments.md` 표를 채우기
- [ ] 이 저장소 번들을 노트북 저장소에 합치고 GitHub에 푸시

## Day 15 확인 (실제 한글 파일)

- 클라우드 작업 공간에서는 한컴오피스로 만든 진짜 HWP 5.0 샘플을 만들 수 없어 HWPX(라이브러리로 생성)와 깨진 HWP만 시험했다.
- 노트북에서 내 강의자료·과제 HWP 몇 개를 드롭해 본문이 나오는지 확인하고, 안 나오면 그 파일은 러너(Day 24)가 맡는지 본다. 개인 정보가 든 파일은 저장소에 넣지 않는다.

## Day 17 확인 (URL 수집)

- 클라우드 작업 공간은 외부 사이트에 나갈 수 없어 가짜 응답으로만 시험했다. 노트북 `wrangler dev`에서 실제 기사 링크(네이버 뉴스, 티스토리, 위키백과 등 3~4개)를 붙여넣어 제목·본문이 잡히는지 본다.

## Day 18 확인 (임베딩·Vectorize)

1. 인덱스와 메타데이터 색인 만들기 (메타데이터 색인은 벡터를 넣기 전에):
   `npx wrangler vectorize create chunks-eg2-256 --dimensions=256 --metric=cosine`
   `npx wrangler vectorize create-metadata-index chunks-eg2-256 --property-name=kind --type=string`
2. 배포 뒤 20쪽 PDF 하나를 넣고 `ai_usage`의 neurons를 본다(설계 추정: 약 2뉴런).
   `npx wrangler d1 execute dropmyinfo --remote --command "SELECT purpose, input_tokens, neurons FROM ai_usage ORDER BY created_at DESC LIMIT 5"`
3. Vectorize 쓰기는 비동기라 넣고 몇 초 뒤부터 의미 검색에 잡히는지 확인한다.

## Day 21 확인 (검색 품질, 실제 임베딩)

1. `EVAL_EMBEDDER=workers-ai CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… npm run eval` → `docs/eval/search-embeddinggemma-2.md` (목표 hit@5 80%)
2. 실제 자료 세트: 내 자료 200건에서 뽑은 문서와 질문 50개를 `eval/private/dataset.json`(.gitignore)에 만들고 `EVAL_SET=eval/private/dataset.json`로 다시 돌린다.
3. 가장 좋은 조합의 가중치·의미 하한을 `wrangler.jsonc`의 `MIN_VECTOR_SCORE`와 검색 기본값에 반영한다.
4. 배포 뒤 `/api/search` 응답의 `tookMs`로 실제 D1·Vectorize 시간을 잰다.

## Day 24 확인 (노트북 러너)

1. 러너 토큰 만들기: `openssl rand -base64 36` → `npx wrangler secret put RUNNER_TOKEN` → 같은 값을 `runner.env`에.
2. `claude` 로그인 확인(Pro): `claude -p "안녕" --output-format json --model haiku --tools ""`
3. 바로 실행: `npm run build -w @dmi/runner && DMI_URL=… RUNNER_TOKEN=… npm start -w @dmi/runner`
   또는 Docker: `docker compose up -d runner` (호스트 ~/.claude를 붙여 씀).
4. 확인할 것: 러너를 끈 채 PDF를 드롭 → "AI 정리 대기" → 러너를 켜면 곧 "완료"(처리 경로: 러너). 회원 자료는 러너 로그에 나타나지 않아야 한다.
5. 진짜 HWP(한컴오피스로 만든 것) 중 브라우저가 못 읽은 파일이 러너에서 추출되는지.

## Day 30 재배치
- [ ] 노트북 크롬에서 실제 자료로 `재배치` 시간 재기(Worker, 2,000개 목표 10초 안), 계산 중 화면 스크롤·입력이 끊기지 않는지

## Day 31 지식 우주
- [ ] `python3 scripts/e2e/universe.py http://127.0.0.1:4173 /tmp/shots 5000`을 노트북(실제 GPU)에서 돌려 `fps5000`이 50 이상인지 (가짜 API 빌드: `VITE_API=mock npx vite build --outDir /tmp/webmock && npx vite preview --outDir /tmp/webmock --port 4173`)
- [ ] 휴대폰에서 한 손가락 회전·두 손가락 확대·별 탭 → 하단 시트

## Day 35 배포와 M2 시연 (노트북)
- [ ] `npx wrangler login`(OAuth — 직접), `wrangler d1 migrations apply dropmyinfo --remote` (0001~0010)
- [ ] Vectorize 인덱스 `chunks-eg2-256`(cosine, 256) + 메타데이터 인덱스 `item_id`, `wrangler.jsonc`의 운영 env 값 확인
- [ ] `wrangler secret put RUNNER_TOKEN`, `npm run deploy` → workers.dev 주소에서 `/api/health`
- [ ] 배포 주소로 `python3 scripts/e2e/must.py https://<주소>` (가짜 API 대신 실제 서버이므로 가입은 실제 초대 코드로: 스크립트의 HOSEO-7K2F를 새 코드로 바꿔 실행)
- [ ] 실제 20쪽 PDF를 드롭해 "완료"까지 시간 재기 (NFR-02: 60초)
- [ ] 이 저장소를 노트북의 `0n01527/ai-search-service`에 합치고 push

## Day 40 요약 답변
- [ ] 러너를 켠 채 소유자로 "소켓 경계 정리해줘" → 러너가 `sonnet`으로 답하는지(`CLAUDE_ANSWER_MODEL`), 같은 질문 두 번째는 캐시로
- [ ] 러너를 끄고 같은 질문을 조금 바꿔 → Workers AI(qwen3)가 바로 답하는지, 뉴런이 `ai_usage`에 남는지

## Day 49 백업
- [ ] 배포 뒤 첫 백업: `node scripts/backup/d1-backup.mjs --remote` → `backups/d1-dropmyinfo-….sql`가 생기는지 (wrangler login 필요)
- [ ] 주 1회 자동 실행 등록 (docs/backup.md의 crontab 또는 Windows 작업 스케줄러 줄을 그대로)
- [ ] Time Travel 확인: `npx wrangler d1 time-travel info dropmyinfo` 가 bookmark를 보여 주는지 (복원은 연습하지 말 것: 덮어쓴다)
- [ ] 소유자 계정으로 설정 → 내보내기 zip을 받아 두고, 다른 브라우저 프로필의 새 회원 계정에 복원해 보기

## Day 50 PWA·모바일
- [ ] 배포 주소를 안드로이드 크롬으로 열고 "앱 설치" → 홈 화면 아이콘(마스크 아이콘이 잘리지 않는지)
- [ ] 갤러리에서 사진 공유 → DropMyInfo → 홈에 처리 카드, 크롬에서 링크 공유 → 링크로 저장
- [ ] 아이폰 사파리: 공유 대상은 지원되지 않으므로 "추가 → 파일 선택·사진 찍기·붙여넣기"로 되는지
- [ ] `python3 scripts/e2e/pwa.py https://<주소>` (가입 계정으로 로그인하도록 스크립트의 이메일·비밀번호를 바꿔)

## Day 51 접근성 (axe)
- [ ] axe-core 정식 검사 (내려받기가 필요해 노트북에서, 허락 뒤): `npx @axe-core/cli http://127.0.0.1:4173/login` 과 로그인 뒤 화면들. 심각(critical·serious) 0건인지
      (여기서는 `scripts/e2e/audit.py`가 대비·이름·포커스·넘침을 직접 검사해 0건)
- [ ] 휴대폰 실제 기기에서 VoiceOver/TalkBack으로 홈 → 찾기 → 결과 열기

## Day 55 유튜브
- [ ] 배포 주소에서 자막 있는 강의 영상 링크를 붙여 넣기 → "자막 03:12" 위치로 검색되는지. 비어 오면(PoToken·데이터센터 IP 차단) 제목·설명만 저장되는지 확인하고 `docs/research.md`에 결과를 적기
- [ ] 막힌다면: 러너(노트북, 가정 IP)에서 자막을 받는 경로를 붙일지 결정 (Workers는 그대로 제목만)

## Day 56 1인칭 비행
- [ ] 노트북 크롬(실제 GPU)에서 2,000개 별로 비행 중 프레임 속도 50 이상인지: `python3 scripts/e2e/flight.py`의 `fps_flying_2000` (여기 SwiftShader는 3)
- [ ] 실제 마우스로 포인터 잠금 → 둘러보기가 자연스러운지(감도), Esc 한 번에 비행만 끝나는지
