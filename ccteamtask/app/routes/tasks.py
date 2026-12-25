from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends, Query

from ..auth import get_current_user, get_db
from ..models import TaskAssignBody, TaskCreate, TaskMoveBody, TaskPatch, TaskRevBody
from ..services import task_service

router = APIRouter(prefix="/api/v1")


@router.get("/tasks")
def list_tasks(
    since: int = Query(default=0, ge=0),
    conn: sqlite3.Connection = Depends(get_db),
    _user: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return task_service.list_tasks_since(conn, since)


@router.post("/tasks", status_code=201)
def create_task(
    body: TaskCreate,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return task_service.create_task(conn, actor, body)


@router.patch("/tasks/{task_id}")
def patch_task(
    task_id: str,
    body: TaskPatch,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return task_service.patch_task(conn, actor, task_id, body)


@router.post("/tasks/{task_id}/assign")
def assign_task(
    task_id: str,
    body: TaskAssignBody,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return task_service.assign_task(conn, actor, task_id, body)


@router.post("/tasks/{task_id}/move")
def move_task(
    task_id: str,
    body: TaskMoveBody,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return task_service.move_task(conn, actor, task_id, body)


@router.delete("/tasks/{task_id}")
def archive_task(
    task_id: str,
    body: TaskRevBody,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return task_service.archive_task(conn, actor, task_id, body.base_rev)


@router.post("/tasks/{task_id}/restore")
def restore_task(
    task_id: str,
    body: TaskRevBody,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return task_service.restore_task(conn, actor, task_id, body.base_rev)


@router.get("/tasks/{task_id}/history")
def task_history(
    task_id: str,
    conn: sqlite3.Connection = Depends(get_db),
    _user: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return task_service.get_history(conn, task_id)
