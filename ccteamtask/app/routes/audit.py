from __future__ import annotations

import sqlite3
from typing import Literal

from fastapi import APIRouter, Depends, Query

from ..auth import get_db, require_system_admin
from ..services import user_service

router = APIRouter(prefix="/api/v1")


@router.get("/admin/audit")
def list_audit(
    entity_type: Literal["user", "task", "task_type", "help", "feedback"] = Query(default="user"),
    limit: int = Query(default=200, ge=1, le=1000),
    conn: sqlite3.Connection = Depends(get_db),
    _actor: sqlite3.Row = Depends(require_system_admin),
) -> dict:
    return {"audit": user_service.list_user_audit(conn, entity_type=entity_type, limit=limit)}
