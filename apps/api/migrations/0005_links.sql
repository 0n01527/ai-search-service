-- 지식 우주 연결선: 임베딩할 때 가장 비슷한 항목 3개(유사도 0.75 이상)를 기록해 둔다
-- (우주를 볼 때 Worker가 쌍마다 유사도를 계산하지 않아도 되게: 무료 CPU 10ms)
CREATE TABLE item_links (
  user_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  other_id TEXT NOT NULL,
  score REAL NOT NULL,
  PRIMARY KEY (user_id, item_id, other_id)
);
CREATE INDEX item_links_other ON item_links(user_id, other_id);
