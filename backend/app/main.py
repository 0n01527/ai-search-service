"""DropMyInfo web API — 1주차 뼈대.

드롭(POST /api/items) → 원본 저장 + items/jobs 등록 → 202 즉시 응답.
실제 처리(추출·AI·임베딩)는 worker가 jobs 테이블에서 가져가 수행한다.
"""
import hashlib
import os
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

from .db import connect

FILES_DIR = Path(os.environ.get("FILES_DIR", "/data/files"))
FILES_DIR.mkdir(parents=True, exist_ok=True)
MAX_BYTES = 100 * 1024 * 1024  # NFR-15: 파일 1개 최대 100MB

app = FastAPI(title="DropMyInfo")


@app.get("/api/health")
def health():
    with connect() as conn:
        conn.execute("SELECT 1")
    return {"ok": True}


@app.post("/api/items", status_code=202)
async def create_item(
    file: UploadFile | None = File(default=None),
    url: str | None = Form(default=None),
    text: str | None = Form(default=None),
):
    if file is not None:
        data = await file.read()
        if len(data) > MAX_BYTES:
            raise HTTPException(413, "파일은 최대 100MB까지 저장할 수 있어요.")
        kind, name, mime = "file", file.filename, file.content_type
    elif url:
        data, kind, name, mime = url.encode(), "url", url, "text/uri-list"
    elif text:
        data, kind, name, mime = text.encode(), "text", None, "text/plain"
    else:
        raise HTTPException(400, "file, url, text 중 하나가 필요해요.")

    sha = hashlib.sha256(data).hexdigest()

    with connect() as conn:
        # FR-06: 같은 내용이면 다시 처리하지 않는다
        dup = conn.execute(
            "SELECT id, status FROM items WHERE sha256 = %s", (sha,)
        ).fetchone()
        if dup:
            return {"id": dup["id"], "status": dup["status"], "duplicate": True}

        file_path = None
        if kind == "file":
            file_path = str(FILES_DIR / sha)
            Path(file_path).write_bytes(data)

        item = conn.execute(
            """INSERT INTO items (kind, original_name, mime_type, source_url, file_path, sha256, title)
               VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id, status""",
            (kind, name, mime, url if kind == "url" else None, file_path, sha, name),
        ).fetchone()
        if kind == "text":
            conn.execute(
                "INSERT INTO item_texts (item_id, markdown, char_count) VALUES (%s, %s, %s)",
                (item["id"], text, len(text)),
            )
        conn.execute("INSERT INTO jobs (item_id) VALUES (%s)", (item["id"],))

    return {"id": item["id"], "status": item["status"], "duplicate": False}


@app.get("/api/items")
def list_items(limit: int = 50):
    with connect() as conn:
        rows = conn.execute(
            """SELECT id, kind, title, original_name, summary_short, status, created_at
               FROM items WHERE deleted_at IS NULL
               ORDER BY created_at DESC LIMIT %s""",
            (limit,),
        ).fetchall()
    return rows


@app.get("/api/items/{item_id}")
def get_item(item_id: int):
    with connect() as conn:
        row = conn.execute("SELECT * FROM items WHERE id = %s", (item_id,)).fetchone()
    if not row:
        raise HTTPException(404, "항목을 찾을 수 없어요.")
    return row


@app.get("/api/items/{item_id}/file")
def get_item_file(item_id: int):
    with connect() as conn:
        row = conn.execute(
            "SELECT file_path, original_name, mime_type FROM items WHERE id = %s", (item_id,)
        ).fetchone()
    if not row or not row["file_path"]:
        raise HTTPException(404, "원본 파일이 없어요.")
    return FileResponse(row["file_path"], filename=row["original_name"], media_type=row["mime_type"])


@app.get("/api/search")
def search(q: str, limit: int = 20):
    """1주차 임시 검색: 본문 부분 일치(pg_trgm). 2주차에 의미 검색과 합친 하이브리드로 교체."""
    with connect() as conn:
        rows = conn.execute(
            """SELECT i.id, i.title, i.summary_short,
                      substring(t.markdown from greatest(position(%s in t.markdown) - 60, 1) for 200) AS snippet
               FROM items i JOIN item_texts t ON t.item_id = i.id
               WHERE i.deleted_at IS NULL AND t.markdown ILIKE '%%' || %s || '%%'
               ORDER BY i.created_at DESC LIMIT %s""",
            (q, q, limit),
        ).fetchall()
    return rows
