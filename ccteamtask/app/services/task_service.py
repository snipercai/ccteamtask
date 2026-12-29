"""团队任务服务：任务树、code、rev、软删除、审计与整树权限校验。"""
from __future__ import annotations

import sqlite3
import uuid

from .. import db, permissions
from ..errors import ApiError
from ..models import TaskAssignBody, TaskCreate, TaskMoveBody, TaskPatch
from ..task_ids import generate_task_id
from . import audit_service, user_service

BUSINESS_FIELDS = (
    "name",
    "task_type",
    "task_tag",
    "status",
    "planned_date",
    "actual_date",
    "workload",
    "co_owners",
    "progress",
    "risk_next",
    "deliverable",
)


def task_to_dto(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "code": row["code"],
        "parentId": row["parent_id"],
        "ownerId": row["owner_id"],
        "name": row["name"],
        "taskType": row["task_type"],
        "taskTag": row["task_tag"],
        "status": row["status"],
        "plannedDate": row["planned_date"],
        "actualDate": row["actual_date"],
        "workload": row["workload"],
        "coOwners": row["co_owners"],
        "progress": row["progress"],
        "riskNext": row["risk_next"],
        "deliverable": row["deliverable"],
        "rev": row["rev"],
        "createdBy": row["created_by"],
        "createdAt": row["created_at"],
        "updatedBy": row["updated_by"],
        "updatedAt": row["updated_at"],
        "deletedAt": row["deleted_at"],
        "deletedBy": row["deleted_by"],
        "deleteBatch": row["delete_batch"],
    }


def fetch_task(conn: sqlite3.Connection, task_id: str) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()


def get_ancestors(conn: sqlite3.Connection, task_id: str) -> list[sqlite3.Row]:
    """按数据库最新关系递归查询祖先链（不含自身，防环）。"""
    return conn.execute(
        """
        WITH RECURSIVE anc(id) AS (
          SELECT parent_id FROM tasks WHERE id = ?
          UNION
          SELECT t.parent_id FROM tasks t JOIN anc a ON t.id = a.id WHERE t.parent_id IS NOT NULL
        )
        SELECT t.* FROM tasks t JOIN anc a ON t.id = a.id
        """,
        (task_id,),
    ).fetchall()


def get_subtree(conn: sqlite3.Connection, task_id: str) -> list[sqlite3.Row]:
    return conn.execute(
        """
        WITH RECURSIVE sub(id) AS (
          SELECT id FROM tasks WHERE id = ?
          UNION
          SELECT t.id FROM tasks t JOIN sub s ON t.parent_id = s.id
        )
        SELECT t.* FROM tasks t JOIN sub s ON t.id = s.id
        """,
        (task_id,),
    ).fetchall()


def _not_deleted_task(conn: sqlite3.Connection, task_id: str) -> sqlite3.Row:
    task = fetch_task(conn, task_id)
    if task is None or task["deleted_at"] is not None:
        raise ApiError(404, "task_not_found", "任务不存在")
    return task


def _rev_conflict(task: sqlite3.Row) -> ApiError:
    return ApiError(409, "rev_conflict", "任务已被他人修改", task=task_to_dto(task))


def create_task(conn: sqlite3.Connection, actor: sqlite3.Row, body: TaskCreate) -> dict:
    now = db.utc_now()
    payload = body.model_dump()
    with db.write_tx(conn):
        parent = None
        if body.parent_id is not None:
            parent = fetch_task(conn, body.parent_id)
            if parent is None:
                raise ApiError(404, "parent_not_found", "父任务不存在")
            if parent["deleted_at"] is not None:
                raise ApiError(409, "parent_archived", "父任务已归档，禁止新建子任务")
            parent_ancestors = get_ancestors(conn, parent["id"])
            if not permissions.can_create_child(actor, parent, parent_ancestors):
                raise ApiError(403, "forbidden", "无权在该父任务下新建子任务")
        elif not permissions.can_create_root(actor):
            raise ApiError(403, "forbidden", "无权新建根任务")

        owner_id = body.owner_id if body.owner_id is not None else actor["id"]
        user_service.ensure_valid_owner(conn, owner_id)

        code = body.code
        if conn.execute("SELECT 1 FROM tasks WHERE code = ?", (code,)).fetchone() is not None:
            raise ApiError(409, "task_code_exists", "任务ID已存在")

        rev = db.bump_rev(conn)
        task_id = generate_task_id(conn)
        conn.execute(
            "INSERT INTO tasks (id, code, parent_id, name, task_type, task_tag, status, planned_date, actual_date,"
            " workload, co_owners, progress, risk_next, deliverable, owner_id, rev, created_by, created_at,"
            " updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                task_id,
                code,
                parent["id"] if parent is not None else None,
                payload["name"],
                payload["task_type"],
                payload["task_tag"],
                payload["status"],
                payload["planned_date"],
                payload["actual_date"],
                payload["workload"],
                payload["co_owners"],
                payload["progress"],
                payload["risk_next"],
                payload["deliverable"],
                owner_id,
                rev,
                actor["id"],
                now,
                actor["id"],
                now,
            ),
        )

        changes: dict = {}
        for field in BUSINESS_FIELDS:
            value = payload[field]
            if value is not None:
                changes[field] = [None, value]
        changes["owner_id"] = [None, owner_id]
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="create",
            entity_type="task",
            entity_id=task_id,
            entity_label=code,
            changes=changes,
            at=now,
        )
        row = fetch_task(conn, task_id)
    return task_to_dto(row)


