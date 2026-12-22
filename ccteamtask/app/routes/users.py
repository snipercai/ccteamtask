from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends, Query

from ..auth import get_current_user, get_db, require_system_admin
from ..models import AdminUserCreate, AdminUserPatch
from ..services import user_service

router = APIRouter(prefix="/api/v1")


@router.get("/users")
def list_users(
    assignable: bool = Query(default=False),
    conn: sqlite3.Connection = Depends(get_db),
    user: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return {"users": user_service.list_users(conn, user, assignable=assignable)}


@router.post("/admin/users", status_code=201)
def create_user(
    body: AdminUserCreate,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_system_admin),
) -> dict:
    user_dto, token = user_service.create_user(conn, actor, body.name, body.role)
    return {"user": user_dto, "token": token}


@router.patch("/admin/users/{user_id}")
def update_user(
    user_id: int,
    body: AdminUserPatch,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_system_admin),
) -> dict:
    fields = body.model_dump(exclude_unset=True)
    user_dto = user_service.update_user(conn, actor, user_id, fields)
    return {"user": user_dto}


@router.delete("/admin/users/{user_id}")
def delete_user(
    user_id: int,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_system_admin),
) -> dict:
    return {"user": user_service.delete_user(conn, actor, user_id)}


@router.post("/admin/users/{user_id}/token/reset")
def reset_token(
    user_id: int,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_system_admin),
) -> dict:
    user_dto, token = user_service.reset_token(conn, actor, user_id)
    return {"user": user_dto, "token": token}


@router.post("/admin/users/{user_id}/token/disable")
def disable_token(
    user_id: int,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_system_admin),
) -> dict:
    return {"user": user_service.disable_token(conn, actor, user_id)}


@router.post("/admin/users/{user_id}/token/enable")
def enable_token(
    user_id: int,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_system_admin),
) -> dict:
    return {"user": user_service.enable_token(conn, actor, user_id)}


@router.delete("/admin/users/{user_id}/token")
def delete_token(
    user_id: int,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_system_admin),
) -> dict:
    return {"user": user_service.delete_token(conn, actor, user_id)}
