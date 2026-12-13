"""Original PDFs and the SQLite catalog, scoped to a signed workspace."""

import hashlib
import os
import sqlite3
import uuid
from contextlib import contextmanager
from pathlib import Path

from fastapi import HTTPException

from .config import DATA

UPLOADS = DATA / "uploads"


@contextmanager
def db():
    connection = sqlite3.connect(DATA / "documents.sqlite3", timeout=15)
    connection.row_factory = sqlite3.Row
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def initialize():
    DATA.mkdir(parents=True, exist_ok=True, mode=0o700)
    UPLOADS.mkdir(exist_ok=True, mode=0o700)
    with db() as connection:
        connection.execute("""
            CREATE TABLE IF NOT EXISTS documents (
                id TEXT PRIMARY KEY,
                owner TEXT NOT NULL,
                name TEXT NOT NULL,
                status TEXT NOT NULL,
                pages INTEGER NOT NULL DEFAULT 0
            )
        """)
        connection.execute(
            "CREATE INDEX IF NOT EXISTS documents_by_owner ON documents(owner)"
        )


initialize()


def directory(owner: str) -> Path:
    folder = UPLOADS / hashlib.sha256(owner.encode()).hexdigest()
    folder.mkdir(exist_ok=True, mode=0o700)
    return folder


def list_documents(owner: str) -> list[dict]:
    with db() as connection:
        rows = connection.execute(
            "SELECT id, name, status, pages FROM documents "
            "WHERE owner = ? ORDER BY rowid DESC",
            (owner,),
        ).fetchall()
    return [dict(row) for row in rows]


def owned(owner: str, document_id: str) -> dict:
    try:
        if str(uuid.UUID(document_id)) != document_id:
            raise ValueError("Noncanonical document ID")
    except ValueError as error:
        raise HTTPException(404, "Document not found.") from error
    with db() as connection:
        row = connection.execute(
            "SELECT * FROM documents WHERE owner = ? AND id = ?",
            (owner, document_id),
        ).fetchone()
    if row is None:
        raise HTTPException(404, "Document not found.")
    return dict(row)


def path_for(owner: str, document_id: str, *, require_file: bool = True) -> Path:
    owned(owner, document_id)
    path = directory(owner) / (document_id + ".pdf")
    if require_file and (path.is_symlink() or not path.is_file()):
        raise HTTPException(404, "Document not found.")
    return path


def save(owner: str, name: str, content: bytes, pages: int) -> dict:
    document_id = str(uuid.uuid4())
    path = directory(owner) / (document_id + ".pdf")
    # A client filename is display text only; it never becomes a storage path.
    display_name = name.replace("\\", "/").rsplit("/", 1)[-1]
    display_name = "".join(char for char in display_name if char.isprintable())[:150]
    display_name = display_name.strip() or "document.pdf"
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(descriptor, "wb") as stream:
            stream.write(content)
        with db() as connection:
            connection.execute(
                "INSERT INTO documents(id, owner, name, status, pages) "
                "VALUES (?, ?, ?, 'uploaded', ?)",
                (document_id, owner, display_name, pages),
            )
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return {
        "id": document_id,
        "name": display_name,
        "status": "uploaded",
        "pages": pages,
    }


def remove(owner: str, document_id: str):
    path = path_for(owner, document_id, require_file=False)
    with db() as connection:
        # Keep the library operation compatible with a later, separately added index.
        table = connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'chunks'"
        ).fetchone()
        if table:
            connection.execute(
                "DELETE FROM chunks WHERE owner = ? AND document_id = ?",
                (owner, document_id),
            )
        result = connection.execute(
            "DELETE FROM documents WHERE owner = ? AND id = ?", (owner, document_id)
        )
        if result.rowcount != 1:
            raise HTTPException(404, "Document not found.")
        # An unlink failure rolls the catalog transaction back rather than reporting
        # success with an inaccessible original left on disk.
        path.unlink(missing_ok=True)
