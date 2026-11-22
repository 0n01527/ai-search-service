# 1만 개 검색 응답 시간

- 메모리 어댑터에서 core 처리 평균 8.5ms (키워드 후보 100·제목 50·상위 20)
- 실제 D1(FTS5)·Vectorize 시간은 배포 뒤 `/api/search`의 tookMs로 잰다 (docs/laptop-todo.md)
