"""统一任务内部标识：T-YYYYMMDD-XXXXXXXX。"""
from __future__ import annotations

import re
import secrets
import sqlite3
import string
from datetime import datetime, timezone

TASK_ID_PATTERN = re.compile(r"^T-\d{8}-[A-Z][A-Z2-7]{7}$")
_FIRST = string.ascii_uppercase
_REST = string.ascii_uppercase + "234567"


def _new_id() -> str:
    date = datetime.now(timezone.utc).strftime("%Y%m%d")
    suffix = secrets.choice(_FIRST) + "".join(secrets.choice(_REST) for _ in range(7))
    return f"T-{date}-{suffix}"


def generate_task_id(conn: sqlite3.Connection | None = None) -> str:
    """生成新格式任务 ID；传入连接时确保在现有任务中不重复。"""
    while True:
        value = _new_id()
        if conn is None or conn.execute("SELECT 1 FROM tasks WHERE id = ?", (value,)).fetchone() is None:
            return value
