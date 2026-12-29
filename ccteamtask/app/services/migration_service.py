"""团队业务数据迁移快照：导出、校验预览与恢复。"""
from __future__ import annotations

import hashlib
import json
import sqlite3
import time
import uuid
from typing import Any

from .. import db, maintenance
from ..display import actor_display_name
from ..errors import ApiError
from ..models import TASK_STATUSES
from ..task_ids import generate_task_id
from . import backup_service

SNAPSHOT_SCHEMA = "ccteamtask-team-snapshot"
SNAPSHOT_VERSION = 1
MODES = ("overwrite", "merge", "selective")
DOMAINS = ("users", "tasks", "audit")
ROLES = ("system_admin", "task_admin", "task_owner")
USER_STATUSES = ("active", "disabled", "deleted")
AUDIT_ENTITY_TYPES = ("task", "user", "task_type")
FORBIDDEN_USER_KEYS = {
    "token",
    "tokenHash",
    "token_hash",
    "tokenPrefix",
    "token_prefix",
    "tokenStatus",
    "token_status",
    "tokenResetAt",
    "token_reset_at",
    "lastUsedAt",
    "last_used_at",
}


def _invalid(message: str, **extra) -> ApiError:
    return ApiError(422, "invalid_snapshot", message, **extra)


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _normalize_numbers(value: Any) -> Any:
    """JS JSON 往返不区分 5 与 5.0；规范化整数值浮点数以保证跨端校验和稳定。"""
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, list):
        return [_normalize_numbers(item) for item in value]
    if isinstance(value, dict):
        return {key: _normalize_numbers(item) for key, item in value.items()}
    return value


