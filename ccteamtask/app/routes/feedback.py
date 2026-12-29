from __future__ import annotations

import sqlite3
from typing import Literal

from fastapi import APIRouter, Depends, Query

from ..auth import get_current_user, get_db, require_feedback_admin
from ..models import FeedbackCreate, FeedbackUpdate
from ..services import feedback_service

router = APIRouter(prefix="/api/v1")


@router.get("/feedback")
def list_feedback(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    keyword: str | None = Query(default=None, max_length=200),
    author: str | None = Query(default=None, max_length=100),
    date_from: str | None = Query(default=None),
    date_to: str | None = Query(default=None),
    status: Literal["open", "closed"] | None = Query(default=None),
    conn: sqlite3.Connection = Depends(get_db),
    _user: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return feedback_service.list_feedback(
        conn,
        page=page,
        page_size=page_size,
        keyword=keyword,
        author=author,
        date_from=date_from,
        date_to=date_to,
        status=status,
    )


@router.post("/feedback", status_code=201)
def create_feedback(
    body: FeedbackCreate,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return feedback_service.create_feedback(conn, actor, body)


@router.patch("/feedback/{feedback_id}")
def update_feedback(
    feedback_id: int,
    body: FeedbackUpdate,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(get_current_user),
) -> dict:
    return feedback_service.update_feedback(conn, actor, feedback_id, body)


@router.post("/feedback/{feedback_id}/close")
def close_feedback(
    feedback_id: int,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_feedback_admin),
) -> dict:
    return feedback_service.set_feedback_status(conn, actor, feedback_id, True)


@router.post("/feedback/{feedback_id}/reopen")
def reopen_feedback(
    feedback_id: int,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_feedback_admin),
) -> dict:
    return feedback_service.set_feedback_status(conn, actor, feedback_id, False)


@router.delete("/feedback/{feedback_id}")
def delete_feedback(
    feedback_id: int,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_feedback_admin),
) -> dict:
    return feedback_service.delete_feedback(conn, actor, feedback_id)