def patch_task(conn: sqlite3.Connection, actor: sqlite3.Row, task_id: str, body: TaskPatch) -> dict:
    now = db.utc_now()
    provided = body.model_dump(exclude_unset=True)
    provided.pop("base_rev", None)
    with db.write_tx(conn):
        task = _not_deleted_task(conn, task_id)
        ancestors = get_ancestors(conn, task_id)
        if not permissions.can_modify(actor, task, ancestors):
            raise ApiError(403, "forbidden", "无权修改该任务")
        if task["rev"] != body.base_rev:
            raise _rev_conflict(task)

        changes: dict = {}
        if "code" in provided:
            new_code = provided["code"]
            old_code = task["code"]
            if new_code != old_code:
                dup = conn.execute("SELECT 1 FROM tasks WHERE code = ? AND id <> ?", (new_code, task_id)).fetchone()
                if dup is not None:
                    raise ApiError(409, "task_code_exists", "任务ID已存在")
                changes["code"] = [old_code, new_code]
        for field in BUSINESS_FIELDS:
            if field not in provided:
                continue
            new_value = provided[field]
            old_value = task[field]
            if new_value != old_value:
                changes[field] = [old_value, new_value]
        if not changes:
            return task_to_dto(task)

        rev = db.bump_rev(conn)
        set_sql = ", ".join(f"{field} = ?" for field in changes)
        values = [changes[field][1] for field in changes]
        cur = conn.execute(
            f"UPDATE tasks SET {set_sql}, rev = ?, updated_by = ?, updated_at = ?"
            " WHERE id = ? AND rev = ?",
            (*values, rev, actor["id"], now, task_id, body.base_rev),
        )
        if cur.rowcount != 1:
            latest = fetch_task(conn, task_id)
            raise _rev_conflict(latest)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="update",
            entity_type="task",
            entity_id=task_id,
            entity_label=changes["code"][1] if "code" in changes else task["code"],
            changes=changes,
            at=now,
        )
        row = fetch_task(conn, task_id)
    return task_to_dto(row)


def assign_task(conn: sqlite3.Connection, actor: sqlite3.Row, task_id: str, body: TaskAssignBody) -> dict:
    now = db.utc_now()
    with db.write_tx(conn):
        task = _not_deleted_task(conn, task_id)
        ancestors = get_ancestors(conn, task_id)
        if not permissions.can_assign(actor, task, ancestors):
            raise ApiError(403, "forbidden", "无权指派该任务负责人")
        user_service.ensure_valid_owner(conn, body.owner_id)
        if task["rev"] != body.base_rev:
            raise _rev_conflict(task)
        old_owner_id = task["owner_id"]
        if old_owner_id == body.owner_id:
            return task_to_dto(task)

        rev = db.bump_rev(conn)
        cur = conn.execute(
            "UPDATE tasks SET owner_id = ?, rev = ?, updated_by = ?, updated_at = ? WHERE id = ? AND rev = ?",
            (body.owner_id, rev, actor["id"], now, task_id, body.base_rev),
        )
        if cur.rowcount != 1:
            latest = fetch_task(conn, task_id)
            raise _rev_conflict(latest)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="assign",
            entity_type="task",
            entity_id=task_id,
            entity_label=task["code"],
            changes={"owner_id": [old_owner_id, body.owner_id]},
            at=now,
        )
        row = fetch_task(conn, task_id)
    return task_to_dto(row)


