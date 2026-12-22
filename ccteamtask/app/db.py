"""SQLite 连接、PRAGMA 与基于 user_version 的只追加迁移。"""
from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

from . import config

MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"


def connect(path: str | None = None) -> sqlite3.Connection:
    target = path or config.db_path()
    if target != ":memory:" and not target.startswith("file:"):
        db_file = Path(target).expanduser()
        db_file.parent.mkdir(parents=True, exist_ok=True)
        target = str(db_file)
    conn = sqlite3.connect(target, isolation_level=None, timeout=5.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    conn.execute("PRAGMA busy_timeout=5000")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def _migrations() -> list[tuple[int, Path]]:
    items: list[tuple[int, Path]] = []
    for file in sorted(MIGRATIONS_DIR.glob("*.sql")):
        prefix = file.name.split("_", 1)[0]
        if prefix.isdigit():
            items.append((int(prefix), file))
    return sorted(items)


def init_db(path: str | None = None) -> None:
    conn = connect(path)
    try:
        current = int(conn.execute("PRAGMA user_version").fetchone()[0])
        for version, file in _migrations():
            if version <= current:
                continue
            sql = file.read_text(encoding="utf-8")
            conn.executescript(
                "BEGIN;\n" + sql + f"\nPRAGMA user_version = {version};\nCOMMIT;"
            )
            current = version
    finally:
        conn.close()


@contextmanager
def write_tx(conn: sqlite3.Connection):
    """写事务：BEGIN IMMEDIATE，异常整体回滚。"""
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    else:
        conn.execute("COMMIT")


def bump_rev(conn: sqlite3.Connection) -> int:
    """写操作内自增全局 rev，返回新值。"""
    conn.execute("UPDATE meta SET value = value + 1 WHERE key = 'rev'")
    row = conn.execute("SELECT value FROM meta WHERE key = 'rev'").fetchone()
    return int(row["value"])


def next_root_seq(conn: sqlite3.Connection) -> int:
    """自增根任务序号，删除后不复用。"""
    conn.execute("UPDATE meta SET value = value + 1 WHERE key = 'root_seq'")
    row = conn.execute("SELECT value FROM meta WHERE key = 'root_seq'").fetchone()
    return int(row["value"])


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
