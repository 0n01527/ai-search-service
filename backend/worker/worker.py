"""DropMyInfo worker — 1주차 뼈대.

jobs 테이블에서 작업을 하나씩 가져와(SKIP LOCKED) 처리한다.
지금은 텍스트 파일만 본문을 저장하고 ready로 바꾼다.
2주차: 형식별 추출(PDF/DOCX/HWP/OCR/URL) → AI 분류 1회 → 조각·임베딩 → 좌표.
"""
import time
import traceback
from pathlib import Path

from app.db import connect

MAX_ATTEMPTS = 3  # NFR-13
TEXT_TYPES = {"text/plain", "text/markdown"}


def claim_job(conn):
    return conn.execute(
        """UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_at = now()
           WHERE id = (
               SELECT id FROM jobs
               WHERE status = 'queued' OR (status = 'running' AND locked_at < now() - interval '10 minutes')
               ORDER BY created_at
               FOR UPDATE SKIP LOCKED
               LIMIT 1)
           RETURNING id, item_id, attempts"""
    ).fetchone()


def process(conn, item_id: int):
    item = conn.execute("SELECT * FROM items WHERE id = %s", (item_id,)).fetchone()
    conn.execute("UPDATE items SET status = 'processing' WHERE id = %s", (item_id,))

    has_text = conn.execute(
        "SELECT 1 FROM item_texts WHERE item_id = %s", (item_id,)
    ).fetchone()
    if not has_text and item["file_path"]:
        name = (item["original_name"] or "").lower()
        if item["mime_type"] in TEXT_TYPES or name.endswith((".txt", ".md")):
            body = Path(item["file_path"]).read_text(encoding="utf-8", errors="replace")
            conn.execute(
                "INSERT INTO item_texts (item_id, markdown, char_count) VALUES (%s, %s, %s)",
                (item_id, body, len(body)),
            )
        # TODO(2주차): PDF·DOCX·HWP·이미지 OCR·URL 추출

    conn.execute("UPDATE items SET status = 'ready' WHERE id = %s", (item_id,))


def main():
    print("worker started", flush=True)
    while True:
        try:
            with connect() as conn:
                job = claim_job(conn)
                conn.commit()
                if not job:
                    time.sleep(2)
                    continue
                try:
                    process(conn, job["item_id"])
                    conn.execute("UPDATE jobs SET status = 'done' WHERE id = %s", (job["id"],))
                except Exception as exc:  # noqa: BLE001
                    conn.rollback()
                    final = job["attempts"] >= MAX_ATTEMPTS
                    conn.execute(
                        "UPDATE jobs SET status = %s, error = %s WHERE id = %s",
                        ("failed" if final else "queued", str(exc), job["id"]),
                    )
                    if final:
                        conn.execute("UPDATE items SET status = 'failed' WHERE id = %s", (job["item_id"],))
                    traceback.print_exc()
        except Exception:  # DB 연결 끊김 등
            traceback.print_exc()
            time.sleep(5)


if __name__ == "__main__":
    main()