def move_task(conn: sqlite3.Connection, actor: sqlite3.Row, task_id: str, body: TaskMoveBody) -> dict:
    now = db.utc_now()
    with db.write_tx(conn):
        task = _not_deleted_task(conn, task_id)
        ancestors = get_ancestors(conn, task_id)
        new_parent = None
        new_parent_ancestors: list[sqlite3.Row] = []
        if body.parent_id is not None:
            new_parent = fetch_task(conn, body.parent_id)
            if new_parent is None:
                raise ApiError(404, "parent_not_found", "父任务不存在")
            if new_parent["deleted_at"] is not None:
                raise ApiError(409, "parent_archived", "父任务已归档，禁止移动")
            if any(node["id"] == new_parent["id"] for node in get_subtree(conn, task_id)):
                raise ApiError(409, "invalid_parent", "不能移动到自身或子任务下")
            new_parent_ancestors = get_ancestors(conn, new_parent["id"])
        if not permissions.can_move(actor, task, ancestors, new_parent, new_parent_ancestors):
            raise ApiError(403, "forbidden", "无权移动该任务")
        if task["rev"] != body.base_rev:
            raise _rev_conflict(task)
        old_parent_id = task["parent_id"]
        new_parent_id = new_parent["id"] if new_parent is not None else None
        if old_parent_id == new_parent_id:
            return task_to_dto(task)

        rev = db.bump_rev(conn)
        cur = conn.execute(
            "UPDATE tasks SET parent_id = ?, rev = ?, updated_by = ?, updated_at = ? WHERE id = ? AND rev = ?",
            (new_parent_id, rev, actor["id"], now, task_id, body.base_rev),
        )
        if cur.rowcount != 1:
            latest = fetch_task(conn, task_id)
            raise _rev_conflict(latest)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="update",
            entity_type="task",
            entity_id=task_id,
            entity_label=task["code"],
            changes={"parent_id": [old_parent_id, new_parent_id]},
            at=now,
        )
        row = fetch_task(conn, task_id)
    return task_to_dto(row)


def archive_task(conn: sqlite3.Connection, actor: sqlite3.Row, task_id: str, base_rev: int) -> dict:
    now = db.utc_now()
    with db.write_tx(conn):
        task = _not_deleted_task(conn, task_id)
        nodes = [node for node in get_subtree(conn, task_id) if node["deleted_at"] is None]
        entries = [(node, get_ancestors(conn, node["id"])) for node in nodes]
        if not permissions.can_archive_subtree(actor, task, entries):
            raise ApiError(403, "forbidden", "无权归档该任务子树")
        if task["rev"] != base_rev:
            raise _rev_conflict(task)

        batch = str(uuid.uuid4())
        rev = db.bump_rev(conn)
        placeholders = ", ".join("?" for _ in nodes)
        ids = [node["id"] for node in nodes]
        conn.execute(
            f"UPDATE tasks SET deleted_at = ?, deleted_by = ?, delete_batch = ?, rev = ?,"
            f" updated_by = ?, updated_at = ? WHERE id IN ({placeholders})",
            (now, actor["id"], batch, rev, actor["id"], now, *ids),
        )
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="archive",
            entity_type="task",
            entity_id=task_id,
            entity_label=task["code"],
            note=f"归档子树，共 {len(nodes)} 个任务",
            at=now,
        )
        row = fetch_task(conn, task_id)
    return task_to_dto(row)


def restore_task(conn: sqlite3.Connection, actor: sqlite3.Row, task_id: str, base_rev: int) -> dict:
    now = db.utc_now()
    with db.write_tx(conn):
        task = fetch_task(conn, task_id)
        if task is None:
            raise ApiError(404, "task_not_found", "任务不存在")
        if task["deleted_at"] is None:
            raise ApiError(409, "task_not_deleted", "任务未归档")

        batch = task["delete_batch"]
        if batch is not None:
            nodes = conn.execute("SELECT * FROM tasks WHERE delete_batch = ?", (batch,)).fetchall()
        else:
            nodes = [task]
        entries = [(node, get_ancestors(conn, node["id"])) for node in nodes]
        if not permissions.can_restore_subtree(actor, task, entries):
            raise ApiError(403, "forbidden", "无权恢复该任务")

        if task["parent_id"] is not None:
            parent = fetch_task(conn, task["parent_id"])
            if parent is not None and parent["deleted_at"] is not None:
                raise ApiError(409, "parent_deleted", "父任务仍处于归档状态，无法恢复")
        if task["rev"] != base_rev:
            raise _rev_conflict(task)

        rev = db.bump_rev(conn)
        if batch is not None:
            conn.execute(
                "UPDATE tasks SET deleted_at = NULL, deleted_by = NULL, delete_batch = NULL,"
                " rev = ?, updated_by = ?, updated_at = ? WHERE delete_batch = ?",
                (rev, actor["id"], now, batch),
            )
        else:
            conn.execute(
                "UPDATE tasks SET deleted_at = NULL, deleted_by = NULL, delete_batch = NULL,"
                " rev = ?, updated_by = ?, updated_at = ? WHERE id = ?",
                (rev, actor["id"], now, task_id),
            )
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="restore",
            entity_type="task",
            entity_id=task_id,
            entity_label=task["code"],
            note=f"恢复子树，共 {len(nodes)} 个任务",
            at=now,
        )
        row = fetch_task(conn, task_id)
    return task_to_dto(row)


