"""审计写入与 DTO 转换；审计只追加。"""
from __future__ import annotations

import json
import sqlite3

from ..db import utc_now


def write_audit(
    conn: sqlite3.Connection,
    *,
    actor_id: int,
    actor_name: str,
    action: str,
    entity_type: str,
    entity_id: str | int,
    entity_label: str | None = None,
    changes: dict | None = None,
    note: str | None = None,
    at: str | None = None,
) -> None:
    conn.execute(
        "INSERT INTO audit_log (at, actor_id, actor_name, action, entity_type, entity_id, entity_label, changes, note)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            at or utc_now(),
            actor_id,
            actor_name,
            action,
            entity_type,
            str(entity_id),
            entity_label,
            json.dumps(changes, ensure_ascii=False) if changes is not None else None,
            note,
        ),
    )


def audit_to_dto(row: sqlite3.Row) -> dict:
    changes = None
    if row["changes"] is not None:
        changes = json.loads(row["changes"])
    return {
        "id": row["id"],
        "at": row["at"],
        "actorId": row["actor_id"],
        "actorName": row["actor_name"],
        "action": row["action"],
        "entityType": row["entity_type"],
        "entityId": row["entity_id"],
        "entityLabel": row["entity_label"],
        "changes": changes,
        "note": row["note"],
    }
