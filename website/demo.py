"""Onefold Demo. Cloud PostgreSQL feeds and a read-only project folder on the VM."""

import base64
from contextlib import asynccontextmanager
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
from threading import Lock
import time
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
import psycopg
from markdown_it import MarkdownIt
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool, PoolTimeout
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

HERE = Path(__file__).resolve().parent
load_dotenv(HERE.parent / ".env", interpolate=False)
STATIC = HERE / "static"


@asynccontextmanager
async def lifespan(app):
    with ConnectionPool(
        os.environ["DATABASE_URL"],
        kwargs=dict(row_factory=dict_row, prepare_threshold=None, connect_timeout=6,
                    application_name="onefold_demo"),
        min_size=0, max_size=3, max_idle=60, timeout=8, open=False,
    ) as pool:
        app.state.pool = pool
        yield


app = FastAPI(lifespan=lifespan, openapi_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.middleware("http")
async def local_only(request: Request, call_next):
    if request.method == "POST":
        if request.headers.get("origin") != f"{request.url.scheme}://{request.headers.get('host')}":
            return Response(status_code=403)
        if not request.headers.get("content-length", "").isdecimal():
            return Response(status_code=411)
        if int(request.headers["content-length"]) > 24_000:
            return Response(status_code=413)
    response = await call_next(request)
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; img-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; "
        "form-action 'self'"
    )
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store" if request.url.path.startswith("/api/") else "no-cache"
    return response


@app.exception_handler(psycopg.Error)
@app.exception_handler(PoolTimeout)
async def failed_database_request(_request, _exc):
    return JSONResponse({"detail": "Database unavailable. Try again shortly."}, status_code=503)


@app.get("/")
@app.get("/demo")
@app.get("/mub")
def home():
    return FileResponse(STATIC / "index.html")


# Activity can contain terminal output. Mask common credentials even in local previews.
SECRETS = re.compile(
    r"(?i)(?:postgres(?:ql)?://[^\s'\"]+|\b(?:sk-|gh[pousr]_)[a-z0-9_-]{16,}|"
    r"\b(?:bearer\s+|(?:[a-z0-9_]*(?:password|api_key|access_token|secret))\s*[=:]\s*)[^\s'\"]+)"
)


def preview(row):
    row["content"] = SECRETS.sub("[redacted]", row["content"])
    return row


# The version check is small even if some VM results are megabytes long.
# Include xmin so that likes, edits and reused IDs after resets all invalidate it.
@app.get("/api/data")
def data(request: Request, response: Response,
         author: Literal["agent", "onefold", "maintainer", "handoff"] | None = None,
         search: str = Query("", max_length=150),
         limit: int = Query(50, ge=1, le=2000)):
    with app.state.pool.connection() as db:
        db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        term = search.strip() or None
        versions = db.execute("""
            WITH log AS (
                SELECT 'activity' AS source, id, xmin::text AS version, created_at
                FROM activity WHERE (%(source)s::text IS NULL OR author = %(source)s)
                  AND (%(term)s::text IS NULL OR strpos(lower(content), lower(%(term)s)) > 0)
                UNION ALL
                SELECT 'handoff', id, xmin::text, created_at
                FROM handoff WHERE (%(source)s::text IS NULL OR %(source)s = 'handoff')
                  AND (%(term)s::text IS NULL OR strpos(lower(content), lower(%(term)s)) > 0)
                ORDER BY created_at DESC, id DESC LIMIT %(limit)s
            )
            SELECT * FROM log
            UNION ALL SELECT 'discussions', id, xmin::text, created_at FROM discussions
            ORDER BY created_at DESC, id DESC, source
        """, {"source": author, "term": term, "limit": limit + 1}).fetchall()
        etag = '"' + sha256(repr((author, term, limit, versions)).encode()).hexdigest() + '"'
        if request.headers.get("if-none-match") == etag:
            return Response(status_code=304, headers={"ETag": etag})
        response.headers["ETag"] = etag
        log = [v for v in versions if v["source"] != "discussions"]
        activity_ids = [v["id"] for v in log[:limit] if v["source"] == "activity"]
        handoff_ids = [v["id"] for v in log[:limit] if v["source"] == "handoff"]
        activity = db.execute("""
            SELECT id, author, created_at, left(content, 3000) AS content,
                   length(content) > 3000 AS clipped
            FROM activity WHERE id = ANY(%s)
            UNION ALL
            SELECT id, 'handoff', created_at, left(content, 3000), length(content) > 3000
            FROM handoff WHERE id = ANY(%s)
            ORDER BY created_at DESC, id DESC, author
        """, (activity_ids, handoff_ids)).fetchall()
        discussions = db.execute("""
            SELECT id, parent_id, user_name, message, created_at, likes
            FROM discussions ORDER BY id
        """).fetchall()
    return {"activity": [preview(row) for row in activity],
            "more": len(log) > limit, "discussions": discussions}


