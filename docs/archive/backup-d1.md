# 백업과 복원 (FR-31, NFR-14)

자료는 세 군데에 있다. 각각 지키는 방법이 다르다.

| 저장소 | 무엇 | 지키는 방법 |
|---|---|---|
| D1 | 사용자·항목 메타데이터·본문 조각·벡터 사본·공유·사용량 | ① Time Travel(자동, 7일) ② 주 1회 `.sql` 백업 |
| KV | 원본 파일 | 설정 → 내보내기 zip (사용자마다) |
| Vectorize | 의미 검색 벡터 | 다시 만들 수 있다: D1 `vectors` 표에 사본이 있고, 없으면 임베딩 작업을 다시 돌린다 |

## 1. 사용자: 내보내기 zip과 복원 (설정 화면)

- **내보내기**: 설정 → 내보내기 → "모두 zip으로 받기". 브라우저가 원본을 하나씩 받아 sha256을 다시 확인하고 zip으로 묶는다. 서버는 목록만 만든다(Worker CPU를 쓰지 않음).
  - `files/<카테고리>/<파일 이름>`: 원본
  - `text/<카테고리>/<제목>.txt`: 원본을 남기지 않은 항목(링크·본문만)의 본문
  - `manifest.json`: 제목·요약·태그·카테고리·메모·sha256과 zip 안 경로
- **복원**: 설정 → 복원 → zip 고르기. 같은 sha256이 이미 있으면 건너뛰므로 같은 zip을 여러 번 넣어도 된다. 요약이 있는 항목은 AI를 다시 부르지 않고 임베딩만 다시 한다.
- 다른 도구로 다시 압축한 zip(deflate)도 읽는다. `manifest.json`을 고치면 형식 검사에서 거절된다.

## 2. 운영자: D1 주 1회 백업

`wrangler d1 export`는 가상 표(FTS5)가 있는 DB를 내보내지 못한다([Cloudflare 문서](https://developers.cloudflare.com/d1/best-practices/import-export-data/)). 우리 DB에는 키워드 검색용 `chunks_fts`가 있으므로, 일반 표만 읽어 `INSERT` 문으로 쓰는 스크립트를 쓴다. `chunks_fts`는 복원할 때 `chunks` 트리거가 다시 만든다.

```bash
# 노트북에서 (wrangler login 뒤)
node scripts/backup/d1-backup.mjs --remote            # → backups/d1-dropmyinfo-<시각>.sql (+ .counts.json)
```

- `backups/`는 `.gitignore`에 있다. 개인 자료가 들어 있으니 저장소에 올리지 않는다.
- 백업 중에는 표마다 500행씩 `SELECT`만 한다. D1 무료 한도(하루 읽기 500만 행)에 비해 작다.

### 주 1회 자동 실행

macOS·Linux (`crontab -e`, 매주 일요일 새벽 3시 7분):

```cron
7 3 * * 0 cd ~/ai-search-service && /usr/bin/env node scripts/backup/d1-backup.mjs --remote >> backups/backup.log 2>&1
```

Windows (PowerShell, 관리자 아님):

```powershell
schtasks /Create /SC WEEKLY /D SUN /ST 03:07 /TN "DropMyInfo D1 backup" /TR "cmd /c cd /d %USERPROFILE%\ai-search-service && node scripts\backup\d1-backup.mjs --remote >> backups\backup.log 2>&1"
```

오래된 백업은 직접 지운다 (예: 최근 8개만 남기기).

### 백업 파일로 복원

빈 DB에 마이그레이션을 먼저 적용하고, 백업 파일을 실행한다.

```bash
cd apps/api
# 새 DB를 만들었다면 wrangler.jsonc의 database_id를 바꾼 뒤
npx wrangler d1 migrations apply dropmyinfo --remote
npx wrangler d1 execute dropmyinfo --remote --file ../../backups/d1-dropmyinfo-<시각>.sql
```

로컬에서 백업 → 복원이 같은지 확인하는 스크립트 (로그인 필요 없음):

```bash
bash scripts/backup/verify-local.sh
# 같음: SELECT … → …  (사용자·항목·카테고리·벡터 BLOB·FTS 검색 결과까지 비교)
```

## 3. 실수했을 때: D1 Time Travel

D1은 무료 플랜에서도 최근 **7일** 안의 아무 시점으로 되돌릴 수 있다([Cloudflare 문서](https://developers.cloudflare.com/d1/reference/time-travel/)).

```bash
cd apps/api
npx wrangler d1 time-travel info dropmyinfo                                   # 지금의 bookmark
npx wrangler d1 time-travel info dropmyinfo --timestamp="2026-11-24T03:00:00+09:00"  # 그 시점의 bookmark
npx wrangler d1 time-travel restore dropmyinfo --bookmark=<위에서 받은 bookmark>
```

- **복원은 DB를 그 자리에서 덮어쓴다.** 복원 결과에 나오는 "이전 bookmark"를 적어 두면 복원을 되돌릴 수 있다.
- 진행 중이던 요청은 오류가 난다. 사용자가 적은 새벽에 한다.
- KV의 원본과 Vectorize는 되돌아가지 않는다. 되돌린 시점 뒤에 올린 파일은 D1에 행이 없으므로 보이지 않을 뿐 KV에 남는다. 되돌린 시점 뒤에 지운 파일은 D1에 다시 나타나지만 원본이 없으므로, 그 사용자의 내보내기 zip으로 복원한다.
