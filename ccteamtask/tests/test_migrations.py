from __future__ import annotations

import sqlite3
from pathlib import Path

from app import db

MIGRATIONS = Path(__file__).resolve().parent.parent / "app" / "migrations"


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
    codes = {row["id"]: row["code"] for row in conn.execute("SELECT id, code FROM tasks ORDER BY id")}
    revs = {row["id"]: row["rev"] for row in conn.execute("SELECT id, rev FROM tasks")}
    meta_rev = conn.execute("SELECT value FROM meta WHERE key = 'rev'").fetchone()["value"]
    user_version = conn.execute("PRAGMA user_version").fetchone()[0]
    conn.close()

    assert codes == {
        1: "KR-01",
        2: "KR-01-01",
        3: "KR-01-01-01",
        4: "DS-01",
        5: "DS-01-01",
        6: "X-01",
    }
    assert meta_rev == 2
    assert all(rev == 2 for rev in revs.values())
    assert user_version == 3
