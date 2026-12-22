from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends

from ..auth import get_current_user, get_db
from ..services import task_service

router = APIRouter(prefix="/api/v1")


@router.get("/archive")
def list_archive(
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return {"tasks": task_service.list_archive(conn, actor)}
