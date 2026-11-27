# 운영 문서 (배포·비밀값·러너·장애 대응)

모든 명령은 `apps/api`에서 `npx wrangler …`로 실행한다 (저장소에 고정된 버전을 쓰게).
OAuth 로그인(`wrangler login`)은 브라우저에서 직접 한다. 토큰·비밀번호는 저장소에 넣지 않는다.

## 1. 처음 배포

1. **로그인**: `npx wrangler login` → `npx wrangler whoami`로 계정 확인.
2. **자원 만들기** (나온 id를 `wrangler.jsonc`의 운영 값에 채운다):
   ```bash
   npx wrangler d1 create dropmyinfo
   npx wrangler kv namespace create BLOBS
   npx wrangler vectorize create chunks-eg2-256 --dimensions=256 --metric=cosine
   npx wrangler vectorize create-metadata-index chunks-eg2-256 --property-name=kind --type=string
   ```
   메타데이터 색인은 벡터를 넣기 **전에** 만든다 (나중에 만들면 그전 벡터에는 적용되지 않는다).
3. **마이그레이션**: `npx wrangler d1 migrations apply dropmyinfo --remote` → `0001`~`0010`이 모두 "applied"인지.
4. **비밀값**:
   ```bash
   openssl rand -base64 36 | tee /dev/stderr | npx wrangler secret put RUNNER_TOKEN   # 같은 값을 runner.env에
   npx wrangler secret list                                                          # RUNNER_TOKEN만 있어야 한다
   ```
   `vars`(공개 설정)와 `secret`(비밀)을 섞지 않는다. 로컬 전용 토큰은 `env.local.vars`에만 있다.
5. **배포**: `npm run deploy` (웹 빌드 → `wrangler deploy`). `https://dropmyinfo.<계정>.workers.dev/api/health`가 `{"ok":true}`.
6. **소유자 계정**: `DMI_OWNER_PASSWORD='…' node ../../scripts/create-owner.mjs --email … --name … --remote`
   (사용자가 하나라도 있으면 아무 일도 하지 않는다 → 두 번 실행해도 안전).
7. **확인**: 로그인 → PDF 드롭 → "완료" → 찾기 → 설정 → 사용량에 호출이 남는지. 보안 헤더는 `curl -sI https://…/ | grep -i content-security`.

## 2. 다시 배포 (코드가 바뀌었을 때)

```bash
npm run check                                     # 저장소 루트에서
cd apps/api
npx wrangler d1 migrations list dropmyinfo --remote   # 새 마이그레이션이 있으면
npx wrangler d1 migrations apply dropmyinfo --remote  # 배포 전에 (새 코드가 새 열을 쓰므로)
npm run deploy
```

마이그레이션은 열을 **더하기만** 한다 (지우거나 이름을 바꾸지 않는다) → 옛 코드가 새 DB에서도 돈다. 되돌리기는 `npx wrangler rollback`.

## 3. 노트북 러너 자동 시작

| 방법 | 명령 | 끄기 |
| --- | --- | --- |
| Docker | `docker compose up -d runner` (`restart: unless-stopped`) | `docker compose stop runner` |
| macOS (launchd) | `bash scripts/runner/install-autostart.sh` | `launchctl unload ~/Library/LaunchAgents/com.dropmyinfo.runner.plist` |
| Linux (systemd 사용자) | `bash scripts/runner/install-autostart.sh` | `systemctl --user disable --now dropmyinfo-runner` |
| Windows | `powershell -File scripts\runner\install-autostart.ps1` | `schtasks /Delete /TN "DropMyInfo runner" /F` |

러너는 `runner.env`를 읽는다 (`DMI_URL`, `RUNNER_TOKEN`, 선택 `CLAUDE_MODEL`·`CLAUDE_ANSWER_MODEL`). 로그는 `~/.dropmyinfo/runner.log`.
설정 화면의 "AI 처리 방식"에 러너가 켜졌는지(최근 90초 안의 신호)가 보인다.

## 4. 시연 계정과 시연 자료

```bash
# 소유자가 초대 코드를 만들고(설정 → 관리), 그 코드로 시연 회원을 만든 뒤:
python3 scripts/demo/seed.py https://dropmyinfo.<계정>.workers.dev demo@example.com '<비밀번호>'
```

강의 PDF(20쪽·소켓), 회의록 DOCX, 발표 PPTX, 예산 XLSX, 한글 HWPX, 스터디 카톡 대화, 과제 안내 메일, 링크를 넣는다. **사진은 넣지 않는다** (화면 예시는 형식 배지로).
시연 회원은 시연이 끝나면 설정 → 계정 → 탈퇴로 모두 지운다.

## 5. 장애 대응

| 증상 | 먼저 볼 것 | 조치 |
| --- | --- | --- |
| 화면이 안 뜬다 | `curl https://…/api/health`, Cloudflare 대시보드 → Workers → 로그 | 직전 배포가 원인이면 `npx wrangler rollback` |
| 자료가 계속 "처리 중" | 설정 → 대기열, `npx wrangler tail`의 `[cron]` 줄 | Cron이 도는지(2분마다), `jobs` 표의 실패 이유: `npx wrangler d1 execute dropmyinfo --remote --command "SELECT kind, status, attempts, error FROM jobs WHERE status != 'done' ORDER BY created_at DESC LIMIT 20"` → 설정 → 대기열에서 "다시 시도" |
| 소유자 자료만 "AI 정리 대기" | 러너가 켜졌나 (설정의 러너 표시, `~/.dropmyinfo/runner.log`) | 러너 켜기, 또는 설정에서 처리 방식을 Workers AI로 |
| "오늘 AI 예산을 다 썼어요" | 설정 → 사용량, 서비스 뉴런 합계 | 정상 동작(무료 한도 보호). 자정(UTC)에 풀린다. 그동안 규칙 분류·키워드 검색 |
| 하루 올리기 한도 | `usage_daily`의 `uploads`('*') | 정상 동작. 600건/일 (D1 쓰기 보호) |
| 데이터를 잘못 지웠다 | 언제였나 | 7일 안이면 Time Travel ([backup.md](backup.md) 3절), 원본은 그 사용자의 내보내기 zip |
| 러너 토큰이 새었다 | — | `openssl rand -base64 36`으로 새로 만들어 `wrangler secret put RUNNER_TOKEN` → `runner.env` 바꾸고 러너 재시작. 옛 토큰은 즉시 무효 |
| 누군가 초대 없이 가입하려 한다 | 설정 → 관리 | 가입은 초대 코드로만 된다. 필요하면 "새 가입 막기" |

로그 보기: `npx wrangler tail --format pretty` (요청·Cron·오류). 개인 자료 본문은 로그에 남기지 않는다.

## 6. 정기 점검

- 매주: D1 백업 (`npm run backup`, [backup.md](backup.md) 2절의 cron·작업 스케줄러로 자동)
- 매주: 설정 → 사용량에서 뉴런·호출 추이, 실패한 작업
- 매달: `npm outdated`와 보안 공지 확인 후 의존성 올리기 (`npm run check`·`npm run e2e` 통과 뒤 배포)
