from __future__ import annotations

import re
import sqlite3
from pathlib import Path

from app import db

MIGRATIONS = Path(__file__).resolve().parent.parent / "app" / "migrations"
TASK_ID_RE = re.compile(r"^T-\d{8}-[A-Z][A-Z2-7]{7}$")


def test_migration_003_recode_existing_tasks(tmp_path):
    path = tmp_path / "legacy.db"
    conn = sqlite3.connect(path)
    conn.executescript((MIGRATIONS / "001_init.sql").read_text(encoding="utf-8"))
    conn.executescript((MIGRATIONS / "002_task_types.sql").read_text(encoding="utf-8"))
    conn.execute("PRAGMA user_version = 2")
    now = "2026-12-23T00:00:00Z"
    rows = [
        (1, "1", None, "KR", "根一", None),
        (2, "1.1", 1, "KR", "子一", None),
        (3, "1.1.1", 2, "KR", "孙一", None),
        (4, "2", None, "数据安全(DS)", "根二", None),
        (5, "2.1", 4, "DS", "子二", now),
        (6, "3", None, None, "无类型根", None),
    ]
    for task_id, code, parent_id, task_type, name, deleted_at in rows:
        conn.execute(
            """
            INSERT INTO tasks (
                id, code, parent_id, name, task_type, status, rev,
                created_by, created_at, updated_by, updated_at, deleted_at
            ) VALUES (?, ?, ?, ?, ?, '待启动', 1, 1, ?, 1, ?, ?)
            """,
            (task_id, code, parent_id, name, task_type, now, now, deleted_at),
        )
    conn.execute("UPDATE meta SET value = 1 WHERE key = 'rev'")
    conn.commit()
    conn.close()

    db.init_db(str(path))

    conn = db.connect(str(path))
    rows = conn.execute("SELECT id, code, parent_id, name, rev FROM tasks").fetchall()
    meta_rev = conn.execute("SELECT value FROM meta WHERE key = 'rev'").fetchone()["value"]
    user_version = conn.execute("PRAGMA user_version").fetchone()[0]
    conn.close()

    by_name = {row["name"]: row for row in rows}
    assert {name: row["code"] for name, row in by_name.items()} == {
        "根一": "KR-01",
        "子一": "KR-01-01",
        "孙一": "KR-01-01-01",
        "根二": "DS-01",
        "子二": "DS-01-01",
        "无类型根": "X-01",
    }
    assert all(TASK_ID_RE.match(row["id"]) for row in rows)
    assert by_name["子一"]["parent_id"] == by_name["根一"]["id"]
    assert by_name["孙一"]["parent_id"] == by_name["子一"]["id"]
    assert by_name["子二"]["parent_id"] == by_name["根二"]["id"]
    assert by_name["根一"]["parent_id"] is None
    assert meta_rev == 3
    assert all(row["rev"] == 3 for row in rows)
    assert user_version == 5


