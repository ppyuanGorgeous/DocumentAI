import io
import sqlite3
import uuid
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfWriter

TEST_TOKEN = "test-only-documentai-service-token-with-32-characters"
OWNER = "session:00000000-0000-4000-8000-000000000001"
OTHER = "session:00000000-0000-4000-8000-000000000002"


def headers(owner=OWNER):
    return {"Authorization": "Bearer " + TEST_TOKEN, "x-documentai-owner": owner}


def pdf_bytes(pages=2, *, encrypted=False):
    writer = PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=612, height=792)
    if encrypted:
        writer.encrypt("test-only-password")
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


@pytest.fixture
def service(tmp_path, monkeypatch):
    monkeypatch.setenv("DOCUMENTAI_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("AGENT_SERVICE_TOKEN", TEST_TOKEN)
    from api import documents, storage
    from api.main import app

    monkeypatch.setattr(documents, "TOKEN", TEST_TOKEN)
    monkeypatch.setattr(storage, "DATA", tmp_path)
    monkeypatch.setattr(storage, "UPLOADS", tmp_path / "uploads")
    storage.initialize()
    with TestClient(app) as client:
        yield client, storage, documents


def upload(client, *, content=None, filename="sample-policy.pdf", owner=OWNER):
    if content is None:
        content = pdf_bytes()
    return client.post(
        "/documents", headers=headers(owner),
        files={"file": (filename, content, "application/pdf")},
    )


def test_health_and_service_authentication_fail_closed(service, monkeypatch):
    client, _, documents = service
    assert client.get("/health").json() == {"status": "ok"}
    assert client.get("/documents").status_code == 401
    assert client.get("/documents", headers={**headers(), "Authorization": "Bearer wrong"}).status_code == 401
    monkeypatch.setattr(documents, "TOKEN", "short")
    assert client.get("/documents", headers=headers()).status_code == 401


@pytest.mark.parametrize("owner", ["", "session:", "user:alice", "session:../../secret", "session:" + "x" * 100])
def test_invalid_workspace_identity_is_rejected(service, owner):
    client, _, _ = service
    assert client.get("/documents", headers=headers(owner)).status_code == 401


def test_pdf_round_trip_keeps_actual_page_count_and_persists(service):
    client, storage, _ = service
    content = pdf_bytes(3)
    response = upload(client, content=content, filename="../../政策.pdf")
    assert response.status_code == 201
    document = response.json()
    assert document == {
        "id": document["id"], "name": "政策.pdf", "status": "uploaded", "pages": 3
    }
    uuid.UUID(document["id"])
    path = storage.path_for(OWNER, document["id"])
    assert path.read_bytes() == content
    assert path.name == document["id"] + ".pdf"
    assert path.stat().st_mode & 0o777 == 0o600
    storage.initialize()  # Reopening the catalog never resets persisted records.
    assert client.get("/documents", headers=headers()).json() == [document]
    original = client.get("/documents/" + document["id"], headers=headers())
    assert original.status_code == 200
    assert original.content == content
    assert original.headers["content-type"] == "application/pdf"
    assert original.headers["content-security-policy"] == "sandbox"
    assert original.headers["cache-control"] == "private, no-store"
    assert original.headers["content-disposition"].startswith("inline;")
    partial = client.get("/documents/" + document["id"], headers={**headers(), "Range": "bytes=0-4"})
    assert partial.status_code == 206
    assert partial.content == b"%PDF-"


def test_workspace_cannot_list_read_or_delete_another_workspaces_pdf(service):
    client, storage, _ = service
    document = upload(client).json()
    url = "/documents/" + document["id"]
    assert client.get("/documents", headers=headers(OTHER)).json() == []
    assert client.get(url, headers=headers(OTHER)).status_code == 404
    assert client.delete(url, headers=headers(OTHER)).status_code == 404
    assert storage.path_for(OWNER, document["id"]).exists()
    assert client.get(url, headers=headers()).status_code == 200


def test_authorized_delete_removes_catalog_and_original_only(service):
    client, storage, _ = service
    first = upload(client).json()
    second = upload(client, filename="second.pdf").json()
    path = storage.path_for(OWNER, first["id"])
    url = "/documents/" + first["id"]
    response = client.delete(url, headers=headers())
    assert response.status_code == 200
    assert response.json() == {"deleted": True}
    assert not path.exists()
    assert client.get("/documents", headers=headers()).json() == [second]
    assert client.get(url, headers=headers()).status_code == 404
    assert client.delete(url, headers=headers()).status_code == 404


@pytest.mark.parametrize("content", [b"not a PDF", b"%PDF-this is not a real PDF", b"", pdf_bytes(0), pdf_bytes(31), pdf_bytes(encrypted=True)])
def test_invalid_pdf_uploads_are_rejected_without_persistence(service, content):
    client, storage, _ = service
    assert upload(client, content=content, filename="renamed.pdf").status_code == 400
    assert client.get("/documents", headers=headers()).json() == []
    assert list(storage.UPLOADS.rglob("*.pdf")) == []


def test_exact_file_size_boundary_is_enforced(service):
    client, storage, documents = service
    content = pdf_bytes(1)
    at_limit = content + b" " * (documents.MAX_PDF_BYTES - len(content))
    assert upload(client, content=at_limit).status_code == 201
    before = list(storage.UPLOADS.rglob("*.pdf"))
    response = upload(client, content=at_limit + b" ")
    assert response.status_code == 413
    assert list(storage.UPLOADS.rglob("*.pdf")) == before
    assert len(client.get("/documents", headers=headers()).json()) == 1


def test_unknown_ids_and_unimplemented_lesson_routes_are_not_exposed(service):
    client, _, _ = service
    assert client.get("/documents/" + str(uuid.uuid4()), headers=headers()).status_code == 404
    assert client.get("/documents/not-an-id", headers=headers()).status_code == 404
    assert client.post("/documents/" + str(uuid.uuid4()) + "/index", headers=headers()).status_code == 404
    assert client.post("/search", headers=headers(), json={"query": "cancel"}).status_code == 404


def test_catalog_write_failure_removes_new_original(service):
    client, storage, _ = service

    @contextmanager
    def unavailable_db():
        raise sqlite3.OperationalError("test-only catalog failure")
        yield

    with patch.object(storage, "db", unavailable_db), pytest.raises(sqlite3.OperationalError):
        upload(client)
    assert list(storage.UPLOADS.rglob("*.pdf")) == []
    assert client.get("/documents", headers=headers()).json() == []


def test_symlink_cannot_expose_an_unrelated_file(service, tmp_path):
    client, storage, _ = service
    document = upload(client).json()
    path = storage.path_for(OWNER, document["id"])
    outside = tmp_path / "unrelated-private.txt"
    outside.write_text("test-only private sentinel")
    path.unlink()
    path.symlink_to(outside)
    url = "/documents/" + document["id"]
    assert client.get(url, headers=headers()).status_code == 404
    assert client.delete(url, headers=headers()).status_code == 200
    assert outside.read_text() == "test-only private sentinel"
    assert not path.is_symlink()


def test_failed_original_delete_keeps_catalog_record_for_retry(service):
    client, storage, _ = service
    document = upload(client).json()
    path = storage.path_for(OWNER, document["id"])
    with patch.object(Path, "unlink", side_effect=PermissionError("test-only")), pytest.raises(PermissionError):
        client.delete("/documents/" + document["id"], headers=headers())
    assert path.exists()
    assert client.get("/documents", headers=headers()).json() == [document]
