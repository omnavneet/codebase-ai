# Python direct caller evaluation

The hand-labeled [PostgreSQL test](../../ai-service/test_generation_postgres.py) scores the resolver for `src/pkg/core.py::run`. A site is a repository-relative path and one-based line. The fixture covers a file-local production caller, same-named functions in separate modules, aliased relative imports, qualified module calls, function-local imports, and a test that calls the target. Strings, declaration headers, and calls bound to the other module are negative examples.

| True positives | False positives | False negatives | Precision | Recall |
| ---: | ---: | ---: | ---: | ---: |
| 6 | 0 | 2 | 100% | 75% |

The expected direct sites are `src/pkg/core.py:5`, `src/pkg/usage.py:5,7,8,14`, and `tests/test_core.py:4`. Both false negatives are labeled target calls and appear under dynamic sites. They use `getattr` at `src/pkg/usage.py:15` and an assignment alias at line 17. A parameter call at line 11 is dynamic, and the conditional import at line 23 is ambiguous. Neither has a definite target for every execution, so neither enters the precision or recall denominator. The fixture returned zero skipped files and no truncation. A one-site limit in the same test exercised truncation reporting.

The resolver starts from a published indexed declaration ID and reads Python files in the same generation. It analyzes undecorated module-level functions, lexical calls, and explicit imports from the repository root, `src/`, or the importer's relative package. Unsupported cases include invocation order across scopes, arbitrary import roots, re-exports, runtime module mutations, wildcard bindings, indirect dispatch, decorators, Python methods as targets, and non-Python declarations. Unknown bindings, unreadable or unparseable Python files, and scan limits can make a result incomplete.

Each analysis scans up to 300 Python files, 256 KiB per file, and 4 MiB total. The scan stops taking new files after an eight-second budget. The API returns up to 50 resolved and 50 unresolved sites and reports when a scan or result limit is reached.

The test ran against host PostgreSQL 16.2 with pgvector on 2026-12-02. The historical declaration returned only historical file IDs after replacement, and the equivalent replacement declaration returned complete with zero callers. The test also rejected a staged declaration and a mismatched file/declaration pair. Run `python -m pytest test_generation_postgres.py -k follow_scope -q -s` from `ai-service` with `AI_TEST_POSTGRES_DSN` set to a disposable test database.

## Workspace verification

On 2026-12-02, Chromium, Spring, FastAPI, PostgreSQL 16.2 with pgvector, and local MiniLM embeddings ran directly on the host. The application was based on `b133e96` with the Phase 5 resolver, endpoint, and workspace changes. The original ZIP used the hand-labeled fixture plus a Java class. It was 913 bytes with SHA-256 `65a1648937359f7d102c8e1c87e6f8a9ee4f27c6670704e6becb507b6ac9de46`. The replacement changed the function body, replaced its test, and retained the Java class. It was 435 bytes with SHA-256 `c4c0bab6d63c3d198509f3cc50e0656e50d1a229ecfa67662655e25926267b9d`.

`GET /api/projects/{projectId}/files/{fileId}/symbols` returned declarations for the original file ID. After the replacement published, `GET /api/projects/{projectId}/files/{fileId}/symbols/{declarationId}/callers` returned the original generation, six resolved calls and four unresolved sites. The replacement returned complete with zero callers. The Java class returned unsupported. A second user received HTTP 403, a mismatched file and declaration returned HTTP 404, and the internal endpoint returned HTTP 403 without its service token.

At 1365 pixels, keyboard navigation opened the original production call at `src/pkg/core.py:5` and the original test call at `tests/test_core.py:4`, with their lines highlighted. Chromium also verified the grouped previews and the zero, incomplete, and unsupported states. At 390 pixels, the test call opened in the source dialog, and closing it restored focus to the original citation. The live run used local file storage.