def _canonical(value: Any) -> str:
    return json.dumps(_normalize_numbers(value), ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _legacy_canonical(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _checksum(data: Any) -> str:
    return hashlib.sha256(_canonical(data).encode("utf-8")).hexdigest()


def _legacy_checksum(data: dict) -> str:
    """兼容旧版快照校验和：旧算法按 REAL 列原始浮点值（5.0）计算，JS 往返后会变成 5。"""

    def as_float(value: Any) -> Any:
        return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else value

    legacy = {**data}
    tasks = data.get("tasks")
    if isinstance(tasks, list):
        legacy["tasks"] = [
            {**task, "workload": as_float(task["workload"])}
            if isinstance(task, dict) and task.get("workload") is not None
            else task
            for task in tasks
        ]
    audit_logs = data.get("auditLogs")
    if isinstance(audit_logs, list):
        coerced_logs = []
        for item in audit_logs:
            changes = item.get("changes") if isinstance(item, dict) else None
            if isinstance(changes, dict) and "workload" in changes:
                workload = changes["workload"]
                value = [as_float(v) for v in workload] if isinstance(workload, list) else as_float(workload)
                item = {**item, "changes": {**changes, "workload": value}}
            coerced_logs.append(item)
        legacy["auditLogs"] = coerced_logs
    return hashlib.sha256(_legacy_canonical(legacy).encode("utf-8")).hexdigest()


def _user_snapshot(row: sqlite3.Row | dict) -> dict:
    return {
        "id": int(row["id"]),
        "name": str(row["name"]),
        "role": str(row["role"]),
        "status": str(row["status"]),
        "createdAt": str(row["created_at"]),
        "updatedAt": str(row["updated_at"]),
    }


def _task_type_snapshot(row: sqlite3.Row | dict) -> dict:
    return {
        "id": int(row["id"]),
        "code": str(row["code"]),
        "name": str(row["name"]),
        "createdBy": int(row["created_by"]),
        "createdAt": str(row["created_at"]),
    }


def _task_snapshot(row: sqlite3.Row | dict) -> dict:
    return {
        "id": str(row["id"]),
        "code": str(row["code"]),
        "parentId": row["parent_id"],
        "childSeq": int(row["child_seq"] or 0),
        "name": str(row["name"]),
        "taskType": row["task_type"],
        "taskTag": row["task_tag"],
        "status": str(row["status"]),
        "plannedDate": row["planned_date"],
        "actualDate": row["actual_date"],
        "workload": row["workload"],
        "coOwners": row["co_owners"],
        "progress": row["progress"],
        "riskNext": row["risk_next"],
        "deliverable": row["deliverable"],
        "ownerId": row["owner_id"],
        "rev": int(row["rev"]),
        "createdBy": int(row["created_by"]),
        "createdAt": str(row["created_at"]),
        "updatedBy": int(row["updated_by"]),
        "updatedAt": str(row["updated_at"]),
        "deletedAt": row["deleted_at"],
        "deletedBy": row["deleted_by"],
        "deleteBatch": row["delete_batch"],
    }


def _audit_snapshot(row: sqlite3.Row | dict) -> dict:
    raw_changes = row["changes"]
    changes = None
    if raw_changes is not None:
        if isinstance(raw_changes, str):
            try:
                changes = json.loads(raw_changes)
            except json.JSONDecodeError:
                changes = None
        else:
            changes = raw_changes
    return {
        "id": int(row["id"]),
        "at": str(row["at"]),
        "actorId": int(row["actor_id"]),
        "actorName": str(row["actor_name"]),
        "action": str(row["action"]),
        "entityType": str(row["entity_type"]),
        "entityId": str(row["entity_id"]),
        "entityLabel": row["entity_label"],
        "changes": changes,
        "note": row["note"],
    }


def export_snapshot(conn: sqlite3.Connection, actor) -> dict:
    """在单个只读事务内导出团队业务数据；严禁输出 Token 相关字段。"""
    conn.execute("BEGIN")
    try:
        meta_rows = conn.execute("SELECT key, value FROM meta").fetchall()
        meta = {str(row["key"]): int(row["value"]) for row in meta_rows}
        users = [_user_snapshot(row) for row in conn.execute("SELECT * FROM users ORDER BY id").fetchall()]
        task_types = [
            _task_type_snapshot(row)
            for row in conn.execute("SELECT * FROM task_types ORDER BY id").fetchall()
        ]
        tasks = [_task_snapshot(row) for row in conn.execute("SELECT * FROM tasks ORDER BY id").fetchall()]
        audit_logs = [
            _audit_snapshot(row)
            for row in conn.execute("SELECT * FROM audit_log ORDER BY id").fetchall()
        ]
        conn.execute("COMMIT")
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    data = {
        "meta": {"rev": int(meta.get("rev", 0)), "rootSeq": int(meta.get("root_seq", 0))},
        "users": users,
        "taskTypes": task_types,
        "tasks": tasks,
        "auditLogs": audit_logs,
    }
    return {
        "schema": SNAPSHOT_SCHEMA,
        "version": SNAPSHOT_VERSION,
        "createdAt": db.utc_now(),
        "createdBy": {"id": int(actor["id"]), "name": actor_display_name(actor)},
        "databaseVersion": db.latest_version(),
        "counts": {
            "users": len(users),
            "taskTypes": len(task_types),
            "tasks": len(tasks),
            "auditLogs": len(audit_logs),
        },
        "checksum": _checksum(data),
        "data": data,
    }


def _require_list(data: dict, key: str) -> list:
    value = data.get(key)
    if not isinstance(value, list):
        raise _invalid(f"快照缺少数组字段 {key}")
    return value


def validate_snapshot(raw: Any) -> dict:
    if not isinstance(raw, dict):
        raise _invalid("快照格式无效")
    if raw.get("schema") != SNAPSHOT_SCHEMA:
        raise _invalid("快照类型不匹配")
    version = raw.get("version")
    if not _is_int(version) or version < 1:
        raise _invalid("快照版本无效")
    if version > SNAPSHOT_VERSION:
        raise ApiError(409, "migration_incompatible", "快照版本高于当前服务支持的版本")
    if version != SNAPSHOT_VERSION:
        raise _invalid("快照版本不受支持")
    database_version = raw.get("databaseVersion")
    if database_version is not None:
        if not _is_int(database_version) or database_version < 1:
            raise _invalid("快照数据库版本无效")
        if database_version > db.latest_version():
            raise ApiError(409, "migration_incompatible", "快照数据库版本高于当前服务支持的版本")
    data = raw.get("data")
    if not isinstance(data, dict):
        raise _invalid("快照缺少数据区")
    checksum = raw.get("checksum")
    if not isinstance(checksum, str) or (
        checksum != _checksum(data) and checksum != _legacy_checksum(data)
    ):
        raise _invalid("快照校验和不匹配，文件可能已损坏或被修改")
    meta = data.get("meta")
    if not isinstance(meta, dict):
        raise _invalid("快照缺少 meta")
    if not _is_int(meta.get("rev", 0)) or int(meta.get("rev", 0)) < 0:
        raise _invalid("快照 meta.rev 无效")
    if "rootSeq" in meta and (not _is_int(meta["rootSeq"]) or int(meta["rootSeq"]) < 0):
        raise _invalid("快照 meta.rootSeq 无效")

    users = _require_list(data, "users")
    task_types = _require_list(data, "taskTypes")
    tasks = _require_list(data, "tasks")
    audit_logs = _require_list(data, "auditLogs")
    counts = raw.get("counts")
    expected_counts = {
        "users": len(users),
        "taskTypes": len(task_types),
        "tasks": len(tasks),
        "auditLogs": len(audit_logs),
    }
    if counts is not None and counts != expected_counts:
        raise _invalid("快照计数与实际数据不一致")

    user_ids: set[int] = set()
    active_names: set[str] = set()
    active_admins = 0
    for user in users:
        if not isinstance(user, dict):
            raise _invalid("快照用户记录格式无效")
        if set(user.keys()) & FORBIDDEN_USER_KEYS:
            raise _invalid("快照不得包含 Token 凭据字段")
        uid = user.get("id")
        if not _is_int(uid) or uid <= 0 or uid in user_ids:
            raise _invalid("快照用户 ID 无效或重复")
        user_ids.add(uid)
        name = user.get("name")
        if not isinstance(name, str) or not name.strip():
            raise _invalid("快照用户名无效")
        role = user.get("role")
        status = user.get("status")
        if role not in ROLES or status not in USER_STATUSES:
            raise _invalid("快照用户角色或状态无效")
        if not isinstance(user.get("createdAt"), str) or not isinstance(user.get("updatedAt"), str):
            raise _invalid("快照用户时间字段无效")
        if status != "deleted":
            if name in active_names:
                raise _invalid("快照存在重复的未删除用户名")
            active_names.add(name)
            if status == "active" and role == "system_admin":
                active_admins += 1
    if active_admins < 1:
        raise _invalid("快照至少需要保留一名启用状态的系统管理员")

    type_ids: set[int] = set()
    type_codes: set[str] = set()
    for item in task_types:
        if not isinstance(item, dict):
            raise _invalid("快照任务类型记录格式无效")
        tid = item.get("id")
        if not _is_int(tid) or tid <= 0 or tid in type_ids:
            raise _invalid("快照任务类型 ID 无效或重复")
        type_ids.add(tid)
        code = item.get("code")
        name = item.get("name")
        if not isinstance(code, str) or not code or code in type_codes:
            raise _invalid("快照任务类型编码无效或重复")
        if not isinstance(name, str) or not name.strip():
            raise _invalid("快照任务类型名称无效")
        type_codes.add(code)
        creator = item.get("createdBy")
        if not _is_int(creator) or (creator != 0 and creator not in user_ids):
            raise _invalid("快照任务类型创建人无效")
        if not isinstance(item.get("createdAt"), str):
            raise _invalid("快照任务类型创建时间无效")

    task_ids: set[str] = set()
    task_codes: set[str] = set()
    parent_map: dict[str, str] = {}
    for task in tasks:
        if not isinstance(task, dict):
            raise _invalid("快照任务记录格式无效")
        tid = task.get("id")
        if not isinstance(tid, str) or not tid.strip() or tid in task_ids:
            raise _invalid("快照任务 ID 无效或重复")
        task_ids.add(tid)
        code = task.get("code")
        if not isinstance(code, str) or not code.strip() or code in task_codes:
            raise _invalid("快照任务 ID（code）无效或重复")
        task_codes.add(code)
        if task.get("status") not in TASK_STATUSES:
            raise _invalid("快照任务状态无效")
        if not isinstance(task.get("name"), str):
            raise _invalid("快照任务名称无效")
        parent_id = task.get("parentId")
        if parent_id is not None:
            if not isinstance(parent_id, str) or not parent_id or parent_id == tid:
                raise _invalid("快照任务父子关系无效")
            parent_map[tid] = parent_id
        if not _is_int(task.get("createdBy")) or not _is_int(task.get("updatedBy")):
            raise _invalid("快照任务创建/更新人无效")
        if task.get("createdBy") not in user_ids or task.get("updatedBy") not in user_ids:
            raise _invalid("快照任务引用了不存在的用户")
        for field in ("ownerId", "deletedBy"):
            value = task.get(field)
            if value is not None:
                if not _is_int(value) or value not in user_ids:
                    raise _invalid("快照任务引用了不存在的用户")
        if not isinstance(task.get("createdAt"), str) or not isinstance(task.get("updatedAt"), str):
            raise _invalid("快照任务时间字段无效")
        if not _is_int(task.get("childSeq", 0)):
            raise _invalid("快照任务 childSeq 无效")
        if not isinstance(task.get("rev", 0), int):
            raise _invalid("快照任务 rev 无效")
    for parent_id in parent_map.values():
        if parent_id not in task_ids:
            raise _invalid("快照任务父任务不存在")
    for task_id in task_ids:
        seen: set[str] = set()
        cursor = task_id
        while cursor in parent_map:
            if cursor in seen:
                raise _invalid("快照任务父子关系存在环")
            seen.add(cursor)
            cursor = parent_map[cursor]
        if cursor in seen:
            raise _invalid("快照任务父子关系存在环")

    audit_ids: set[int] = set()
    for item in audit_logs:
        if not isinstance(item, dict):
            raise _invalid("快照审计记录格式无效")
        aid = item.get("id")
        if not _is_int(aid) or aid <= 0 or aid in audit_ids:
            raise _invalid("快照审计记录 ID 无效或重复")
        audit_ids.add(aid)
        if not isinstance(item.get("at"), str) or not isinstance(item.get("actorName"), str):
            raise _invalid("快照审计记录字段无效")
        if not _is_int(item.get("actorId")) or not isinstance(item.get("action"), str):
            raise _invalid("快照审计记录字段无效")
        if item.get("entityType") not in AUDIT_ENTITY_TYPES:
            raise _invalid("快照审计实体类型无效")
        if not isinstance(item.get("entityId"), (str, int)) or isinstance(item.get("entityId"), bool):
            raise _invalid("快照审计实体 ID 无效")
        if item.get("changes") is not None and not isinstance(item.get("changes"), dict):
            raise _invalid("快照审计变更字段无效")
    return raw


def _audit_fingerprint(
    at: Any,
    actor_name: Any,
    action: Any,
    entity_type: Any,
    entity_label: Any,
    changes: Any,
    note: Any,
) -> str:
    return _canonical([at, actor_name, action, entity_type, entity_label, changes, note])


def _local_audit_fingerprint(row: dict) -> str:
    changes = None
    if row.get("changes") is not None:
        try:
            changes = json.loads(row["changes"]) if isinstance(row["changes"], str) else row["changes"]
        except json.JSONDecodeError:
            changes = None
    return _audit_fingerprint(
        row["at"],
        row["actor_name"],
        row["action"],
        row["entity_type"],
        row["entity_label"],
        changes,
        row["note"],
    )


def _snapshot_audit_fingerprint(item: dict) -> str:
    return _audit_fingerprint(
        item["at"],
        item["actorName"],
        item["action"],
        item["entityType"],
        item.get("entityLabel"),
        item.get("changes"),
        item.get("note"),
    )


def _effective_domains(mode: str, domains: list[str]) -> set[str]:
    if mode not in MODES:
        raise ApiError(422, "invalid_restore_selection", "不支持的恢复模式")
    if mode == "selective":
        selected = set(domains)
        unknown = selected - set(DOMAINS)
        if unknown or not selected:
            raise ApiError(422, "invalid_restore_selection", "请至少选择一个需要覆盖的数据域")
        return selected
    return set(DOMAINS)


def _build_plan(conn: sqlite3.Connection, snapshot: dict, mode: str, domains: list[str], actor) -> dict:
    effective = _effective_domains(mode, domains)
    data = snapshot["data"]
    snap_users = data["users"]
    snap_types = data["taskTypes"]
    snap_tasks = data["tasks"]
    snap_audit = data["auditLogs"]

    local_users = [dict(row) for row in conn.execute("SELECT * FROM users ORDER BY id").fetchall()]
    local_types = [dict(row) for row in conn.execute("SELECT * FROM task_types ORDER BY id").fetchall()]
    local_tasks = [dict(row) for row in conn.execute("SELECT * FROM tasks ORDER BY id").fetchall()]
    local_audit = [dict(row) for row in conn.execute("SELECT * FROM audit_log ORDER BY id").fetchall()]

    users_selected = "users" in effective
    tasks_selected = "tasks" in effective
    audit_selected = "audit" in effective

    active_by_name = {row["name"]: row for row in local_users if row["status"] != "deleted"}
    deleted_by_key = {
        (row["name"], row["created_at"]): row for row in local_users if row["status"] == "deleted"
    }
    any_by_name: dict[str, dict] = {}
    for row in local_users:
        any_by_name.setdefault(row["name"], row)

    user_map: dict[int, int | None] = {}
    user_plan = {"insert": [], "update": [], "skip": [], "delete": []}
    matched_local_user_ids: set[int] = set()
    next_user_id = max((row["id"] for row in local_users), default=0) + 1
    ordered_users = sorted(snap_users, key=lambda item: (item["status"] == "deleted", item["id"]))
    for item in ordered_users:
        sid = int(item["id"])
        if item["status"] != "deleted":
            local = active_by_name.get(item["name"])
        else:
            local = deleted_by_key.get((item["name"], item["createdAt"]))
        if users_selected:
            if mode == "merge":
                if local is not None:
                    user_map[sid] = int(local["id"])
                    user_plan["skip"].append(item)
                else:
                    user_map[sid] = next_user_id
                    next_user_id += 1
                    user_plan["insert"].append(item)
            else:
                if local is not None:
                    user_map[sid] = int(local["id"])
                    matched_local_user_ids.add(int(local["id"]))
                    user_plan["update"].append((int(local["id"]), item))
                else:
                    user_map[sid] = next_user_id
                    next_user_id += 1
                    user_plan["insert"].append(item)
        else:
            if local is None and item["status"] != "deleted":
                local = any_by_name.get(item["name"])
            elif local is None:
                local = any_by_name.get(item["name"])
            user_map[sid] = int(local["id"]) if local is not None else None
    if users_selected and mode != "merge":
        for row in local_users:
            if row["status"] != "deleted" and int(row["id"]) not in matched_local_user_ids:
                user_plan["delete"].append(row)
    if users_selected and not tasks_selected and user_plan["delete"]:
        deleting_ids = [int(row["id"]) for row in user_plan["delete"]]
        placeholders = ",".join("?" for _ in deleting_ids)
        owned = conn.execute(
            f"SELECT code FROM tasks WHERE deleted_at IS NULL AND owner_id IN ({placeholders}) LIMIT 1",
            deleting_ids,
        ).fetchone()
        if owned is not None:
            raise ApiError(
                422,
                "invalid_restore_selection",
                "选择覆盖仅用户资料时，存在未归档任务引用将被删除的用户，请同时勾选任务与任务类型",
            )

    local_type_by_code = {row["code"]: row for row in local_types}
    type_map: dict[int, int | None] = {}
    type_plan = {"insert": [], "update": [], "skip": [], "delete": []}
    next_type_id = max((row["id"] for row in local_types), default=0) + 1
    for item in snap_types:
        code = item["code"]
        local = local_type_by_code.get(code)
        if tasks_selected:
            if mode == "merge":
                if local is not None:
                    type_map[item["id"]] = int(local["id"])
                    type_plan["skip"].append(item)
                else:
                    type_map[item["id"]] = next_type_id
                    next_type_id += 1
                    type_plan["insert"].append(item)
            else:
                if local is not None:
                    type_map[item["id"]] = int(local["id"])
                    type_plan["update"].append((int(local["id"]), item))
                else:
                    type_map[item["id"]] = next_type_id
                    next_type_id += 1
                    type_plan["insert"].append(item)
        else:
            type_map[item["id"]] = int(local["id"]) if local is not None else None
    if tasks_selected and mode != "merge":
        snapshot_type_codes = {item["code"] for item in snap_types}
        for row in local_types:
            if row["code"] not in snapshot_type_codes:
                type_plan["delete"].append(row)

    snapshot_task_by_id = {item["id"]: item for item in snap_tasks}
    local_task_by_code = {row["code"]: row for row in local_tasks}
    task_id_map: dict[str, str | None] = {}
    task_plan = {"insert": [], "update": [], "skip": [], "archive": []}
    missing_users: set[str] = set()
    if tasks_selected:
        snapshot_users_by_id = {item["id"]: item for item in snap_users}
        for task in snap_tasks:
            for field in ("ownerId", "createdBy", "updatedBy", "deletedBy"):
                ref = task.get(field)
                if ref is not None and user_map.get(int(ref)) is None:
                    user = snapshot_users_by_id.get(int(ref))
                    missing_users.add(user["name"] if user is not None else f"#{ref}")
    if missing_users:
        raise ApiError(
            422,
            "missing_snapshot_users",
            "快照中的部分用户在本机不存在，请同时勾选用户资料或先创建用户",
            missingUsers=sorted(missing_users),
        )
    for item in snap_tasks:
        code = item["code"]
        local = local_task_by_code.get(code)
        simulated_id = f"__new_task_{item['id']}"
        if tasks_selected:
            if mode == "merge":
                if local is not None:
                    task_id_map[item["id"]] = str(local["id"])
                    task_plan["skip"].append(item)
                else:
                    task_id_map[item["id"]] = simulated_id
                    task_plan["insert"].append(item)
            else:
                if local is not None:
                    task_id_map[item["id"]] = str(local["id"])
                    task_plan["update"].append((str(local["id"]), item))
                else:
                    task_id_map[item["id"]] = simulated_id
                    task_plan["insert"].append(item)
        else:
            task_id_map[item["id"]] = str(local["id"]) if local is not None else None
    if tasks_selected and mode != "merge":
        snapshot_task_codes = {item["code"] for item in snap_tasks}
        for row in local_tasks:
            if row["code"] not in snapshot_task_codes and row["deleted_at"] is None:
                task_plan["archive"].append(row)

    audit_plan = {"replace": False, "insert": [], "skip": 0}
    if audit_selected:
        if mode == "merge":
            local_fingerprints = {_local_audit_fingerprint(row) for row in local_audit}
            for item in snap_audit:
                fingerprint = _snapshot_audit_fingerprint(item)
                if fingerprint in local_fingerprints:
                    audit_plan["skip"] += 1
                else:
                    audit_plan["insert"].append(item)
                    local_fingerprints.add(fingerprint)
        else:
            audit_plan["replace"] = True
            audit_plan["insert"] = list(snap_audit)
    else:
        audit_plan["skip"] = len(snap_audit)

    has_changes = bool(
        user_plan["insert"]
        or user_plan["update"]
        or user_plan["delete"]
        or type_plan["insert"]
        or type_plan["update"]
        or type_plan["delete"]
        or task_plan["insert"]
        or task_plan["update"]
        or task_plan["archive"]
        or audit_plan["insert"]
        or (audit_plan["replace"] and (snap_audit or local_audit))
    )
    if users_selected and mode != "merge":
        matching_actor = next(
            (item for item in snap_users if item["name"] == str(actor["name"]) and item["status"] != "deleted"),
            None,
        )
        actor_active = bool(matching_actor and matching_actor["status"] == "active")
    else:
        actor_active = True

    summary = {
        "users": {
            "insert": len(user_plan["insert"]),
            "update": len(user_plan["update"]),
            "skip": len(user_plan["skip"]),
            "delete": len(user_plan["delete"]),
        },
        "taskTypes": {
            "insert": len(type_plan["insert"]),
            "update": len(type_plan["update"]),
            "skip": len(type_plan["skip"]),
            "delete": len(type_plan["delete"]),
        },
        "tasks": {
            "insert": len(task_plan["insert"]),
            "update": len(task_plan["update"]),
            "skip": len(task_plan["skip"]),
            "archive": len(task_plan["archive"]),
        },
        "auditLogs": {
            "mode": "replace" if audit_plan["replace"] else ("append" if audit_selected else "skip"),
            "insert": len(audit_plan["insert"]),
            "skip": audit_plan["skip"],
        },
    }
    warnings: list[str] = []
    if not actor_active:
        warnings.append("当前管理员不在快照中或恢复后不是启用状态，恢复后需重新登录或使用 CLI reset-admin")
    return {
        "effective": effective,
        "has_changes": has_changes,
        "actor_active": actor_active,
        "warnings": warnings,
        "summary": summary,
        "user_map": user_map,
        "type_map": type_map,
        "task_id_map": task_id_map,
        "snapshot_task_by_id": snapshot_task_by_id,
        "user_plan": user_plan,
        "type_plan": type_plan,
        "task_plan": task_plan,
        "audit_plan": audit_plan,
        "local_task_by_code": local_task_by_code,
    }


def preview_restore(conn: sqlite3.Connection, actor, snapshot: dict, mode: str, domains: list[str]) -> dict:
    normalized = validate_snapshot(snapshot)
    plan = _build_plan(conn, normalized, mode, domains, actor)
    return {
        "valid": True,
        "summary": plan["summary"],
        "warnings": plan["warnings"],
        "missingUsers": [],
        "actorActive": plan["actor_active"],
        "mode": mode,
        "domains": sorted(plan["effective"]),
    }


def _task_values(
    item: dict,
    user_map: dict[int, int | None],
    parent_id: str | None,
    rev: int,
) -> tuple:
    def mapped(field: str):
        value = item.get(field)
        if value is None:
            return None
        mapped_value = user_map.get(int(value))
        if mapped_value is None:
            raise _invalid("快照任务引用了无法映射的用户")
        return int(mapped_value)

    return (
        item["code"],
        parent_id,
        int(item.get("childSeq", 0) or 0),
        item["name"],
        item.get("taskType"),
        item.get("taskTag"),
        item["status"],
        item.get("plannedDate"),
        item.get("actualDate"),
        item.get("workload"),
        item.get("coOwners"),
        item.get("progress"),
        item.get("riskNext"),
        item.get("deliverable"),
        mapped("ownerId"),
        rev,
        mapped("createdBy"),
        item["createdAt"],
        mapped("updatedBy"),
        item["updatedAt"],
        item.get("deletedAt"),
        mapped("deletedBy"),
        item.get("deleteBatch"),
    )


TASK_UPDATE_SQL = """
UPDATE tasks SET
  code = ?, parent_id = ?, child_seq = ?, name = ?, task_type = ?, task_tag = ?,
  status = ?, planned_date = ?, actual_date = ?, workload = ?, co_owners = ?,
  progress = ?, risk_next = ?, deliverable = ?, owner_id = ?, rev = ?,
  created_by = ?, created_at = ?, updated_by = ?, updated_at = ?,
  deleted_at = ?, deleted_by = ?, delete_batch = ?
WHERE id = ?
"""


def _map_audit_entity(
    item: dict,
    task_map: dict[str, str | None],
    type_map: dict[int, int | None],
    user_map: dict[int, int | None],
) -> str:
    raw = item.get("entityId")
    entity_type = item.get("entityType")
    if entity_type == "task":
        target = task_map.get(str(raw))
    else:
        try:
            value = int(raw)
        except (TypeError, ValueError):
            return "0"
        target = type_map.get(value) if entity_type == "task_type" else user_map.get(value)
    return str(target) if target is not None else "0"


def _apply_plan(conn: sqlite3.Connection, snapshot: dict, plan: dict, actor, new_rev: int) -> None:
    data = snapshot["data"]
    now = db.utc_now()
    actor_id = int(actor["id"])
    effective = plan["effective"]
    users_selected = "users" in effective
    tasks_selected = "tasks" in effective

    user_map: dict[int, int | None] = {
        key: value for key, value in plan["user_map"].items() if value is not None
    }
    user_plan = plan["user_plan"]
    for local_id, item in user_plan["update"]:
        if item["status"] == "deleted":
            conn.execute(
                "UPDATE users SET name = ?, role = ?, status = ?, token_hash = NULL, token_prefix = NULL,"
                " token_status = 'none', token_reset_at = NULL, last_used_at = NULL,"
                " created_at = ?, updated_at = ? WHERE id = ?",
                (
                    item["name"],
                    item["role"],
                    item["status"],
                    item["createdAt"],
                    item["updatedAt"],
                    local_id,
                ),
            )
        else:
            conn.execute(
                "UPDATE users SET name = ?, role = ?, status = ?, created_at = ?, updated_at = ? WHERE id = ?",
                (
                    item["name"],
                    item["role"],
                    item["status"],
                    item["createdAt"],
                    item["updatedAt"],
                    local_id,
                ),
            )
        user_map[item["id"]] = local_id
    for item in user_plan["insert"]:
        cur = conn.execute(
            "INSERT INTO users (name, role, status, token_hash, token_prefix, token_status,"
            " token_reset_at, last_used_at, created_at, updated_at)"
            " VALUES (?, ?, ?, NULL, NULL, 'none', NULL, NULL, ?, ?)",
            (item["name"], item["role"], item["status"], item["createdAt"], item["updatedAt"]),
        )
        user_map[item["id"]] = int(cur.lastrowid)
    for row in user_plan["delete"]:
        conn.execute(
            "UPDATE users SET status = 'deleted', token_hash = NULL, token_prefix = NULL,"
            " token_status = 'none', token_reset_at = NULL, last_used_at = NULL, updated_at = ? WHERE id = ?",
            (now, row["id"]),
        )
    type_map: dict[int, int | None] = {
        key: value for key, value in plan["type_map"].items() if value is not None
    }
    type_plan = plan["type_plan"]
    for local_id, item in type_plan["update"]:
        creator = user_map.get(item["createdBy"], 0)
        conn.execute(
            "UPDATE task_types SET code = ?, name = ?, created_by = ?, created_at = ? WHERE id = ?",
            (item["code"], item["name"], int(creator or 0), item["createdAt"], local_id),
        )
        type_map[item["id"]] = local_id
    for item in type_plan["insert"]:
        creator = user_map.get(item["createdBy"], 0)
        cur = conn.execute(
            "INSERT INTO task_types (code, name, created_by, created_at) VALUES (?, ?, ?, ?)",
            (item["code"], item["name"], int(creator or 0), item["createdAt"]),
        )
        type_map[item["id"]] = int(cur.lastrowid)
    for row in type_plan["delete"]:
        conn.execute("DELETE FROM task_types WHERE id = ?", (row["id"],))

    task_plan = plan["task_plan"]
    local_task_by_code = plan["local_task_by_code"]
    task_id_map: dict[str, str | None] = {}
    if tasks_selected:
        existing_local_ids = {str(row["id"]) for row in local_task_by_code.values()}
        inserted_by_snapshot_id: dict[str, str] = {}
        for item in task_plan["insert"]:
            snapshot_task_id = str(item["id"])
            if snapshot_task_id not in existing_local_ids:
                local_task_id = snapshot_task_id
            else:
                local_task_id = generate_task_id(conn)
            conn.execute(
                "INSERT INTO tasks (id, code, name, status, rev, created_by, created_at,"
                " updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    local_task_id,
                    item["code"],
                    item["name"],
                    item["status"],
                    new_rev,
                    int(user_map.get(item["createdBy"], actor_id) or actor_id),
                    item["createdAt"],
                    int(user_map.get(item["updatedBy"], actor_id) or actor_id),
                    item["updatedAt"],
                ),
            )
            existing_local_ids.add(local_task_id)
            inserted_by_snapshot_id[snapshot_task_id] = local_task_id
        for item in data["tasks"]:
            sid = str(item["id"])
            if sid in inserted_by_snapshot_id:
                task_id_map[sid] = inserted_by_snapshot_id[sid]
            else:
                local = local_task_by_code.get(item["code"])
                task_id_map[sid] = str(local["id"]) if local is not None else None
        to_write = [
            (inserted_by_snapshot_id[str(item["id"])], item) for item in task_plan["insert"]
        ]
        to_write.extend(task_plan["update"])
        for local_id, item in to_write:
            parent_id = None
            if item.get("parentId") is not None:
                parent_id = task_id_map.get(str(item["parentId"]))
                if parent_id is None:
                    raise _invalid("快照任务父任务无法映射")
            values = _task_values(item, user_map, parent_id, new_rev)
            conn.execute(TASK_UPDATE_SQL, (*values, local_id))
        for row in task_plan["archive"]:
            batch = row.get("delete_batch") or str(uuid.uuid4())
            conn.execute(
                "UPDATE tasks SET deleted_at = ?, deleted_by = ?, delete_batch = ?,"
                " updated_by = ?, updated_at = ?, rev = ? WHERE id = ?",
                (now, actor_id, batch, actor_id, now, new_rev, row["id"]),
            )
    else:
        for item in data["tasks"]:
            sid = str(item["id"])
            local = local_task_by_code.get(item["code"])
            task_id_map[sid] = str(local["id"]) if local is not None else None

    audit_plan = plan["audit_plan"]
    if audit_plan["replace"]:
        conn.execute("DELETE FROM audit_log")
    for item in audit_plan["insert"]:
        actor_local = user_map.get(int(item["actorId"]), 0)
        entity_id = _map_audit_entity(item, task_id_map, type_map, user_map)
        changes = (
            json.dumps(item["changes"], ensure_ascii=False)
            if item.get("changes") is not None
            else None
        )
        if audit_plan["replace"]:
            conn.execute(
                "INSERT INTO audit_log (id, at, actor_id, actor_name, action, entity_type,"
                " entity_id, entity_label, changes, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    item["id"],
                    item["at"],
                    int(actor_local or 0),
                    item["actorName"],
                    item["action"],
                    item["entityType"],
                    entity_id,
                    item.get("entityLabel"),
                    changes,
                    item.get("note"),
                ),
            )
        else:
            conn.execute(
                "INSERT INTO audit_log (at, actor_id, actor_name, action, entity_type,"
                " entity_id, entity_label, changes, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    item["at"],
                    int(actor_local or 0),
                    item["actorName"],
                    item["action"],
                    item["entityType"],
                    entity_id,
                    item.get("entityLabel"),
                    changes,
                    item.get("note"),
                ),
            )

    current_root = conn.execute("SELECT value FROM meta WHERE key = 'root_seq'").fetchone()
    snapshot_root = int(data.get("meta", {}).get("rootSeq", 0) or 0)
    if current_root is not None and snapshot_root > int(current_root["value"]):
        conn.execute("UPDATE meta SET value = ? WHERE key = 'root_seq'", (snapshot_root,))


