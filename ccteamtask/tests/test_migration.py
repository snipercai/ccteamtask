from __future__ import annotations

import hashlib
import sqlite3

from app.services import migration_service


def _export(client, admin) -> dict:
    resp = client.get("/api/v1/admin/migrations/export", headers=admin["headers"])
    assert resp.status_code == 200, resp.text
    return resp.json()["snapshot"]


def _create_task(client, user, code: str, name: str, owner_id: int | None = None) -> dict:
    payload = {"code": code, "name": name}
    if owner_id is not None:
        payload["owner_id"] = owner_id
    resp = client.post("/api/v1/tasks", json=payload, headers=user["headers"])
    assert resp.status_code == 201, resp.text
    return resp.json()


def _task_names(client, user) -> set[str]:
    resp = client.get("/api/v1/tasks", params={"since": 0}, headers=user["headers"])
    assert resp.status_code == 200, resp.text
    return {item["name"] for item in resp.json()["tasks"]}


def _preview(client, user, snapshot, mode, domains=None):
    return client.post(
        "/api/v1/admin/migrations/preview",
        json={"snapshot": snapshot, "mode": mode, "domains": domains or []},
        headers=user["headers"],
    )


def _restore(client, user, snapshot, mode, domains=None, commit_id=None):
    body = {"snapshot": snapshot, "mode": mode, "domains": domains or []}
    if commit_id:
        body["commit_id"] = commit_id
    return client.post(
        "/api/v1/admin/migrations/restore",
        json=body,
        headers=user["headers"],
    )


def test_migration_api_permissions(client, task_admin, owner1):
    assert client.get("/api/v1/admin/migrations/export").status_code == 401
    assert client.post("/api/v1/admin/migrations/preview", json={}).status_code == 401
    assert client.post("/api/v1/admin/migrations/restore", json={}).status_code == 401
    for user in (task_admin, owner1):
        resp = client.get("/api/v1/admin/migrations/export", headers=user["headers"])
        assert resp.status_code == 403, resp.text
        assert resp.json()["error"]["code"] == "forbidden"
        snapshot = {
            "schema": "ccteamtask-team-snapshot",
            "version": 1,
            "data": {},
        }
        assert _preview(client, user, snapshot, "overwrite").status_code == 403
        assert _restore(client, user, snapshot, "overwrite").status_code == 403


def test_export_snapshot_excludes_tokens(client, admin, task_admin, owner1):
    task = _create_task(client, task_admin, "SP-01", "导出任务", owner_id=owner1["id"])
    client.patch(
        f"/api/v1/tasks/{task['id']}",
        json={"base_rev": task["rev"], "name": "导出任务已修改"},
        headers=task_admin["headers"],
    )
    snapshot = _export(client, admin)

    assert snapshot["schema"] == "ccteamtask-team-snapshot"
    assert snapshot["version"] == 1
    assert snapshot["databaseVersion"] >= 3
    assert snapshot["counts"]["users"] == len(snapshot["data"]["users"])
    assert snapshot["counts"]["tasks"] == len(snapshot["data"]["tasks"])
    assert snapshot["counts"]["auditLogs"] == len(snapshot["data"]["auditLogs"])
    assert migration_service._checksum(snapshot["data"]) == snapshot["checksum"]
    assert snapshot["createdBy"] == {"id": admin["id"], "name": admin["name"]}

    raw = str(snapshot)
    assert admin["token"] not in raw
    assert "tokenHash" not in raw
    assert "token_hash" not in raw
    assert "tokenPrefix" not in raw
    assert "token_status" not in raw
    for user in snapshot["data"]["users"]:
        assert set(user.keys()) == {"id", "name", "role", "status", "createdAt", "updatedAt"}

    task_row = next(item for item in snapshot["data"]["tasks"] if item["code"] == "SP-01")
    assert task_row["name"] == "导出任务已修改"
    assert task_row["ownerId"] == owner1["id"]


