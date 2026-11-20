-- DropMyInfo 초기 스키마 (1주차 뼈대)
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;   -- 한국어 부분 검색용 임시. pg_bigm 도입 시 교체

CREATE TABLE categories (
    id         SERIAL PRIMARY KEY,
    parent_id  INT REFERENCES categories(id) ON DELETE SET NULL,
    name       TEXT NOT NULL,
    color      TEXT,
    x REAL, y REAL, z REAL
);

CREATE TABLE items (
    id            BIGSERIAL PRIMARY KEY,
    kind          TEXT NOT NULL,              -- file | url | text
    original_name TEXT,
    mime_type     TEXT,
    source_url    TEXT,
    file_path     TEXT,
    sha256        TEXT UNIQUE,
    title         TEXT,
    summary_short TEXT,
    summary_long  TEXT,
    doc_type      TEXT,
    doc_date      DATE,
    category_id   INT REFERENCES categories(id) ON DELETE SET NULL,
    status        TEXT NOT NULL DEFAULT 'queued', -- queued | processing | ready | failed
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at    TIMESTAMPTZ,
    x REAL, y REAL, z REAL, x2d REAL, y2d REAL
);

CREATE TABLE item_texts (
    item_id    BIGINT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    markdown   TEXT NOT NULL,
    char_count INT NOT NULL
);
CREATE INDEX item_texts_trgm ON item_texts USING gin (markdown gin_trgm_ops);

CREATE TABLE chunks (
    id           BIGSERIAL PRIMARY KEY,
    item_id      BIGINT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    ord          INT NOT NULL,
    text         TEXT NOT NULL,
    page         INT,
    start_offset INT,
    embedding    vector(1024)
);
CREATE INDEX chunks_trgm ON chunks USING gin (text gin_trgm_ops);
CREATE INDEX chunks_embedding ON chunks USING hnsw (embedding vector_cosine_ops);

CREATE TABLE tags (id SERIAL PRIMARY KEY, name TEXT UNIQUE NOT NULL);
CREATE TABLE item_tags (
    item_id BIGINT REFERENCES items(id) ON DELETE CASCADE,
    tag_id  INT REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (item_id, tag_id)
);

CREATE TABLE links (
    src_item_id BIGINT REFERENCES items(id) ON DELETE CASCADE,
    dst_item_id BIGINT REFERENCES items(id) ON DELETE CASCADE,
    score       REAL NOT NULL,
    PRIMARY KEY (src_item_id, dst_item_id)
);

CREATE TABLE jobs (
    id         BIGSERIAL PRIMARY KEY,
    item_id    BIGINT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    step       TEXT NOT NULL DEFAULT 'process',
    status     TEXT NOT NULL DEFAULT 'queued',  -- queued | running | done | failed
    attempts   INT NOT NULL DEFAULT 0,
    error      TEXT,
    locked_at  TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX jobs_queued ON jobs (created_at) WHERE status = 'queued';

CREATE TABLE ai_usage (
    id            BIGSERIAL PRIMARY KEY,
    item_id       BIGINT REFERENCES items(id) ON DELETE SET NULL,
    purpose       TEXT NOT NULL,   -- classify | answer
    provider      TEXT NOT NULL,   -- subscription | api | ollama | off
    model         TEXT,
    input_tokens  INT,
    output_tokens INT,
    ms            INT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE answers (
    query_hash TEXT PRIMARY KEY,
    chunk_ids  BIGINT[] NOT NULL,
    answer     TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE shares (
    token       TEXT PRIMARY KEY,
    category_id INT REFERENCES categories(id) ON DELETE CASCADE,
    expires_at  TIMESTAMPTZ,
    can_upload  BOOLEAN NOT NULL DEFAULT false,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE comments (
    id         BIGSERIAL PRIMARY KEY,
    item_id    BIGINT REFERENCES items(id) ON DELETE CASCADE,
    author     TEXT NOT NULL,
    body       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
