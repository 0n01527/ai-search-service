-- 항목·조각·카테고리·키워드 색인·작업 큐·일일 합계 (설계서 8장)
CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  parent_id TEXT,
  color TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX categories_user ON categories(user_id);

CREATE TABLE items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  blob_key TEXT,
  source_url TEXT,
  status TEXT NOT NULL,
  summary_short TEXT NOT NULL DEFAULT '',
  summary_long TEXT NOT NULL DEFAULT '',
  doc_type TEXT NOT NULL DEFAULT '',
  category_id TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  doc_date TEXT,
  entities TEXT NOT NULL DEFAULT '[]',
  memo TEXT NOT NULL DEFAULT '',
  user_edited TEXT NOT NULL DEFAULT '{}',
  ai_provider TEXT,
  text_length INTEGER NOT NULL DEFAULT 0,
  x REAL, y REAL, z REAL, x2 REAL, y2 REAL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  trashed_at INTEGER
);
CREATE INDEX items_user_created ON items(user_id, created_at DESC, id DESC);
CREATE INDEX items_user_sha ON items(user_id, sha256);
CREATE INDEX items_user_category ON items(user_id, category_id);
CREATE INDEX items_trashed ON items(trashed_at) WHERE trashed_at IS NOT NULL;

CREATE TABLE chunks (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  ord INTEGER NOT NULL,
  text TEXT NOT NULL,
  locator TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX chunks_item ON chunks(user_id, item_id, ord);

-- 키워드 색인: 글자 3개 단위(trigram), 본문은 chunks에만 두고 색인만 따로 (실험 ①: 조각당 2행 쓰기)
CREATE VIRTUAL TABLE chunks_fts USING fts5(text, content='chunks', content_rowid='rowid', tokenize='trigram');
CREATE TRIGGER chunks_ai AFTER INSERT ON chunks BEGIN
  INSERT INTO chunks_fts(rowid, text) VALUES (new.rowid, new.text);
END;
CREATE TRIGGER chunks_ad AFTER DELETE ON chunks BEGIN
  INSERT INTO chunks_fts(chunks_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
END;
CREATE TRIGGER chunks_au AFTER UPDATE OF text ON chunks BEGIN
  INSERT INTO chunks_fts(chunks_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
  INSERT INTO chunks_fts(rowid, text) VALUES (new.rowid, new.text);
END;

CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  item_id TEXT,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  run_after INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER,
  leased_by TEXT,
  payload TEXT NOT NULL DEFAULT '{}',
  error TEXT,
  version INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX jobs_ready ON jobs(status, kind, run_after, created_at);
CREATE INDEX jobs_user ON jobs(user_id, created_at DESC);

CREATE TABLE ai_usage (
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  purpose TEXT NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  neurons REAL NOT NULL,
  ms INTEGER NOT NULL,
  day TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX ai_usage_day ON ai_usage(day, user_id);

-- 무료 한도 감시용 일일 합계. user_id '*'는 서비스 전체
CREATE TABLE usage_daily (
  day TEXT NOT NULL,
  user_id TEXT NOT NULL,
  neurons REAL NOT NULL DEFAULT 0,
  ai_calls INTEGER NOT NULL DEFAULT 0,
  kv_writes INTEGER NOT NULL DEFAULT 0,
  uploads INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id)
);
