# DropMyInfo — 나만의 AI 검색엔진

드롭하면 AI가 분류·저장하고, 말로 검색하면 원문(근거 위치 포함)이나 요약을 돌려주는 개인 검색엔진.

## 실행

```
copy .env.example .env
docker compose up -d --build
```

- API 확인: http://localhost:8000/api/health
- API 문서(직접 드롭 테스트): http://localhost:8000/docs

## 구성

| 컨테이너 | 역할 |
| --- | --- |
| db | PostgreSQL 16 + pgvector (메타데이터·본문·벡터·작업 큐) |
| web | FastAPI — 드롭, 조회, 검색 API |
| worker | jobs 큐에서 작업을 가져와 추출·AI 분류·임베딩 처리 |

데이터는 Docker 볼륨 `db-data`, `files-data`에 저장됩니다.

## 진행 상황

- [x] 1주차: Docker 뼈대, 드롭 API, 중복 차단, 작업 큐, 텍스트 저장, 임시 검색
- [ ] 2주차: 형식별 추출(PDF·DOCX·HWP·OCR·URL), AI 분류, 임베딩, 하이브리드 검색
- [ ] 3주차: 지식 우주(Three.js), 화면
- [ ] 4주차: 공유·대시보드·테스트
