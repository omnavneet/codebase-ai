# Python direct caller evaluation

The hand-labeled [PostgreSQL test](../../ai-service/test_generation_postgres.py) scores the resolver for `src/pkg/core.py::run`. A site is a repository-relative path and one-based line. The fixture covers a file-local production caller, same-named functions in separate modules, aliased relative imports, qualified module calls, function-local imports, and a test that calls the target. Strings, declaration headers, and calls bound to the other module are negative examples.

| True positives | False positives | False negatives | Precision | Recall |
| ---: | ---: | ---: | ---: | ---: |
| 6 | 0 | 2 | 100% | 75% |

The expected direct sites are `src/pkg/core.py:5`, `src/pkg/usage.py:5,7,8,14`, and `tests/test_core.py:4`. Both false negatives are labeled target calls and appear under dynamic sites. They use `getattr` at `src/pkg/usage.py:15` and an assignment alias at line 17. A parameter call at line 11 is dynamic, and the conditional import at line 23 is ambiguous. Neither has a definite target for every execution, so neither enters the precision or recall denominator. The fixture returned zero skipped files and no truncation. A one-site limit in the same test exercised truncation reporting.

The resolver starts from a published indexed declaration ID and reads Python files in the same generation. It analyzes undecorated module-level functions, lexical calls, and explicit imports from the repository root, `src/`, or the importer's relative package. It does not model invocation order across scopes, arbitrary import roots, re-exports, runtime module mutations, wildcard bindings, indirect dispatch, decorators, or Python methods as targets. Non-Python declarations are unsupported. Unknown bindings, unreadable or unparseable Python files, and scan limits can make a result incomplete.

Each analysis scans up to 300 Python files, 256 KiB per file, and 4 MiB total. The scan stops taking new files after an eight-second budget. The API returns up to 50 resolved and 50 unresolved sites and reports when a scan or result limit is reached.

The test ran against host PostgreSQL 16.2 with pgvector on 2026-12-02. The historical declaration returned only historical file IDs after replacement, and the equivalent replacement declaration returned complete with zero callers. The test also rejected a staged declaration and a mismatched file/declaration pair. Run `python -m pytest test_generation_postgres.py -k follow_scope -q -s` from `ai-service` with `AI_TEST_POSTGRES_DSN` set to a disposable test database.
