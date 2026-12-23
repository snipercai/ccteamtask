"""全局任务类型元数据服务：查询、增删、引用保护、rev 与审计。"""
from __future__ import annotations

import re
import sqlite3

from .. import db, permissions
from ..errors import ApiError
from ..models import TaskTypeCreate, TaskTypeUpdate
from . import audit_service


def task_type_to_dto(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "code": row["code"],
        "name": row["name"],
        "createdBy": row["created_by"],
        "createdAt": row["created_at"],
    }


def list_task_types(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute("SELECT * FROM task_types ORDER BY id").fetchall()
    return [task_type_to_dto(row) for row in rows]


def _task_type_code_of(value: str | None) -> str:
    v = (value or "").strip()
    if re.fullmatch(r"[A-Z]{1,4}", v):
        return v
    m = re.match(r"^\s*(.+?)\s*[（(]([A-Z]{1,4})[)）]\s*$", v)
    return m.group(2) if m else ""


def _active_usage_count(conn: sqlite3.Connection, code: str, name: str) -> int:
    rows = conn.execute(
        "SELECT task_type FROM tasks WHERE deleted_at IS NULL AND task_type IS NOT NULL AND task_type <> ''"
    ).fetchall()
    count = 0
    for row in rows:
        raw = str(row["task_type"]).strip()
        if _task_type_code_of(raw) == code or raw == name:
            count += 1
    return count


def create_task_type(conn: sqlite3.Connection, actor: sqlite3.Row, body: TaskTypeCreate) -> dict:
    now = db.utc_now()
    code = body.code.strip().upper()
    name = body.name.strip()
    with db.write_tx(conn):
        if not permissions.can_manage_task_types(actor):
            raise ApiError(403, "forbidden", "无权限管理任务类型")
        if conn.execute("SELECT 1 FROM task_types WHERE code = ?", (code,)).fetchone() is not None:
            raise ApiError(409, "task_type_exists", "任务类型编码已存在")
        cur = conn.execute(
            "INSERT INTO task_types (code, name, created_by, created_at) VALUES (?, ?, ?, ?)",
            (code, name, actor["id"], now),
        )
        type_id = int(cur.lastrowid)
        db.bump_rev(conn)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="task_type.create",
            entity_type="task_type",
            entity_id=type_id,
            entity_label=code,
            changes={"code": [None, code], "name": [None, name]},
            at=now,
        )
        row = conn.execute("SELECT * FROM task_types WHERE id = ?", (type_id,)).fetchone()
    return task_type_to_dto(row)


def update_task_type(
    conn: sqlite3.Connection, actor: sqlite3.Row, code: str, body: TaskTypeUpdate
) -> dict:
    now = db.utc_now()
    normalized = code.strip().upper()
    with db.write_tx(conn):
        if not permissions.can_manage_task_types(actor):
            raise ApiError(403, "forbidden", "无权限管理任务类型")
        row = conn.execute("SELECT * FROM task_types WHERE code = ?", (normalized,)).fetchone()
        if row is None:
            raise ApiError(404, "task_type_not_found", "任务类型不存在")
        new_code = body.code if body.code is not None else row["code"]
        new_name = body.name if body.name is not None else row["name"]
        if new_code == row["code"] and new_name == row["name"]:
            return task_type_to_dto(row)
        if new_code != row["code"]:
            duplicate = conn.execute(
                "SELECT 1 FROM task_types WHERE code = ? AND id <> ?", (new_code, row["id"])
            ).fetchone()
            if duplicate is not None:
                raise ApiError(409, "task_type_exists", "任务类型编码已存在")
            usage = _active_usage_count(conn, row["code"], row["name"])
            if usage > 0:
                raise ApiError(
                    409,
                    "task_type_in_use",
                    f"该任务类型仍被 {usage} 个未归档任务使用，无法修改编码",
                    count=usage,
                )
        conn.execute(
            "UPDATE task_types SET code = ?, name = ? WHERE id = ?",
            (new_code, new_name, row["id"]),
        )
        changes: dict[str, list] = {}
        if new_code != row["code"]:
            changes["code"] = [row["code"], new_code]
        if new_name != row["name"]:
            changes["name"] = [row["name"], new_name]
        db.bump_rev(conn)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="task_type.update",
            entity_type="task_type",
            entity_id=row["id"],
            entity_label=new_code,
            changes=changes,
            at=now,
        )
        updated = conn.execute("SELECT * FROM task_types WHERE id = ?", (row["id"],)).fetchone()
    return task_type_to_dto(updated)


def delete_task_type(conn: sqlite3.Connection, actor: sqlite3.Row, code: str) -> dict:
    now = db.utc_now()
    normalized = code.strip().upper()
    with db.write_tx(conn):
        if not permissions.can_manage_task_types(actor):
            raise ApiError(403, "forbidden", "无权限管理任务类型")
        row = conn.execute("SELECT * FROM task_types WHERE code = ?", (normalized,)).fetchone()
        if row is None:
            raise ApiError(404, "task_type_not_found", "任务类型不存在")
        usage = _active_usage_count(conn, row["code"], row["name"])
        if usage > 0:
            raise ApiError(
                409,
                "task_type_in_use",
                f"该任务类型仍被 {usage} 个未归档任务使用，无法删除",
                count=usage,
            )
        conn.execute("DELETE FROM task_types WHERE id = ?", (row["id"],))
        db.bump_rev(conn)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="task_type.delete",
            entity_type="task_type",
            entity_id=row["id"],
            entity_label=row["code"],
            changes={"code": [row["code"], None], "name": [row["name"], None]},
            at=now,
        )
    return task_type_to_dto(row)
