-- 노트북 러너 하트비트 (설계서 8장)
CREATE TABLE runner_presence (
  runner_id TEXT PRIMARY KEY,
  last_seen INTEGER NOT NULL,
  capabilities TEXT NOT NULL DEFAULT '[]'
);
-- 요약 답변 캐시 (Day 23·26에서 사용)
CREATE TABLE answers (
  cache_key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  answer TEXT NOT NULL,
  citations TEXT NOT NULL,
  chunk_ids TEXT NOT NULL,
  locale TEXT NOT NULL,
  provider TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX answers_user ON answers(user_id, created_at);