def purge_task(conn: sqlite3.Connection, actor: sqlite3.Row, task_id: str, base_rev: int) -> dict:
    now = db.utc_now()
    with db.write_tx(conn):
        task = fetch_task(conn, task_id)
        if task is None:
            raise ApiError(404, "task_not_found", "任务不存在")
        if task["deleted_at"] is None:
            raise ApiError(409, "task_not_deleted", "任务未归档，无法彻底删除")

        batch = task["delete_batch"]
        if batch is not None:
            base_nodes = conn.execute("SELECT * FROM tasks WHERE delete_batch = ?", (batch,)).fetchall()
        else:
            base_nodes = [task]
        nodes_by_id: dict[str, sqlite3.Row] = {}
        for node in base_nodes:
            for sub in get_subtree(conn, node["id"]):
                if sub["deleted_at"] is not None:
                    nodes_by_id[sub["id"]] = sub
        nodes = list(nodes_by_id.values())
        entries = [(node, get_ancestors(conn, node["id"])) for node in nodes]
        if not permissions.can_restore_subtree(actor, task, entries):
            raise ApiError(403, "forbidden", "无权彻底删除该任务")
        if task["rev"] != base_rev:
            raise _rev_conflict(task)

        db.bump_rev(conn)
        remaining = dict(nodes_by_id)
        while remaining:
            parents = {node["parent_id"] for node in remaining.values() if node["parent_id"] is not None}
            leaves = [nid for nid in remaining if nid not in parents]
            if not leaves:
                break
            placeholders = ", ".join("?" for _ in leaves)
            conn.execute(f"DELETE FROM tasks WHERE id IN ({placeholders})", leaves)
            for nid in leaves:
                remaining.pop(nid, None)
        audit_service.write_audit(
            conn,
            actor_id=actor["id"],
            actor_name=actor["name"],
            action="purge",
            entity_type="task",
            entity_id=task_id,
            entity_label=task["code"],
            note=f"彻底删除归档任务，共 {len(nodes)} 个任务",
            at=now,
        )
    return {"taskId": task_id, "code": task["code"], "purgedCount": len(nodes)}


def list_tasks_since(conn: sqlite3.Connection, since: int) -> dict:
    current_rev = int(conn.execute("SELECT value FROM meta WHERE key = 'rev'").fetchone()["value"])
    if since <= 0:
        rows = conn.execute("SELECT * FROM tasks WHERE deleted_at IS NULL ORDER BY id").fetchall()
    else:
        rows = conn.execute("SELECT * FROM tasks WHERE rev > ? ORDER BY id", (since,)).fetchall()
    return {"rev": current_rev, "tasks": [task_to_dto(row) for row in rows]}


def get_history(conn: sqlite3.Connection, task_id: str) -> dict:
    task = fetch_task(conn, task_id)
    if task is None:
        raise ApiError(404, "task_not_found", "任务不存在")
    rows = conn.execute(
        "SELECT a.*, u.role AS actor_role FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id"
        " WHERE a.entity_type = 'task' AND a.entity_id = ? ORDER BY a.id DESC",
        (task_id,),
    ).fetchall()
    return {"taskId": task_id, "history": [audit_service.audit_to_dto(row) for row in rows]}


def list_archive(conn: sqlite3.Connection, actor: sqlite3.Row) -> list[dict]:
    rows = conn.execute(
        "SELECT * FROM tasks WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC, id DESC"
    ).fetchall()
    if permissions.is_system_admin(actor):
        return [task_to_dto(row) for row in rows]

    batch_entries: dict[str, list[tuple[sqlite3.Row, list[sqlite3.Row]]]] = {}
    for row in rows:
        batch = row["delete_batch"]
        if batch is not None and batch not in batch_entries:
            nodes = conn.execute("SELECT * FROM tasks WHERE delete_batch = ?", (batch,)).fetchall()
            batch_entries[batch] = [(node, get_ancestors(conn, node["id"])) for node in nodes]
    result = []
    for row in rows:
        batch = row["delete_batch"]
        if batch is None:
            entries = [(row, get_ancestors(conn, row["id"]))]
            allowed = permissions.can_restore_subtree(actor, row, entries)
        else:
            entries = batch_entries.get(batch, [])
            allowed = permissions.can_restore_subtree(actor, row, entries)
        if allowed:
            result.append(task_to_dto(row))
    return result
