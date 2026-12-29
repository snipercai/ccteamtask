"""用户与 Token 管理服务：所有写操作同事务完成权限数据修改、rev 自增与审计。"""
from __future__ import annotations

import sqlite3

from .. import auth, db
from ..errors import ApiError
from . import audit_service


def user_to_dto(row: sqlite3.Row, *, include_token: bool = False) -> dict:
    dto = {
        "id": row["id"],
        "name": row["name"],
        "role": row["role"],
        "status": row["status"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }
    if include_token:
        dto.update(
            {
                "tokenStatus": row["token_status"],
                "tokenPrefix": row["token_prefix"],
                "tokenResetAt": row["token_reset_at"],
                "lastUsedAt": row["last_used_at"],
            }
        )
    return dto


def get_user(conn: sqlite3.Connection, user_id: int) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()


def _require_user(conn: sqlite3.Connection, user_id: int) -> sqlite3.Row:
    row = get_user(conn, user_id)
    if row is None or row["status"] == "deleted":
        raise ApiError(404, "user_not_found", "用户不存在")
    return row


def _count_other_active_admins(conn: sqlite3.Connection, exclude_id: int) -> int:
    row = conn.execute(
        "SELECT COUNT(*) AS c FROM users WHERE role = 'system_admin' AND status = 'active' AND id <> ?",
        (exclude_id,),
    ).fetchone()
    return int(row["c"])


def _user_owns_active_tasks(conn: sqlite3.Connection, user_id: int) -> bool:
    row = conn.execute(
        "SELECT 1 FROM tasks WHERE owner_id = ? AND deleted_at IS NULL LIMIT 1",
        (user_id,),
    ).fetchone()
    return row is not None


def _name_taken(conn: sqlite3.Connection, name: str, exclude_id: int | None = None) -> bool:
    if exclude_id is None:
        row = conn.execute("SELECT 1 FROM users WHERE name = ? AND status <> 'deleted'", (name,)).fetchone()
    else:
        row = conn.execute(
            "SELECT 1 FROM users WHERE name = ? AND status <> 'deleted' AND id <> ?",
            (name, exclude_id),
        ).fetchone()
    return row is not None


def ensure_valid_owner(conn: sqlite3.Connection, owner_id: int) -> sqlite3.Row:
    """负责人必须是 active 且非 system_admin，否则 422。"""
    row = get_user(conn, owner_id)
    if row is None or row["status"] != "active" or row["role"] == "system_admin":
        raise ApiError(422, "invalid_owner", "负责人必须为启用状态的非系统管理员用户")
    return row


def list_users(conn: sqlite3.Connection, actor: sqlite3.Row, *, assignable: bool = False) -> list[dict]:
    include_token = actor["role"] == "system_admin"
    if assignable:
        rows = conn.execute(
            "SELECT * FROM users WHERE status = 'active' AND role <> 'system_admin' ORDER BY id"
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM users ORDER BY id").fetchall()
    return [user_to_dto(row, include_token=include_token) for row in rows]


def create_user(conn: sqlite3.Connection, actor: sqlite3.Row, name: str, role: str) -> tuple[dict, str]:
    token = auth.generate_token()
    now = db.utc_now()
    with db.write_tx(conn):
        if _name_taken(conn, name):
            raise ApiError(409, "name_taken", "用户名已存在")
        try:
            cur = conn.execute(
                "INSERT INTO users (name, role, status, token_hash, token_prefix, token_status, created_at, updated_at)"
                " VALUES (?, ?, 'active', ?, ?, 'active', ?, ?)",
                (name, role, auth.hash_token(token), auth.token_prefix(token), now, now),
            )
        except sqlite3.IntegrityError:
            raise ApiError(409, "name_taken", "用户名已存在")
        user_id = int(cur.lastrowid)
        db.bump_rev(conn)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="user.create",
            entity_type="user",
            entity_id=user_id,
            entity_label=name,
            changes={"name": [None, name], "role": [None, role]},
            at=now,
        )
        row = get_user(conn, user_id)
    return user_to_dto(row, include_token=True), token


def update_user(conn: sqlite3.Connection, actor: sqlite3.Row, user_id: int, fields: dict) -> dict:
    now = db.utc_now()
    with db.write_tx(conn):
        row = _require_user(conn, user_id)
        old_name, old_role, old_status = row["name"], row["role"], row["status"]
        new_name = fields.get("name", old_name)
        new_role = fields.get("role", old_role)
        new_status = fields.get("status", old_status)

        if new_name != old_name and _name_taken(conn, new_name, exclude_id=user_id):
            raise ApiError(409, "name_taken", "用户名已存在")

        demoting_admin = old_role == "system_admin" and new_role != "system_admin"
        disabling_admin = new_role == "system_admin" and old_status == "active" and new_status != "active"
        if old_status == "active" and (demoting_admin or disabling_admin):
            if old_role == "system_admin" and _count_other_active_admins(conn, user_id) == 0:
                raise ApiError(409, "last_admin", "不能降级或禁用最后一个启用的系统管理员")
        if new_role == "system_admin" and old_role != "system_admin" and _user_owns_active_tasks(conn, user_id):
            raise ApiError(409, "user_owns_tasks", "该用户仍负责未归档任务，不能设为系统管理员")

        name_role_changes = {}
        if new_name != old_name:
            name_role_changes["name"] = [old_name, new_name]
        if new_role != old_role:
            name_role_changes["role"] = [old_role, new_role]
        status_changed = new_status != old_status

        if not name_role_changes and not status_changed:
            return user_to_dto(row, include_token=actor["role"] == "system_admin")

        try:
            conn.execute(
                "UPDATE users SET name = ?, role = ?, status = ?, updated_at = ? WHERE id = ?",
                (new_name, new_role, new_status, now, user_id),
            )
        except sqlite3.IntegrityError:
            raise ApiError(409, "name_taken", "用户名已存在")
        db.bump_rev(conn)
        if name_role_changes:
            audit_service.write_audit(
                conn,
                actor_id=actor["id"],
                actor_name=actor["name"],
                action="user.update",
                entity_type="user",
                entity_id=user_id,
                entity_label=new_name,
                changes=name_role_changes,
                at=now,
            )
        if status_changed:
            action = "user.disable" if new_status == "disabled" else "user.enable"
            audit_service.write_audit(
                conn,
                actor_id=actor["id"],
                actor_name=actor["name"],
                action=action,
                entity_type="user",
                entity_id=user_id,
                entity_label=new_name,
                changes={"status": [old_status, new_status]},
                at=now,
            )
        row = get_user(conn, user_id)
        return user_to_dto(row, include_token=actor["role"] == "system_admin")


def delete_user(conn: sqlite3.Connection, actor: sqlite3.Row, user_id: int) -> dict:
    now = db.utc_now()
    with db.write_tx(conn):
        row = _require_user(conn, user_id)
        if _user_owns_active_tasks(conn, user_id):
            raise ApiError(409, "user_owns_tasks", "该用户仍负责未归档任务，不能删除")
        if row["role"] == "system_admin" and row["status"] == "active":
            if _count_other_active_admins(conn, user_id) == 0:
                raise ApiError(409, "last_admin", "不能删除最后一个启用的系统管理员")
        conn.execute(
            "UPDATE users SET status = 'deleted', token_hash = NULL, token_prefix = NULL,"
            " token_status = 'none', updated_at = ? WHERE id = ?",
            (now, user_id),
        )
        db.bump_rev(conn)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="user.delete",
            entity_type="user",
            entity_id=user_id,
            entity_label=row["name"],
            changes={"status": [row["status"], "deleted"]},
            at=now,
        )
        updated = get_user(conn, user_id)
        return user_to_dto(updated, include_token=True)