def test_overwrite_restore_rolls_back_tasks_users_audit_and_rev(client, admin, task_admin, owner1, tmp_path):
    original_task = _create_task(client, task_admin, "SP-01", "快照任务", owner_id=owner1["id"])
    snapshot = _export(client, admin)
    snapshot_rev = snapshot["data"]["meta"]["rev"]

    # 快照后修改任务并新增任务、用户
    client.patch(
        f"/api/v1/tasks/{original_task['id']}",
        json={"base_rev": original_task["rev"], "name": "快照后修改"},
        headers=task_admin["headers"],
    )
    extra_task = _create_task(client, task_admin, "SP-02", "快照后新增任务")
    resp = client.post(
        "/api/v1/admin/users",
        json={"name": "extra_user", "role": "task_owner"},
        headers=admin["headers"],
    )
    assert resp.status_code == 201, resp.text
    before_restore = client.get("/api/v1/tasks", params={"since": 0}, headers=admin["headers"]).json()["rev"]

    resp = _restore(client, admin, snapshot, "overwrite", commit_id="abc123")
    assert resp.status_code == 200, resp.text
    payload = resp.json()
    assert payload["actorActive"] is True
    assert payload["operation"]["type"] == "migration_restore"
    assert payload["operation"]["trigger"] == "gitlab"
    assert payload["operation"]["status"] == "success"
    assert payload["operation"]["gitlabCommitId"] == "abc123"
    assert payload["operation"]["mode"] == "overwrite"
    assert payload["safetyBackup"]["trigger"] == "pre_restore"
    assert payload["result"]["summary"]["tasks"]["update"] == 1
    assert payload["result"]["summary"]["tasks"]["archive"] == 1
    assert payload["result"]["summary"]["users"]["delete"] == 1

    # 同名管理员 Token 保留，可继续访问
    assert client.get("/api/v1/me", headers=admin["headers"]).status_code == 200
    assert _task_names(client, admin) == {"快照任务"}

    # 快照外任务归档墓碑，快照外用户软删除
    tasks_after = client.get("/api/v1/tasks", params={"since": 0}, headers=admin["headers"]).json()
    assert tasks_after["rev"] > before_restore
    assert tasks_after["rev"] > snapshot_rev
    assert all(item["rev"] == tasks_after["rev"] for item in tasks_after["tasks"])

    # 客户端从旧 rev 增量同步可拿到恢复任务与归档墓碑
    incremental = client.get(
        "/api/v1/tasks",
        params={"since": before_restore},
        headers=admin["headers"],
    ).json()
    inc_by_id = {item["id"]: item for item in incremental["tasks"]}
    assert original_task["id"] in inc_by_id
    assert inc_by_id[original_task["id"]]["rev"] == tasks_after["rev"]
    assert extra_task["id"] in inc_by_id
    assert inc_by_id[extra_task["id"]]["deletedAt"] is not None

    archive = client.get("/api/v1/archive", headers=admin["headers"]).json()["tasks"]
    assert any(item["id"] == extra_task["id"] for item in archive)

    users = client.get("/api/v1/users", headers=admin["headers"]).json()["users"]
    extra_user = next(item for item in users if item["name"] == "extra_user")
    assert extra_user["status"] == "deleted"
    assert extra_user["tokenStatus"] == "none"

    # 安全备份与操作记录
    backups = client.get("/api/v1/admin/backups", headers=admin["headers"]).json()["backups"]
    assert any(item["id"] == payload["safetyBackup"]["id"] for item in backups)
    operations = client.get("/api/v1/admin/backups/operations", headers=admin["headers"]).json()["operations"]
    assert operations[0]["type"] == "migration_restore"
    assert operations[0]["status"] == "success"
    assert operations[0]["safetyBackupId"] == payload["safetyBackup"]["id"]


def test_overwrite_restore_preserves_task_tree(client, admin, task_admin):
    root = _create_task(client, task_admin, "SP-01", "根任务")
    resp = client.post(
        "/api/v1/tasks",
        json={"code": "SP-01-01", "name": "子任务", "parent_id": root["id"]},
        headers=task_admin["headers"],
    )
    assert resp.status_code == 201, resp.text
    child = resp.json()
    snapshot = _export(client, admin)

    client.patch(
        f"/api/v1/tasks/{child['id']}",
        json={"base_rev": child["rev"], "name": "修改后的子任务"},
        headers=task_admin["headers"],
    )
    resp = _restore(client, admin, snapshot, "overwrite")
    assert resp.status_code == 200, resp.text
    operations = client.get("/api/v1/admin/backups/operations", headers=admin["headers"]).json()["operations"]
    assert operations[0]["type"] == "migration_restore"
    assert operations[0]["trigger"] == "upload"
    assert operations[0]["gitlabCommitId"] is None
    tasks = client.get("/api/v1/tasks", params={"since": 0}, headers=admin["headers"]).json()["tasks"]
    by_code = {item["code"]: item for item in tasks}
    assert by_code["SP-01"]["parentId"] is None
    assert by_code["SP-01-01"]["name"] == "子任务"
    assert by_code["SP-01-01"]["parentId"] == root["id"]


