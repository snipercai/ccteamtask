from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends

from ..auth import get_db, require_backup_admin, require_backup_admin_detached
from ..models import MigrationPreviewBody, MigrationRestoreBody
from ..services import migration_service

router = APIRouter(prefix="/api/v1")


@router.get("/admin/migrations/export")
def export_migration_snapshot(
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_backup_admin),
) -> dict:
    return {"snapshot": migration_service.export_snapshot(conn, actor)}


@router.post("/admin/migrations/preview")
def preview_migration_restore(
    body: MigrationPreviewBody,
    conn: sqlite3.Connection = Depends(get_db),
    actor: sqlite3.Row = Depends(require_backup_admin),
) -> dict:
    return migration_service.preview_restore(conn, actor, body.snapshot, body.mode, list(body.domains))


@router.post("/admin/migrations/restore")
def restore_migration_snapshot(
    body: MigrationRestoreBody,
    actor: dict = Depends(require_backup_admin_detached),
) -> dict:
    return migration_service.restore_snapshot(actor, body)
