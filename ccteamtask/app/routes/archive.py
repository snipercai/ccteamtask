from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends

from ..auth import get_current_user, get_db
from ..models import TaskRevBody
from ..services import task_service

router = APIRouter(prefix="/api/v1")


@router.get("/archive")
def list_archive(
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return {"tasks": task_service.list_archive(conn, actor)}


@router.delete("/archive/{task_id}")
def purge_archive_task(
    task_id: str,
    body: TaskRevBody,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return task_service.purge_task(conn, actor, task_id, body.base_rev)
