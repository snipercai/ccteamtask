"""反馈留言服务：创建、分页检索、作者编辑、管理员关闭/重开/软删除。"""
from __future__ import annotations

import math
import sqlite3
from datetime import datetime

from .. import db, permissions
from ..display import display_user_name
from ..errors import ApiError
from ..models import FeedbackCreate, FeedbackUpdate
from . import audit_service

_DATE_FORMAT = "%Y-%m-%d"


def feedback_to_dto(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "title": row["title"],
        "content": row["content"],
        "status": row["status"],
        "authorId": row["author_id"],
        "authorName": display_user_name(row["author_name"], row["author_role"]),
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "closedAt": row["closed_at"],
        "closedBy": row["closed_by"],
        "deletedAt": row["deleted_at"],
    }


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _validate_date(value: str | None, field: str) -> str | None:
    if value is None:
        return None
    try:
        datetime.strptime(value, _DATE_FORMAT)
    except ValueError:
        raise ApiError(422, "validation_error", f"{field} 日期格式必须为 YYYY-MM-DD")
    return value


_SELECT = (
    "SELECT f.*, u.role AS author_role FROM feedback f LEFT JOIN users u ON u.id = f.author_id"
)


def _get_active(conn: sqlite3.Connection, feedback_id: int) -> sqlite3.Row:
    row = conn.execute(
        f"{_SELECT} WHERE f.id = ? AND f.deleted_at IS NULL", (feedback_id,)
    ).fetchone()
    if row is None:
        raise ApiError(404, "feedback_not_found", "反馈留言不存在")
    return row


def _get_by_id(conn: sqlite3.Connection, feedback_id: int) -> sqlite3.Row:
    return conn.execute(f"{_SELECT} WHERE f.id = ?", (feedback_id,)).fetchone()


def list_feedback(
    conn: sqlite3.Connection,
    *,
    page: int,
    page_size: int,
    keyword: str | None = None,
    author: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    status: str | None = None,
) -> dict:
    date_from = _validate_date(date_from, "date_from")
    date_to = _validate_date(date_to, "date_to")
    if date_from and date_to and date_from > date_to:
        raise ApiError(422, "validation_error", "开始日期不能晚于结束日期")

    clauses = ["f.deleted_at IS NULL"]
    params: list = []
    keyword = (keyword or "").strip()
    if keyword:
        pattern = f"%{_escape_like(keyword)}%"
        clauses.append("(f.title LIKE ? ESCAPE '\\' OR f.content LIKE ? ESCAPE '\\')")
        params.extend([pattern, pattern])
    author = (author or "").strip()
    if author:
        clauses.append(
            "(CASE WHEN u.role = 'system_admin' THEN '系统管理员' ELSE f.author_name END)"
            " LIKE ? ESCAPE '\\'"
        )
        params.append(f"%{_escape_like(author)}%")
    if date_from:
        clauses.append("substr(f.created_at, 1, 10) >= ?")
        params.append(date_from)
    if date_to:
        clauses.append("substr(f.created_at, 1, 10) <= ?")
        params.append(date_to)
    if status:
        clauses.append("f.status = ?")
        params.append(status)

    where = " AND ".join(clauses)
    total = int(
        conn.execute(
            f"SELECT COUNT(*) AS c FROM feedback f LEFT JOIN users u ON u.id = f.author_id WHERE {where}",
            params,
        ).fetchone()["c"]
    )
    rows = conn.execute(
        f"{_SELECT} WHERE {where} ORDER BY f.created_at DESC, f.id DESC LIMIT ? OFFSET ?",
        [*params, page_size, (page - 1) * page_size],
    ).fetchall()
    return {
        "items": [feedback_to_dto(row) for row in rows],
        "total": total,
        "page": page,
        "pageSize": page_size,
        "totalPages": math.ceil(total / page_size) if total else 0,
    }