def test_selective_overwrite_tasks_only_keeps_audit_and_rejects_missing_users(
    client, admin, task_admin, owner1
):
    task = _create_task(client, task_admin, "SP-01", "原始任务", owner_id=owner1["id"])
    snapshot = _export(client, admin)
    client.patch(
        f"/api/v1/tasks/{task['id']}",
        json={"base_rev": task["rev"], "name": "修改后任务"},
        headers=task_admin["headers"],
    )
    audit_before = client.get(
        "/api/v1/admin/audit",
        params={"entity_type": "task", "limit": 1000},
        headers=admin["headers"],
    ).json()["audit"]

    # 本机重命名负责人，使快照用户缺失
    resp = client.patch(
        f"/api/v1/admin/users/{owner1['id']}",
        json={"name": "owner1_renamed"},
        headers=admin["headers"],
    )
    assert resp.status_code == 200, resp.text
    missing_resp = _restore(client, admin, snapshot, "selective", ["tasks"])
    assert missing_resp.status_code == 422, missing_resp.text
    body = missing_resp.json()
    assert body["error"]["code"] == "missing_snapshot_users"
    assert body["missingUsers"] == ["owner1"]
    assert _task_names(client, admin) == {"修改后任务"}

    # 改回负责人后仅覆盖任务域，审计保持不变
    client.patch(
        f"/api/v1/admin/users/{owner1['id']}",
        json={"name": owner1["name"]},
        headers=admin["headers"],
    )
    resp = _restore(client, admin, snapshot, "selective", ["tasks"])
    assert resp.status_code == 200, resp.text
    assert _task_names(client, admin) == {"原始任务"}
    audit_after = client.get(
        "/api/v1/admin/audit",
        params={"entity_type": "task", "limit": 1000},
        headers=admin["headers"],
    ).json()["audit"]
    assert len(audit_after) == len(audit_before)


def test_selective_users_only_rejects_deleting_active_task_owner(client, admin, task_admin):
    snapshot = _export(client, admin)
    resp = client.post(
        "/api/v1/admin/users",
        json={"name": "owner_extra", "role": "task_owner"},
        headers=admin["headers"],
    )
    assert resp.status_code == 201, resp.text
    owner_id = resp.json()["user"]["id"]
    _create_task(client, task_admin, "SP-01", "外部负责人任务", owner_id=owner_id)

    resp = _restore(client, admin, snapshot, "selective", ["users"])
    assert resp.status_code == 422, resp.text
    assert resp.json()["error"]["code"] == "invalid_restore_selection"
    users = client.get("/api/v1/users", headers=admin["headers"]).json()["users"]
    assert any(item["id"] == owner_id and item["status"] == "active" for item in users)


def test_merge_import_skips_existing_and_appends_missing_audit(client, admin, task_admin, tmp_path):
    task = _create_task(client, task_admin, "SP-01", "合并任务")
    snapshot = _export(client, admin)

    # 修改本机任务：合并时已存在任务应跳过，保留本机修改
    client.patch(
        f"/api/v1/tasks/{task['id']}",
        json={"base_rev": task["rev"], "name": "本机已修改"},
        headers=task_admin["headers"],
    )
    # 删除一个未被任务引用的任务类型，合并时应补回
    resp = client.delete("/api/v1/task-types/GA", headers=admin["headers"])
    assert resp.status_code == 200, resp.text

    # 清空本机审计，合并时应去重追加快照审计
    db_file = tmp_path / "test.db"
    conn = sqlite3.connect(str(db_file))
    try:
        conn.execute("DELETE FROM audit_log")
        conn.commit()
    finally:
        conn.close()

    resp = _restore(client, admin, snapshot, "merge")
    assert resp.status_code == 200, resp.text
    payload = resp.json()
    assert payload["result"]["summary"]["tasks"]["skip"] >= 1
    assert payload["result"]["summary"]["taskTypes"]["insert"] >= 1
    assert payload["result"]["summary"]["auditLogs"]["insert"] > 0
    assert _task_names(client, admin) == {"本机已修改"}
    types = client.get("/api/v1/task-types", headers=admin["headers"]).json()["taskTypes"]
    assert any(item["code"] == "GA" for item in types)
    audit_first = client.get(
        "/api/v1/admin/audit",
        params={"entity_type": "task", "limit": 1000},
        headers=admin["headers"],
    ).json()["audit"]
    assert len(audit_first) > 0

    # 重复合并应幂等，不再追加重复审计
    resp = _restore(client, admin, snapshot, "merge")
    assert resp.status_code == 200, resp.text
    payload = resp.json()
    assert payload["result"]["summary"]["auditLogs"]["insert"] == 0
    assert payload["result"]["summary"]["tasks"]["skip"] >= 1
    audit_second = client.get(
        "/api/v1/admin/audit",
        params={"entity_type": "task", "limit": 1000},
        headers=admin["headers"],
    ).json()["audit"]
    assert len(audit_second) == len(audit_first)


