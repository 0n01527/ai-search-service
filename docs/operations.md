# 운영 — 내 PC에서 켜고, 백업하고, 고치기

## 켜기·끄기

| 할 일 | 방법 |
| --- | --- |
| 처음 켜기 | Docker Desktop 켜기 → `start.bat` → 열린 `.env`에 이메일·비밀번호(8자 이상)·Claude 토큰 → 저장 → `start.bat` 한 번 더 |
| 켜기 / 끄기 | `start.bat` / `stop.bat` (또는 `docker compose up -d --build` / `docker compose stop`) |
| 로그 | `docker compose logs -f app` |
| 상태 | http://localhost:8787/api/health, 컨테이너 HEALTHCHECK |
| 코드 바꾼 뒤 | `docker compose up -d --build` (볼륨의 자료는 그대로, 마이그레이션은 시작할 때 자동) |

`.env`의 비밀번호 줄은 계정을 처음 만들 때만 쓰인다. 로그인한 뒤 설정에서 비밀번호를 바꾸고 `.env`의 비밀번호 줄은 지운다.

## Claude 토큰

- 만들기: Windows 터미널에서 `claude setup-token` (구독 로그인 → `sk-ant-oat01-…`, 1년 유효) → `.env`의 `CLAUDE_CODE_OAUTH_TOKEN`.
- 넣으면 다음 시작부터 Claude가 공고 해석·경험 카드·갭 분석·면접 질문을 다듬는다. 비우면 규칙만.
- `ANTHROPIC_API_KEY`(종량제)는 넣지 않는다. 넣으면 서버가 시작하지 않는다 (돈이 새지 않게).
- 모델: `CLAUDE_MODEL`(해석, 기본 haiku), `CLAUDE_ANSWER_MODEL`(갭 분석·면접·요약, 기본 sonnet).
- 사용량은 설정 → 사용량에 용도(분류·답변·취업)별로 쌓인다.

## 백업과 옮기기

두 가지가 있다.

1. **화면에서 전체 내보내기** (설정 → 내보내기): 원본 파일 + 메타데이터 zip. 다른 PC에서 복원 가능. 취업 데이터(공고 해석·카드)는 복원 뒤 다시 해석된다.
2. **볼륨 통째로** (취업 데이터·판정·면접 답까지 그대로):

```bash
docker compose stop
docker run --rm -v ai-search-service_dmi-data:/data -v "%cd%":/b dropmyinfo:latest tar czf /b/dmi-backup.tgz -C /data .
docker compose start
```

볼륨 이름은 `docker volume ls`로 확인한다 (폴더 이름이 앞에 붙는다). 되돌리기는 같은 명령에서 `tar xzf /b/dmi-backup.tgz -C /data`.
`dmi-backup.tgz`에는 내 자료가 다 들어 있으니 저장소에 넣지 않는다.

## 문제 해결

| 증상 | 볼 것 |
| --- | --- |
| 화면이 안 열림 | Docker Desktop이 켜져 있는지, `docker compose ps`, 8787 포트를 다른 프로그램이 쓰는지 |
| 휴대폰에서 열기 | `.env`에 `DMI_BIND=0.0.0.0` → `start.bat` → 휴대폰에서 `http://<노트북 IP>:8787` (같은 와이파이, `ipconfig`의 IPv4 주소). HTTPS가 아니어서 로그인 쿠키는 `dmi-sid`(Secure 없음)로 바뀐다. 쓰고 나면 다시 지운다 |
| 로그인 안 됨 | 처음이면 `.env`의 이메일·비밀번호(8자 이상)가 채워졌는지. 로그에 "owner" 줄 |
| 공고가 "해석 중"에서 안 넘어감 | 설정 → 대기열에서 `career` 작업 상태. 스캔 PDF는 OCR이 끝나야 해석된다 |
| Claude가 다듬지 않음 (모두 "규칙") | `.env` 토큰, 로그의 러너 줄. 토큰 만료면 `claude setup-token`을 다시 |
| 서버가 바로 꺼짐 | 로그에 ANTHROPIC_API_KEY 안내가 있으면 `.env`에서 그 줄을 지운다 |
| 준비도가 이상함 | 공고 화면에서 요구 항목의 필수/우대와 판정을 직접 고친다 (내 판정은 AI가 덮지 않음) |
