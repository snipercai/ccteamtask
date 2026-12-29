from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends

from ..auth import get_current_user, get_db, require_system_admin
from ..models import HelpUpdate
from ..services import help_service

router = APIRouter(prefix="/api/v1")


@router.get("/help")
def get_help(
    conn: sqlite3.Connection = Depends(get_db),
    _user: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return {"help": help_service.get_help(conn)}


@router.patch("/admin/help")
def update_help(
    body: HelpUpdate,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_system_admin),
) -> dict:
    return help_service.save_help(conn, actor, body)
