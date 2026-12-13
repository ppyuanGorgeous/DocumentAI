# Publication verification

Verified on 2026-12-13 with Node.js 24.22.1 and Python 3.12.16, using the pinned dependencies from this project's lockfile and requirements files.

| Check | Result |
| --- | --- |
| `npm test` | 4 test files, 21 tests passed |
| `npm run lint` | Passed |
| `npm run typecheck` | Passed |
| `npm run build` | Production build passed |
| `python -m pytest -q api/tests` | 20 tests passed |
| `python3 scripts/smoke-test.py --url <isolated-local-origin>` | 26 live API checks passed |

The live checks used an isolated production Next.js server and FastAPI server on temporary loopback ports, test-only configuration, synthetic sample PDFs, and a temporary data directory. Both servers and temporary data were removed after verification. No paid provider calls were made.

Backend tests currently emit one dependency deprecation warning: Starlette's TestClient reports that its `httpx` integration is deprecated. This does not fail the current test suite.

These results cover the implemented upload/catalog/original-file/deletion workflow, workspace isolation, request validation, and error handling. They do not establish RAG, embeddings, MCP, ADK, CopilotKit, or document question answering; those capabilities are outside this version.
