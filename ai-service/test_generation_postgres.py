"""Opt-in PostgreSQL test for published-generation query isolation.

Set AI_TEST_POSTGRES_DSN to a disposable pgvector-enabled database.
"""

import os
import uuid

import psycopg2
import pytest

from agent_tools import AgentTools


DSN = os.getenv("AI_TEST_POSTGRES_DSN")
pytestmark = pytest.mark.skipif(not DSN, reason="AI_TEST_POSTGRES_DSN is not configured")


@pytest.fixture
def database():
    from psycopg2 import sql
    schema = "generation_test_" + uuid.uuid4().hex
    connection = psycopg2.connect(DSN)
    connection.autocommit = True
    with connection.cursor() as cursor:
        cursor.execute("CREATE EXTENSION IF NOT EXISTS vector")
        cursor.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
        cursor.execute(sql.SQL("SET search_path TO {}, public").format(sql.Identifier(schema)))
        cursor.execute("""
            CREATE TABLE projects (id uuid PRIMARY KEY, active_generation_id uuid);
            CREATE TABLE published_generations (
                project_id uuid NOT NULL, generation_id uuid NOT NULL,
                PRIMARY KEY (project_id, generation_id)
            );
            CREATE TABLE files (
                id uuid PRIMARY KEY, project_id uuid NOT NULL, generation_id uuid,
                path text NOT NULL, language text, size_bytes bigint NOT NULL DEFAULT 0
            );
            CREATE TABLE chunks (
                id uuid PRIMARY KEY, project_id uuid NOT NULL, file_id uuid NOT NULL,
                content text, start_line int, end_line int, embedding vector(3)
            );
            CREATE TABLE code_symbols (
                project_id uuid NOT NULL, file_id uuid NOT NULL, name text, kind text,
                parent_symbol text, start_line int, end_line int, signature text,
                id uuid PRIMARY KEY DEFAULT gen_random_uuid()
            );
            CREATE TABLE code_references (
                project_id uuid NOT NULL, file_id uuid NOT NULL, kind text,
                from_symbol text, to_name text, line int, is_dynamic boolean
            )
        """)
    yield connection, schema
    with connection.cursor() as cursor:
        cursor.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))
    connection.close()


