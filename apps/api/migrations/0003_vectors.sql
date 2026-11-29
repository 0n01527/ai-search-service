-- 벡터 등록부: Vectorize에 넣은 벡터 ID를 사용자별로 기억한다 (개수 한도·사용자 삭제용)
-- 로컬(d1-brute)에서는 값(vec)까지 여기에 두고 직접 코사인을 계산한다
CREATE TABLE vectors (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('chunk', 'item')),
  vec BLOB,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX vectors_item ON vectors(user_id, item_id);
CREATE INDEX vectors_kind ON vectors(user_id, kind);