def reset_token(conn: sqlite3.Connection, actor: sqlite3.Row, user_id: int) -> tuple[dict, str]:
    token = auth.generate_token()
    now = db.utc_now()
    with db.write_tx(conn):
        row = _require_user(conn, user_id)
        old_status = row["token_status"]
        conn.execute(
            "UPDATE users SET token_hash = ?, token_prefix = ?, token_status = 'active',"
            " token_reset_at = ?, updated_at = ? WHERE id = ?",
            (auth.hash_token(token), auth.token_prefix(token), now, now, user_id),
        )
        db.bump_rev(conn)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="user.reset_token",
            entity_type="user",
            entity_id=user_id,
            entity_label=row["name"],
            changes={"token_status": [old_status, "active"]},
            at=now,
        )
        updated = get_user(conn, user_id)
        return user_to_dto(updated, include_token=True), token


def disable_token(conn: sqlite3.Connection, actor: sqlite3.Row, user_id: int) -> dict:
    return _set_token_status(conn, actor, user_id, "disabled", "token.disable")


def enable_token(conn: sqlite3.Connection, actor: sqlite3.Row, user_id: int) -> dict:
    return _set_token_status(conn, actor, user_id, "active", "token.enable")


def _set_token_status(
    conn: sqlite3.Connection, actor: sqlite3.Row, user_id: int, target: str, action: str
) -> dict:
    now = db.utc_now()
    with db.write_tx(conn):
        row = _require_user(conn, user_id)
        old_status = row["token_status"]
        if old_status == "none":
            raise ApiError(409, "no_token", "该用户没有 Token")
        if old_status == target:
            return user_to_dto(row, include_token=True)
        conn.execute(
            "UPDATE users SET token_status = ?, updated_at = ? WHERE id = ?",
            (target, now, user_id),
        )
        db.bump_rev(conn)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action=action,
            entity_type="user",
            entity_id=user_id,
            entity_label=row["name"],
            changes={"token_status": [old_status, target]},
            at=now,
        )
        updated = get_user(conn, user_id)
        return user_to_dto(updated, include_token=True)


def delete_token(conn: sqlite3.Connection, actor: sqlite3.Row, user_id: int) -> dict:
    now = db.utc_now()
    with db.write_tx(conn):
        row = _require_user(conn, user_id)
        old_status = row["token_status"]
        if old_status == "none" and row["token_hash"] is None:
            return user_to_dto(row, include_token=True)
        conn.execute(
            "UPDATE users SET token_hash = NULL, token_prefix = NULL, token_status = 'none',"
            " updated_at = ? WHERE id = ?",
            (now, user_id),
        )
        db.bump_rev(conn)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="token.delete",
            entity_type="user",
            entity_id=user_id,
            entity_label=row["name"],
            changes={"token_status": [old_status, "none"]},
            at=now,
        )
        updated = get_user(conn, user_id)
        return user_to_dto(updated, include_token=True)


def list_user_audit(conn: sqlite3.Connection, entity_type: str = "user", limit: int = 200) -> list[dict]:
    rows = conn.execute(
        "SELECT a.*, u.role AS actor_role FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id"
        " WHERE a.entity_type = ? ORDER BY a.id DESC LIMIT ?",
        (entity_type, limit),
    ).fetchall()
    return [audit_service.audit_to_dto(row) for row in rows]