def create_feedback(conn: sqlite3.Connection, actor: sqlite3.Row, body: FeedbackCreate) -> dict:
    now = db.utc_now()
    with db.write_tx(conn):
        cur = conn.execute(
            "INSERT INTO feedback (title, content, status, author_id, author_name, created_at, updated_at, updated_by)"
            " VALUES (?, ?, 'open', ?, ?, ?, ?, ?)",
            (body.title, body.content, actor["id"], actor["name"], now, now, actor["id"]),
        )
        feedback_id = int(cur.lastrowid)
        db.bump_rev(conn)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="feedback.create",
            entity_type="feedback",
            entity_id=feedback_id,
            entity_label=body.title,
            changes={"title": [None, body.title], "content": [None, body.content]},
            at=now,
        )
        row = _get_by_id(conn, feedback_id)
    return feedback_to_dto(row)


def update_feedback(
    conn: sqlite3.Connection, actor: sqlite3.Row, feedback_id: int, body: FeedbackUpdate
) -> dict:
    now = db.utc_now()
    with db.write_tx(conn):
        row = _get_active(conn, feedback_id)
        if not permissions.can_edit_feedback(actor, row):
            raise ApiError(403, "forbidden", "只能修改自己提交的反馈留言")
        new_title = body.title if body.title is not None else row["title"]
        new_content = body.content if body.content is not None else row["content"]
        if new_title == row["title"] and new_content == row["content"]:
            return feedback_to_dto(row)
        changes: dict[str, list] = {}
        if new_title != row["title"]:
            changes["title"] = [row["title"], new_title]
        if new_content != row["content"]:
            changes["content"] = [row["content"], new_content]
        conn.execute(
            "UPDATE feedback SET title = ?, content = ?, updated_at = ?, updated_by = ? WHERE id = ?",
            (new_title, new_content, now, actor["id"], feedback_id),
        )
        db.bump_rev(conn)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="feedback.update",
            entity_type="feedback",
            entity_id=feedback_id,
            entity_label=new_title,
            changes=changes,
            at=now,
        )
        updated = _get_by_id(conn, feedback_id)
    return feedback_to_dto(updated)


def set_feedback_status(
    conn: sqlite3.Connection, actor: sqlite3.Row, feedback_id: int, closed: bool
) -> dict:
    now = db.utc_now()
    target = "closed" if closed else "open"
    with db.write_tx(conn):
        if not permissions.can_manage_feedback(actor):
            raise ApiError(403, "forbidden", "无权限管理反馈留言")
        row = _get_active(conn, feedback_id)
        if row["status"] == target:
            return feedback_to_dto(row)
        if closed:
            conn.execute(
                "UPDATE feedback SET status = 'closed', closed_at = ?, closed_by = ?, updated_at = ?, updated_by = ?"
                " WHERE id = ?",
                (now, actor["id"], now, actor["id"], feedback_id),
            )
            action = "feedback.close"
        else:
            conn.execute(
                "UPDATE feedback SET status = 'open', closed_at = NULL, closed_by = NULL,"
                " updated_at = ?, updated_by = ? WHERE id = ?",
                (now, actor["id"], feedback_id),
            )
            action = "feedback.reopen"
        db.bump_rev(conn)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action=action,
            entity_type="feedback",
            entity_id=feedback_id,
            entity_label=row["title"],
            changes={"status": [row["status"], target]},
            at=now,
        )
        updated = _get_by_id(conn, feedback_id)
    return feedback_to_dto(updated)


def delete_feedback(conn: sqlite3.Connection, actor: sqlite3.Row, feedback_id: int) -> dict:
    now = db.utc_now()
    with db.write_tx(conn):
        if not permissions.can_manage_feedback(actor):
            raise ApiError(403, "forbidden", "无权限管理反馈留言")
        row = _get_active(conn, feedback_id)
        conn.execute(
            "UPDATE feedback SET deleted_at = ?, deleted_by = ?, updated_at = ?, updated_by = ? WHERE id = ?",
            (now, actor["id"], now, actor["id"], feedback_id),
        )
        db.bump_rev(conn)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="feedback.delete",
            entity_type="feedback",
            entity_id=feedback_id,
            entity_label=row["title"],
            changes={"deleted_at": [None, now]},
            at=now,
        )
        updated = _get_by_id(conn, feedback_id)
    return feedback_to_dto(updated)