def test_snapshot_validation_errors_leave_db_unchanged(client, admin, task_admin):
    _create_task(client, task_admin, "SP-01", "校验任务")
    snapshot = _export(client, admin)

    tampered = {**snapshot, "checksum": "0" * 64}
    resp = _restore(client, admin, tampered, "overwrite")
    assert resp.status_code == 422, resp.text
    assert resp.json()["error"]["code"] == "invalid_snapshot"
    assert _task_names(client, admin) == {"校验任务"}

    incompatible = {**snapshot, "version": 99}
    resp = _restore(client, admin, incompatible, "overwrite")
    assert resp.status_code == 409, resp.text
    assert resp.json()["error"]["code"] == "migration_incompatible"

    # 含 Token 字段的快照即使重算校验和也应拒绝
    with_token = snapshot.copy()
    data = {**snapshot["data"], "users": [dict(u) for u in snapshot["data"]["users"]]}
    data["users"][0]["tokenHash"] = "leak"
    with_token = {**snapshot, "data": data, "checksum": migration_service._checksum(data)}
    resp = _restore(client, admin, with_token, "overwrite")
    assert resp.status_code == 422, resp.text
    assert resp.json()["error"]["code"] == "invalid_snapshot"

    # 无启用系统管理员应拒绝
    no_admin_data = {**snapshot["data"], "users": [dict(u) for u in snapshot["data"]["users"]]}
    for item in no_admin_data["users"]:
        if item["role"] == "system_admin" and item["status"] == "active":
            item["status"] = "disabled"
    no_admin = {**snapshot, "data": no_admin_data, "checksum": migration_service._checksum(no_admin_data)}
    resp = _restore(client, admin, no_admin, "overwrite")
    assert resp.status_code == 422, resp.text
    assert resp.json()["error"]["code"] == "invalid_snapshot"

    # 非法选择
    resp = _restore(client, admin, snapshot, "selective", [])
    assert resp.status_code == 422, resp.text
    assert resp.json()["error"]["code"] == "invalid_restore_selection"
    assert _task_names(client, admin) == {"校验任务"}


def _js_roundtrip(value):
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, list):
        return [_js_roundtrip(item) for item in value]
    if isinstance(value, dict):
        return {key: _js_roundtrip(item) for key, item in value.items()}
    return value


def test_checksum_tolerates_browser_number_roundtrip_and_legacy_snapshot(client, admin, task_admin):
    resp = client.post(
        "/api/v1/tasks",
        json={"code": "SP-01", "name": "工时任务", "workload": 5},
        headers=task_admin["headers"],
    )
    assert resp.status_code == 201, resp.text
    snapshot = _export(client, admin)
    task = next(item for item in snapshot["data"]["tasks"] if item["code"] == "SP-01")
    assert task["workload"] == 5.0
    assert any(
        isinstance(item.get("changes"), dict) and "workload" in item["changes"]
        for item in snapshot["data"]["auditLogs"]
    )

    # 新导出快照经浏览器 JSON 往返（5.0 -> 5）后仍通过校验
    roundtripped = {**snapshot, "data": _js_roundtrip(snapshot["data"])}
    preview = _preview(client, admin, roundtripped, "overwrite")
    assert preview.status_code == 200, preview.text

    # 旧版快照按旧算法（含浮点）计算校验和，经浏览器往返后仍兼容
    legacy_checksum = hashlib.sha256(
        migration_service._legacy_canonical(snapshot["data"]).encode("utf-8")
    ).hexdigest()
    legacy = {**roundtripped, "checksum": legacy_checksum}
    legacy_preview = _preview(client, admin, legacy, "overwrite")
    assert legacy_preview.status_code == 200, legacy_preview.text

    # 修改工时后两种校验和都不匹配
    tampered_data = _js_roundtrip(snapshot["data"])
    for item in tampered_data["tasks"]:
        if item["code"] == "SP-01":
            item["workload"] = 6
    tampered = {**snapshot, "data": tampered_data}
    assert _preview(client, admin, tampered, "overwrite").status_code == 422


def test_preview_reports_actor_inactive_warning(client, admin, task_admin, owner1):
    _create_task(client, task_admin, "SP-01", "预览任务", owner_id=owner1["id"])
    snapshot = _export(client, admin)
    resp = client.post(
        "/api/v1/admin/users",
        json={"name": "admin2", "role": "system_admin"},
        headers=admin["headers"],
    )
    assert resp.status_code == 201, resp.text
    admin2 = {"headers": {"Authorization": f"Bearer {resp.json()['token']}"}}

    preview = _preview(client, admin2, snapshot, "overwrite")
    assert preview.status_code == 200, preview.text
    payload = preview.json()
    assert payload["valid"] is True
    assert payload["actorActive"] is False
    assert payload["warnings"]

    restored = _restore(client, admin2, snapshot, "overwrite")
    assert restored.status_code == 200, restored.text
    assert restored.json()["actorActive"] is False
    # admin2 不在快照中，Token 已失效
    assert client.get("/api/v1/me", headers=admin2["headers"]).status_code == 401
    # 原管理员同名保留 Token，仍可访问
    assert client.get("/api/v1/me", headers=admin["headers"]).status_code == 200