@app.get("/api/activity/{event_id}")
def activity_details(event_id: int, handoff: bool = False):
    with app.state.pool.connection() as db:
        row = db.execute("""
            SELECT id, author, created_at, left(content, 150000) AS content,
                   length(content) > 150000 AS clipped
            FROM activity WHERE id = %s AND NOT %s
            UNION ALL
            SELECT id, 'handoff', created_at, left(content, 150000), length(content) > 150000
            FROM handoff WHERE id = %s AND %s
        """, (event_id, handoff, event_id, handoff)).fetchone()
    if not row:
        raise HTTPException(404, "This activity is no longer in the log.")
    return preview(row)


class Comment(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    user_name: str = Field(min_length=1, max_length=32, pattern=r"^[\p{L}\p{N} ._-]+$")
    message: str = Field(min_length=1, max_length=4000, pattern=r"^[^\x00]+$")
    parent_id: int | None = Field(default=None, gt=0)


@app.post("/api/discussions", status_code=201)
def post_comment(comment: Comment):
    if comment.user_name.casefold() in {"maintainer", "onefold", "agent"}:
        raise HTTPException(422, "Choose a name other than Agent, Onefold or Maintainer.")
    with app.state.pool.connection() as db:
        if comment.parent_id is not None:
            parent = db.execute(
                "SELECT id FROM discussions WHERE id = %s FOR SHARE",
                (comment.parent_id,),
            ).fetchone()
            if not parent:
                raise HTTPException(409, "That thread is gone. Refresh and try again.")
        return db.execute("""
            INSERT INTO discussions (parent_id, user_name, message)
            VALUES (%s, %s, %s)
            RETURNING id, parent_id, user_name, message, created_at, likes
        """, (comment.parent_id, comment.user_name, comment.message)).fetchone()


class Reaction(BaseModel):
    liked: bool


@app.post("/api/discussions/{comment_id}/like")
def like(comment_id: int, reaction: Reaction):
    with app.state.pool.connection() as db:
        row = db.execute("""
            UPDATE discussions SET likes = greatest(0, likes + %s)
            WHERE id = %s RETURNING likes
        """, (1 if reaction.liked else -1, comment_id)).fetchone()
    if not row:
        raise HTTPException(404, "This message no longer exists.")
    return row


# This is a read-only view of the same guest used by the agent. No remote
# files are installed, and the requested path only travels as JSON on stdin.
READER = (HERE / "vm_reader.py").read_text()
MARKDOWN = MarkdownIt("commonmark", {"html": False}).disable("image").enable("table")
files_lock = Lock()
last_listing = None
last_check = 0


def vm_request(path=None):
    command = [
        "ssh", "-T", "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes",
        "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=3",
        "-i", str(Path.home() / ".ssh" / "testonefold_ed25519"),
        "-p", "2222", "onefold@127.0.0.1", "python3 -IB -c " + shlex.quote(READER),
    ]
    try:
        result = subprocess.run(command, input=json.dumps(path), capture_output=True,
                                text=True, timeout=6, check=True)
        payload = json.loads(result.stdout)
    except (OSError, ValueError, subprocess.SubprocessError):
        raise HTTPException(503, "VM unavailable. Start the project VM to read files.") from None
    if "error" in payload:
        raise HTTPException(404, payload["error"])
    return payload


@app.get("/api/files")
def files():
    global last_listing, last_check
    with files_lock:
        if last_listing is None or time.monotonic() - last_check > 1.5:
            last_listing = vm_request()
            last_check = time.monotonic()
        return last_listing


@app.get("/file")
def reader():
    return FileResponse(STATIC / "file.html")


@app.get("/api/file")
def read_file(path: str = Query(min_length=1, max_length=1024)):
    file = vm_request(path)
    if "media" in file:
        media = file["media"]
        if media not in {"image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"}:
            raise HTTPException(415, "Unsupported file type.")
        return Response(base64.b64decode(file["data"]), media_type=media)
    file["text"] = SECRETS.sub("[redacted]", file["text"])
    if path.lower().endswith((".md", ".markdown")):
        file["rendered"] = MARKDOWN.render(file["text"])
    return file


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=int(os.getenv("DEMO_PORT", "8667")),
                access_log=False)