def _actor_active_after(conn: sqlite3.Connection, actor) -> bool:
    row = conn.execute("SELECT * FROM users WHERE id = ?", (int(actor["id"]),)).fetchone()
    if row is None:
        return False
    return row["status"] == "active" and row["token_hash"] is not None


def restore_snapshot(actor, body) -> dict:
    started_at = db.utc_now()
    started = time.monotonic()
    snapshot_for_error: dict | None = None
    mode = body.mode
    domains = list(body.domains)
    trigger = "gitlab" if body.commit_id else "upload"
    effective_for_error = sorted(set(domains)) if mode == "selective" else sorted(DOMAINS)
    with maintenance.exclusive():
        with backup_service.operation_lock():
            try:
                snapshot = validate_snapshot(body.snapshot)
                snapshot_for_error = snapshot
                conn = db.connect()
                try:
                    plan = _build_plan(conn, snapshot, mode, domains, actor)
                    safety_backup, _safety_operation = backup_service.create_safety_backup(actor)
                    result_summary = plan["summary"]
                    if plan["has_changes"]:
                        with db.write_tx(conn):
                            new_rev = db.bump_rev(conn)
                            _apply_plan(conn, snapshot, plan, actor, new_rev)
                            violations = conn.execute("PRAGMA foreign_key_check").fetchall()
                            if violations:
                                raise ApiError(500, "migration_failed", "恢复后数据完整性校验失败")
                    actor_active = _actor_active_after(conn, actor)
                    operation = backup_service.append_operation(
                        op_type="migration_restore",
                        trigger=trigger,
                        status="success",
                        started_at=started_at,
                        started_monotonic=started,
                        safety_backup_id=safety_backup["id"],
                        size_bytes=len(_canonical(snapshot).encode("utf-8")),
                        sha256=snapshot.get("checksum"),
                        user_version=snapshot.get("databaseVersion"),
                        actor_id=int(actor["id"]),
                        actor_name=actor_display_name(actor),
                        extra={
                            "mode": mode,
                            "domains": sorted(plan["effective"]),
                            "gitlabCommitId": body.commit_id,
                            "snapshotCreatedAt": snapshot.get("createdAt"),
                            "snapshotChecksum": snapshot.get("checksum"),
                            "summary": result_summary,
                            "actorActive": actor_active,
                        },
                    )
                    return {
                        "operation": operation,
                        "safetyBackup": safety_backup,
                        "result": {
                            "mode": mode,
                            "domains": sorted(plan["effective"]),
                            "summary": result_summary,
                            "actorActive": actor_active,
                            "warnings": plan["warnings"] if not actor_active else [],
                        },
                        "actorActive": actor_active,
                    }
                finally:
                    conn.close()
            except ApiError as exc:
                backup_service.append_operation(
                    op_type="migration_restore",
                    trigger=trigger,
                    status="failed",
                    started_at=started_at,
                    started_monotonic=started,
                    size_bytes=snapshot_for_error is not None
                    and len(_canonical(snapshot_for_error).encode("utf-8"))
                    or None,
                    sha256=snapshot_for_error.get("checksum") if snapshot_for_error else None,
                    user_version=snapshot_for_error.get("databaseVersion") if snapshot_for_error else None,
                    actor_id=int(actor["id"]),
                    actor_name=actor_display_name(actor),
                    error=exc.message,
                    extra={
                        "mode": mode,
                        "domains": effective_for_error,
                        "gitlabCommitId": body.commit_id,
                        "snapshotCreatedAt": snapshot_for_error.get("createdAt")
                        if snapshot_for_error
                        else None,
                    },
                )
                if exc.code in (
                    "invalid_snapshot",
                    "migration_incompatible",
                    "invalid_restore_selection",
                    "missing_snapshot_users",
                    "migration_failed",
                ):
                    raise
                raise ApiError(500, "migration_failed", "GitLab 数据恢复失败") from None
            except Exception:
                backup_service.append_operation(
                    op_type="migration_restore",
                    trigger=trigger,
                    status="failed",
                    started_at=started_at,
                    started_monotonic=started,
                    size_bytes=snapshot_for_error is not None
                    and len(_canonical(snapshot_for_error).encode("utf-8"))
                    or None,
                    sha256=snapshot_for_error.get("checksum") if snapshot_for_error else None,
                    user_version=snapshot_for_error.get("databaseVersion") if snapshot_for_error else None,
                    actor_id=int(actor["id"]),
                    actor_name=actor_display_name(actor),
                    error="GitLab 数据恢复失败",
                    extra={
                        "mode": mode,
                        "domains": effective_for_error,
                        "gitlabCommitId": body.commit_id,
                    },
                )
                raise ApiError(500, "migration_failed", "GitLab 数据恢复失败") from None
