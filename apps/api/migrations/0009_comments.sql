-- 댓글 (FR-28): 항목마다. 주인(user_id) 기준으로 나눠 둔다. 게스트는 표시 이름만 남긴다
CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  author_kind TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_user_id TEXT,
  share_id TEXT,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX comments_item ON comments(user_id, item_id, created_at);
