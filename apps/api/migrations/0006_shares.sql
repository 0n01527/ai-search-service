-- 공유 링크 (FR-26). 토큰은 128비트 난수. 주인이 다시 복사할 수 있게 그대로 둔다 (D-40)
CREATE TABLE shares (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  target_id TEXT NOT NULL,
  access TEXT NOT NULL,
  member_ids TEXT NOT NULL DEFAULT '[]',
  can_upload INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX shares_owner ON shares(owner_id, created_at DESC);
