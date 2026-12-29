from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends, File, Query, UploadFile

from .. import backup_scheduler
from ..auth import get_db, require_backup_admin, require_backup_admin_detached
from ..models import BackupRestoreBody
from ..services import backup_service

router = APIRouter(prefix="/api/v1")


@router.get("/admin/backups")
def list_backups(
    _conn: sqlite3.Connection = Depends(get_db),
    _actor: sqlite3.Row = Depends(require_backup_admin),
) -> dict:
    return {"backups": backup_service.list_backups(), "schedule": backup_scheduler.schedule_info()}


@router.post("/admin/backups", status_code=201)
def create_backup(
    _conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_backup_admin),
) -> dict:
    return backup_service.manual_backup(actor)


@router.post("/admin/backups/upload", status_code=201)
def upload_backup(
    file: UploadFile = File(...),
    actor: dict = Depends(require_backup_admin_detached),
) -> dict:
    return backup_service.upload_backup(actor, file.file)


@router.post("/admin/backups/restore")
def restore_backup(
    body: BackupRestoreBody,
    actor: dict = Depends(require_backup_admin_detached),
) -> dict:
    return backup_service.restore_backup(actor, body.backup_id)


@router.get("/admin/backups/operations")
def list_operations(
    limit: int = Query(default=200, ge=1, le=1000),
    conn: sqlite3.Connection = Depends(get_db),
    _actor: sqlite3.Row = Depends(require_backup_admin),
) -> dict:
    return {"operations": backup_service.list_operations(limit, conn)}
