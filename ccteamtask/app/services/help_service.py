"""全局帮助文档服务：读取与系统管理员保存，同事务完成权限、rev 与审计。"""
from __future__ import annotations

import sqlite3

from .. import db, permissions
from ..display import display_user_name
from ..errors import ApiError
from ..models import HelpUpdate
from . import audit_service


def _get_row(conn: sqlite3.Connection) -> sqlite3.Row | None:
    return conn.execute(
        "SELECT h.*, u.name AS updated_by_name, u.role AS updated_by_role FROM help_document h"
        " LEFT JOIN users u ON u.id = h.updated_by WHERE h.id = 1"
    ).fetchone()


def help_to_dto(row: sqlite3.Row) -> dict:
    return {
        "title": row["title"],
        "content": row["content"],
        "updatedBy": row["updated_by"],
        "updatedByName": display_user_name(row["updated_by_name"], row["updated_by_role"]),
        "updatedAt": row["updated_at"],
    }


def get_help(conn: sqlite3.Connection) -> dict | None:
    row = _get_row(conn)
    return help_to_dto(row) if row is not None else None


def save_help(conn: sqlite3.Connection, actor: sqlite3.Row, body: HelpUpdate) -> dict:
    now = db.utc_now()
    with db.write_tx(conn):
        if not permissions.can_manage_help(actor):
            raise ApiError(403, "forbidden", "无权限管理帮助文档")
        existing = conn.execute("SELECT * FROM help_document WHERE id = 1").fetchone()
        if existing is not None and existing["title"] == body.title and existing["content"] == body.content:
            return help_to_dto(_get_row(conn))
        conn.execute(
            "INSERT INTO help_document (id, title, content, updated_by, updated_at) VALUES (1, ?, ?, ?, ?)"
            " ON CONFLICT(id) DO UPDATE SET title = excluded.title, content = excluded.content,"
            " updated_by = excluded.updated_by, updated_at = excluded.updated_at",
            (body.title, body.content, actor["id"], now),
        )
        db.bump_rev(conn)
        changes: dict[str, list] = {}
        old_title = existing["title"] if existing is not None else None
        old_content = existing["content"] if existing is not None else None
        if old_title != body.title:
            changes["title"] = [old_title, body.title]
        old_len = len(old_content) if old_content is not None else 0
        if old_len != len(body.content):
            changes["contentLength"] = [old_len, len(body.content)]
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="help.update",
            entity_type="help",
            entity_id=1,
            entity_label=body.title,
            changes=changes or None,
            note="帮助文档已更新",
            at=now,
        )
        return help_to_dto(_get_row(conn))