def test_published_snapshots_isolate_search_symbols_and_dependencies(database, tmp_path):
    connection, schema = database
    project, old, new, staged = (str(uuid.uuid4()) for _ in range(4))
    file_ids = [str(uuid.uuid4()) for _ in range(3)]
    with connection.cursor() as cursor:
        cursor.execute("INSERT INTO projects VALUES (%s, %s)", (project, old))
        for generation in (old, new):
            cursor.execute("INSERT INTO published_generations VALUES (%s, %s)", (project, generation))
        for generation, file_id, name in zip((old, new, staged), file_ids, ("old", "new", "staged")):
            cursor.execute("INSERT INTO files (id, project_id, generation_id, path, language) VALUES (%s, %s, %s, %s, %s)",
                           (file_id, project, generation, "app.py", "python"))
            cursor.execute("INSERT INTO chunks VALUES (%s, %s, %s, %s, 1, 1, '[1,0,0]')",
                           (str(uuid.uuid4()), project, file_id, name))
            cursor.execute("INSERT INTO code_symbols VALUES (%s, %s, %s, 'function', null, 1, 1, null)",
                           (project, file_id, name))
            cursor.execute("INSERT INTO code_references VALUES (%s, %s, 'call', null, %s, 1, false)",
                           (project, file_id, name))
            directory = tmp_path / ".generations" / project / generation
            directory.mkdir(parents=True)
            (directory / "app.py").write_text(f"def {name}():\n    return {name}()\n", encoding="utf-8")

    embedding = type("Embeddings", (), {"generate_embeddings": lambda self, _: [[1, 0, 0]]})()
    tools = AgentTools({}, embedding, str(tmp_path))
    tools._get_db_connection = lambda **kwargs: psycopg2.connect(
        DSN, options=f"-csearch_path={schema},public", **kwargs)

    with tools.generation_scope(project):
        with connection.cursor() as cursor:
            cursor.execute("UPDATE projects SET active_generation_id = %s WHERE id = %s", (new, project))
        assert tools.list_files(project) == ["app.py"]
        assert tools.read_file("app.py", project)["content"] == "def old():\n    return old()\n"
        assert tools.source_file_ids(project, ["app.py"]) == {"app.py": file_ids[0]}
        assert [row["content"] for row in tools.semantic_search("query", project)] == ["old"]
        assert [row["name"] for row in tools.project_symbols(project)] == ["old"]
        assert tools.analyze_symbol("old", project)["callers"][0]["call"] == "old"
        assert tools.analyze_symbol("new", project)["found"] is False
    with tools.generation_scope(project, old):
        assert tools.read_file("app.py", project)["content"].startswith("def old():")
    with pytest.raises(ValueError, match="not published"):
        with tools.generation_scope(project, staged):
            pass
    with tools.generation_scope(project):
        assert tools.read_file("app.py", project)["content"].startswith("def new():")
        assert tools.source_file_ids(project, ["app.py"]) == {"app.py": file_ids[1]}
    assert tools.source_file_ids(project, ["app.py"], old) == {"app.py": file_ids[0]}
    assert tools.active_generation(project, timeout=5) == new

    with connection.cursor() as cursor:
        cursor.execute("BEGIN")
        try:
            cursor.execute("LOCK TABLE projects IN ACCESS EXCLUSIVE MODE")
            with pytest.raises(TimeoutError, match="generation lookup timed out"):
                tools.active_generation(project, timeout=0.25)
            cursor.execute("LOCK TABLE files IN ACCESS EXCLUSIVE MODE")
            with pytest.raises(TimeoutError, match="generation lookup timed out"):
                tools.source_file_ids(project, ["app.py"], old, timeout=0.25)
        finally:
            cursor.execute("ROLLBACK")


CALLER_FIXTURE = {
    "src/pkg/core.py": "def run():\n    return 1\n\ndef production():\n    return run()\n",
    "src/pkg/other.py": "def run():\n    return 2\n\ndef unrelated():\n    return run()\n",
    "src/pkg/usage.py": (
        "from .core import run as start\n"
        "from .other import run\n"
        "import pkg.core as core\n"
        "import pkg.core\n"
        "start()\n"
        "run()\n"
        "core.run()\n"
        "pkg.core.run()\n"
        "message = 'start()'\n"
        "def rebound(start):\n"
        "    start()\n"
        "def inner():\n"
        "    from .core import run as invoke\n"
        "    invoke()\n"
        "getattr(core, 'run')()\n"
        "copy = start\n"
        "copy()\n"
        "def maybe(flag):\n"
        "    if flag:\n"
        "        from .core import run as action\n"
        "    else:\n"
        "        from .other import run as action\n"
        "    action()\n"
    ),
    "tests/test_core.py": "from pkg.core import run\n\ndef test_run():\n    assert run() == 1\n",
}

KNOWN_CALLERS = {
    ("src/pkg/core.py", 5), ("src/pkg/usage.py", 5), ("src/pkg/usage.py", 7),
    ("src/pkg/usage.py", 8), ("src/pkg/usage.py", 14), ("tests/test_core.py", 4),
}


