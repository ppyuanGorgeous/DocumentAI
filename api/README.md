# Private document-library API

This service implements the uploaded-PDF library from Lessons 45–46. It does not index documents, call an AI provider, search passages, or answer questions.

Run it from the project root:

```sh
.venv/bin/python -m uvicorn api.main:app --host 127.0.0.1 --port 8000
```

The browser uses the Next.js `/api/service/*` proxy. Except for health, the Python endpoints require both `Authorization: Bearer <AGENT_SERVICE_TOKEN>` and `x-documentai-owner: session:<UUID>`. The token is a server secret with at least 32 characters. Next.js derives the workspace identity from its signed cookie; a workspace is not a personal account.

| Method | Path | Result |
| --- | --- | --- |
| GET | `/health` | `200`, `{"status":"ok"}` |
| GET | `/documents` | `200`, the current workspace's catalog |
| POST | `/documents` | Multipart field `file`; `201`, the saved document |
| GET | `/documents/{id}` | `200`, the original PDF; supports byte ranges |
| DELETE | `/documents/{id}` | `200`, `{"deleted":true}` |

A document record has `id`, `name`, `status`, and `pages`. The initial status is `uploaded`, and `pages` is the actual validated page count. Uploads must be readable, unencrypted PDFs of 1–30 pages and at most 5 MiB. Rejected uploads do not create catalog records. A missing document or one owned by another workspace returns `404`. A missing or invalid internal credential or workspace identity returns `401`.

`DOCUMENTAI_DATA_DIR` defaults to `.data`, resolved against the project root. SQLite stores the catalog in `documents.sqlite3`. Original PDFs are stored in owner-hashed directories under `uploads/`, using generated UUID filenames. The uploaded filename is display text rather than a storage path.

Install development dependencies and run the regression checks from the root:

```sh
uv pip install --python .venv/bin/python -r api/requirements-dev.txt
.venv/bin/python -m pytest -q api/tests
```

The tests use temporary data directories and synthetic PDFs, covering persistence, actual page counts, ownership, malformed/encrypted/oversized uploads, deletion cleanup, safe filenames, byte ranges, and catalog failures.
