-- 받은 자료함 (FR-27): 공유 링크로 받은 사람이 보낸 자료. 소유자가 승인하기 전에는 검색·우주에 나오지 않는다 (items.status = 'inbox')
CREATE TABLE inbox (
  item_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  share_id TEXT NOT NULL,
  guest_name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  needs_extraction INTEGER NOT NULL DEFAULT 0,
  file_pending INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX inbox_user ON inbox(user_id, created_at DESC);