def test_python_callers_follow_scope_and_imports(database, tmp_path):
    connection, schema = database
    project, old, new, staged = (str(uuid.uuid4()) for _ in range(4))
    file_ids = {}
    declaration_ids = {}
    with connection.cursor() as cursor:
        cursor.execute("INSERT INTO projects VALUES (%s, %s)", (project, old))
        for generation in (old, new):
            cursor.execute("INSERT INTO published_generations VALUES (%s, %s)", (project, generation))
        replacement = {"src/pkg/core.py": "def run():\n    return 3\n",
                       "Unsupported.java": "class Unsupported {}\n"}
        for generation, files in ((old, CALLER_FIXTURE), (new, replacement), (staged, CALLER_FIXTURE)):
            for path, content in files.items():
                file_id = file_ids[generation, path] = str(uuid.uuid4())
                language = "python" if path.endswith(".py") else "java"
                cursor.execute("INSERT INTO files VALUES (%s, %s, %s, %s, %s, %s)",
                               (file_id, project, generation, path, language, len(content)))
                source = tmp_path / ".generations" / project / generation / path
                source.parent.mkdir(parents=True, exist_ok=True)
                source.write_text(content, encoding="utf-8")
                if path in ("src/pkg/core.py", "src/pkg/other.py"):
                    cursor.execute("""INSERT INTO code_symbols
                        VALUES (%s, %s, 'run', 'function', null, 1, 2, null) RETURNING id""",
                                   (project, file_id))
                    declaration_ids[generation, path] = cursor.fetchone()[0]
                elif language == "java":
                    cursor.execute("""INSERT INTO code_symbols
                        VALUES (%s, %s, 'Unsupported', 'class', null, 1, 1, null) RETURNING id""",
                                   (project, file_id))
                    declaration_ids[generation, path] = cursor.fetchone()[0]
                for line, code in enumerate(content.splitlines(), start=1):
                    if "run()" in code:
                        cursor.execute("INSERT INTO code_references VALUES (%s, %s, 'call', null, 'run', %s, false)",
                                       (project, file_id, line))
    tools = AgentTools({}, None, str(tmp_path))
    tools._get_db_connection = lambda **kwargs: psycopg2.connect(DSN, options=f"-csearch_path={schema},public", **kwargs)
    path = "src/pkg/core.py"
    analyzed = tools.analyze_symbol("run", project, path)
    assert {(site["file_path"], site["line"]) for site in analyzed["callers"]} == KNOWN_CALLERS
    assert tools.analyze_symbol("run", project)["callers"] == []

    with connection.cursor() as cursor:
        cursor.execute("UPDATE projects SET active_generation_id = %s WHERE id = %s", (new, project))

    def callers(generation, path):
        return tools.direct_callers(project, file_ids[generation, path], declaration_ids[generation, path])

    historical = callers(old, path)
    assert historical["generationId"] == old
    assert historical["status"] == "incomplete"
    assert historical["skippedFiles"] == 0
    assert not historical["truncated"]
    assert len(historical["unresolved"]) == 4
    assert {(site["path"], site["line"], site["reason"]) for site in historical["unresolved"]} == {
        ("src/pkg/usage.py", 11, "dynamic"), ("src/pkg/usage.py", 15, "dynamic"),
        ("src/pkg/usage.py", 17, "dynamic"), ("src/pkg/usage.py", 23, "ambiguous"),
    }
    for site in historical["callers"]:
        assert site["fileId"] == file_ids[old, site["path"]]
        assert site["preview"] == CALLER_FIXTURE[site["path"]].splitlines()[site["line"] - 1].strip()

    predicted = {(site["path"], site["line"]) for site in historical["callers"]}
    expected = KNOWN_CALLERS | {("src/pkg/usage.py", 15), ("src/pkg/usage.py", 17)}
    tp, fp, fn = len(predicted & expected), len(predicted - expected), len(expected - predicted)
    print(f"TP={tp} FP={fp} FN={fn} precision={tp / (tp + fp):.2%} recall={tp / (tp + fn):.2%}")
    assert (tp, fp, fn) == (6, 0, 2)
    assert callers(new, path)["status"] == "complete"
    assert callers(new, path)["callers"] == []
    assert callers(new, "Unsupported.java")["status"] == "unsupported"
    assert callers(staged, path) is None
    assert tools.direct_callers(project, file_ids[old, path], declaration_ids[old, "src/pkg/other.py"]) is None
    tools.MAX_CALLER_SITES = 1
    assert callers(old, path)["truncated"] is True
    (tmp_path / ".generations" / project / new / path).unlink()
    unavailable = callers(new, path)
    assert unavailable["status"] == "incomplete"
    assert unavailable["skippedFiles"] == 1
