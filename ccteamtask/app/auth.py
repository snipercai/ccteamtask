"""Access Token 生成/哈希/校验与 FastAPI 依赖。"""
from __future__ import annotations

import hashlib
import secrets
import sqlite3

from fastapi import Depends, Header

from . import db, maintenance, permissions
from .errors import ApiError

TOKEN_PREFIX = "cct_"


def generate_token() -> str:
    """cct_ + 32 字节密码学安全随机数 base64url（无 padding）。"""
    return TOKEN_PREFIX + secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def token_prefix(token: str) -> str:
    return token[:8]


def get_db():
    with maintenance.shared():
        conn = db.connect()
        try:
            yield conn
        finally:
            conn.close()


def _authenticate(conn: sqlite3.Connection, authorization: str | None) -> sqlite3.Row:
    if not authorization or not authorization.startswith("Bearer "):
        raise ApiError(401, "unauthorized", "缺少或无效的认证凭据")
    token = authorization[len("Bearer "):].strip()
    if not token:
        raise ApiError(401, "unauthorized", "缺少或无效的认证凭据")
    row = conn.execute(
        "SELECT * FROM users WHERE token_hash = ? AND status = 'active' AND token_status = 'active'",
        (hash_token(token),),
    ).fetchone()
    if row is None:
        raise ApiError(401, "unauthorized", "身份认证失败")
    return row


def get_current_user(
    conn: sqlite3.Connection = Depends(get_db),
    authorization: str | None = Header(default=None),
) -> sqlite3.Row:
    return _authenticate(conn, authorization)


def get_current_user_detached(authorization: str | None = Header(default=None)) -> dict:
    """短连接认证后立即释放连接；用于恢复整库接口，避免与独占维护门控冲突。"""
    with maintenance.shared():
        conn = db.connect()
        try:
            return dict(_authenticate(conn, authorization))
        finally:
            conn.close()


def require_system_admin(user: sqlite3.Row = Depends(get_current_user)) -> sqlite3.Row:
    if not permissions.can_manage_users(user):
        raise ApiError(403, "forbidden", "需要系统管理员权限")
    return user


def require_backup_admin(user: sqlite3.Row = Depends(get_current_user)) -> sqlite3.Row:
    if not permissions.can_manage_backups(user):
        raise ApiError(403, "forbidden", "需要系统管理员权限")
    return user


def require_backup_admin_detached(user: dict = Depends(get_current_user_detached)) -> dict:
    if not permissions.can_manage_backups(user):
        raise ApiError(403, "forbidden", "需要系统管理员权限")
    return user


def require_task_type_manager(user: sqlite3.Row = Depends(get_current_user)) -> sqlite3.Row:
    if not permissions.can_manage_task_types(user):
        raise ApiError(403, "forbidden", "需要系统管理员或任务管理员权限")
    return user


def require_feedback_admin(user: sqlite3.Row = Depends(get_current_user)) -> sqlite3.Row:
    if not permissions.can_manage_feedback(user):
        raise ApiError(403, "forbidden", "需要系统管理员权限")
    return user
