from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends

from ..auth import get_current_user, get_db, require_task_type_manager
from ..models import TaskTypeCreate, TaskTypeUpdate
from ..services import task_type_service

router = APIRouter(prefix="/api/v1")


@router.get("/task-types")
def list_task_types(
    conn: sqlite3.Connection = Depends(get_db),
    _user: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return {"taskTypes": task_type_service.list_task_types(conn)}


@router.post("/task-types", status_code=201)
def create_task_type(
    body: TaskTypeCreate,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_task_type_manager),
) -> dict:
    return task_type_service.create_task_type(conn, actor, body)


@router.patch("/task-types/{code}")
def update_task_type(
    code: str,
    body: TaskTypeUpdate,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_task_type_manager),
) -> dict:
    return task_type_service.update_task_type(conn, actor, code, body)


@router.delete("/task-types/{code}")
def delete_task_type(
    code: str,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_task_type_manager),
) -> dict:
    return task_type_service.delete_task_type(conn, actor, code)