def test_migration_004_unifies_ids_and_audit(tmp_path):
    path = tmp_path / "v3.db"
    conn = sqlite3.connect(path)
    for name in ("001_init.sql", "002_task_types.sql", "003_recode_tasks.sql"):
        conn.executescript((MIGRATIONS / name).read_text(encoding="utf-8"))
    conn.execute("PRAGMA user_version = 3")
    now = "2026-12-23T08:00:00Z"
    conn.execute(
        "INSERT INTO users (id, name, role, status, created_at, updated_at)"
        " VALUES (1, 'admin', 'system_admin', 'active', ?, ?)",
        (now, now),
    )
    conn.execute(
        "INSERT INTO tasks (id, code, parent_id, name, status, owner_id, rev, created_by, created_at,"
        " updated_by, updated_at, deleted_at)"
        " VALUES (1, 'SP-01', NULL, 'root', '待启动', 1, 2, 1, ?, 1, ?, NULL)",
        (now, now),
    )
    conn.execute(
        "INSERT INTO tasks (id, code, parent_id, name, status, owner_id, rev, created_by, created_at,"
        " updated_by, updated_at, deleted_at)"
        " VALUES (2, 'SP-01-01', 1, 'child', '待启动', 1, 2, 1, ?, 1, ?, ?)",
        ("2026-12-24T08:00:00Z", "2026-12-24T08:00:00Z", now),
    )
    conn.execute(
        "INSERT INTO audit_log (at, actor_id, actor_name, action, entity_type, entity_id, entity_label)"
        " VALUES (?, 1, 'admin', 'create', 'task', 1, 'SP-01')",
        (now,),
    )
    conn.execute(
        "INSERT INTO audit_log (at, actor_id, actor_name, action, entity_type, entity_id, entity_label)"
        " VALUES (?, 1, 'admin', 'user.create', 'user', 1, 'admin')",
        (now,),
    )
    conn.execute(
        "INSERT INTO audit_log (at, actor_id, actor_name, action, entity_type, entity_id, entity_label)"
        " VALUES (?, 1, 'admin', 'create', 'task_type', 7, 'SP')",
        (now,),
    )
    conn.execute("UPDATE meta SET value = 5 WHERE key = 'rev'")
    conn.commit()
    conn.close()

    db.init_db(str(path))

    conn = db.connect(str(path))
    rows = conn.execute("SELECT * FROM tasks ORDER BY name").fetchall()
    by_name = {row["name"]: row for row in rows}
    root, child = by_name["root"], by_name["child"]
    assert TASK_ID_RE.match(root["id"]) and root["id"].startswith("T-20261223-")
    assert TASK_ID_RE.match(child["id"]) and child["id"].startswith("T-20261224-")
    assert root["parent_id"] is None
    assert child["parent_id"] == root["id"]
    assert child["deleted_at"] == now
    assert conn.execute("SELECT value FROM meta WHERE key = 'rev'").fetchone()["value"] == 6
    assert {row["rev"] for row in rows} == {6}

    audits = {
        (row["entity_type"], row["entity_label"]): row["entity_id"]
        for row in conn.execute("SELECT * FROM audit_log").fetchall()
    }
    assert audits[("task", "SP-01")] == root["id"]
    assert audits[("user", "admin")] == "1"
    assert audits[("task_type", "SP")] == "7"
    assert all(isinstance(value, str) for value in audits.values())
    assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
    assert int(conn.execute("PRAGMA user_version").fetchone()[0]) == 5
    conn.close()

    before = {"root": root["id"], "child": child["id"]}
    db.init_db(str(path))
    conn = db.connect(str(path))
    after_rows = conn.execute("SELECT name, id FROM tasks").fetchall()
    assert {row["name"]: row["id"] for row in after_rows} == before
    assert conn.execute("SELECT value FROM meta WHERE key = 'rev'").fetchone()["value"] == 6
    conn.close()


def test_migration_005_help_feedback_preserves_audit(tmp_path):
    path = tmp_path / "v4.db"
    conn = sqlite3.connect(path)
    for name in ("001_init.sql", "002_task_types.sql", "003_recode_tasks.sql", "004_unify_task_ids.sql"):
        conn.executescript((MIGRATIONS / name).read_text(encoding="utf-8"))
    conn.execute("PRAGMA user_version = 4")
    now = "2026-12-29T08:00:00Z"
    conn.execute(
        "INSERT INTO users (id, name, role, status, created_at, updated_at)"
        " VALUES (1, 'admin', 'system_admin', 'active', ?, ?)",
        (now, now),
    )
    conn.execute(
        "INSERT INTO audit_log (at, actor_id, actor_name, action, entity_type, entity_id, entity_label)"
        " VALUES (?, 1, 'admin', 'create', 'task', 'T-20261223-AAAAAAA2', 'SP-01')",
        (now,),
    )
    conn.execute(
        "INSERT INTO audit_log (at, actor_id, actor_name, action, entity_type, entity_id, entity_label)"
        " VALUES (?, 1, 'admin', 'task_type.create', 'task_type', '7', 'SP')",
        (now,),
    )
    conn.commit()
    conn.close()

    db.init_db(str(path))

    conn = db.connect(str(path))
    assert int(conn.execute("PRAGMA user_version").fetchone()[0]) == 5
    rows = conn.execute("SELECT entity_type, entity_id FROM audit_log ORDER BY id").fetchall()
    assert [(row["entity_type"], row["entity_id"]) for row in rows] == [
        ("task", "T-20261223-AAAAAAA2"),
        ("task_type", "7"),
    ]
    conn.execute(
        "INSERT INTO audit_log (at, actor_id, actor_name, action, entity_type, entity_id, entity_label)"
        " VALUES (?, 1, 'admin', 'feedback.create', 'feedback', '1', '测试')",
        (now,),
    )
    conn.execute(
        "INSERT INTO help_document (id, title, content, updated_by, updated_at) VALUES (1, '帮助', '# 内容', 1, ?)",
        (now,),
    )
    conn.execute(
        "INSERT INTO feedback (title, content, author_id, author_name, created_at, updated_at, updated_by)"
        " VALUES ('标题', '内容', 1, 'admin', ?, ?, 1)",
        (now, now),
    )
    conn.commit()
    assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
    conn.close()

    # 再次启动不重复执行、不破坏新数据
    db.init_db(str(path))
    conn = db.connect(str(path))
    assert conn.execute("SELECT COUNT(*) AS c FROM help_document").fetchone()["c"] == 1
    assert conn.execute("SELECT COUNT(*) AS c FROM feedback").fetchone()["c"] == 1
    assert int(conn.execute("PRAGMA user_version").fetchone()[0]) == 5
    conn.close()
