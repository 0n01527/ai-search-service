-- 취업 준비 워크스페이스 (설계서 5장). 원본·조각은 items·chunks 그대로, 여기는 해석 결과와 내 판정.
CREATE TABLE career_docs (
  item_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  purpose TEXT NOT NULL,          -- posting | experience | other
  status TEXT NOT NULL,           -- pending | done | failed
  by TEXT,                        -- rules | claude
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, item_id)
);
CREATE TABLE competencies (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  name_en TEXT,
  kind TEXT NOT NULL,             -- common | job
  aliases TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (user_id, id)
);
CREATE TABLE postings (
  item_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',
  employment TEXT NOT NULL DEFAULT '',
  deadline TEXT,
  stages TEXT NOT NULL DEFAULT '[]',
  duties TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, item_id)
);
CREATE TABLE requirements (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  posting_id TEXT NOT NULL,
  ord INTEGER NOT NULL,
  text TEXT NOT NULL,
  kind TEXT NOT NULL,             -- must | pref
  competency_id TEXT,
  chunk_id TEXT NOT NULL,
  quote TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX requirements_posting ON requirements (user_id, posting_id, ord);
CREATE TABLE experiences (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  item_id TEXT,
  ord INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  period TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',
  s TEXT NOT NULL DEFAULT '', t TEXT NOT NULL DEFAULT '', a TEXT NOT NULL DEFAULT '', r TEXT NOT NULL DEFAULT '',
  skills TEXT NOT NULL DEFAULT '[]',
  competency_ids TEXT NOT NULL DEFAULT '[]',
  evidence TEXT NOT NULL DEFAULT '[]',
  edited TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX experiences_item ON experiences (user_id, item_id);
CREATE TABLE matches (
  requirement_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  posting_id TEXT NOT NULL,
  experience_id TEXT,
  verdict TEXT NOT NULL,          -- met | partial | missing
  reason TEXT NOT NULL DEFAULT '',
  by TEXT NOT NULL,               -- rules | claude | me
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, requirement_id)
);
CREATE INDEX matches_posting ON matches (user_id, posting_id);
CREATE TABLE gap_meta (
  posting_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  next_steps TEXT NOT NULL DEFAULT '[]',
  by TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, posting_id)
);
CREATE TABLE applications (
  posting_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  dates TEXT NOT NULL DEFAULT '{}',
  memo TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, posting_id)
);
CREATE TABLE interview_questions (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  posting_id TEXT NOT NULL,
  ord INTEGER NOT NULL,
  text TEXT NOT NULL,
  kind TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '{}',
  answer TEXT NOT NULL DEFAULT '',
  feedback TEXT NOT NULL DEFAULT '[]',
  by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX interview_posting ON interview_questions (user_id, posting_id, ord);
