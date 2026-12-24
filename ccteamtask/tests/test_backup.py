from __future__ import annotations

import os
import shutil
import sqlite3
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from app import backup_scheduler, config, maintenance
from app.services import backup_service

MONTH = datetime.now().strftime("%Y-%m")


def _create_task(client, user, code: str, name: str) -> dict:
    resp = client.post(
        "/api/v1/tasks",
        json={"code": code, "name": name},
        headers=user["headers"],
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _task_names(client, user) -> set[str]:
    resp = client.get("/api/v1/tasks", headers=user["headers"])
    assert resp.status_code == 200, resp.text
    return {item["name"] for item in resp.json()["tasks"]}


def _manual_backup(client, admin) -> dict:
    resp = client.post("/api/v1/admin/backups", headers=admin["headers"])
    assert resp.status_code == 201, resp.text
    return resp.json()


def _backup_root(tmp_path: Path) -> Path:
    return tmp_path / "backup"


def test_backup_api_permissions(client, task_admin, owner1):
    assert client.get("/api/v1/admin/backups").status_code == 401
    assert client.post("/api/v1/admin/backups").status_code == 401
    assert client.post("/api/v1/admin/backups/restore", json={"backup_id": "2026-12/x.db"}).status_code == 401
    assert client.get("/api/v1/admin/backups/operations").status_code == 401
    for user in (task_admin, owner1):
        for resp in (
            client.get("/api/v1/admin/backups", headers=user["headers"]),
            client.post("/api/v1/admin/backups", headers=user["headers"]),
            client.post(
                "/api/v1/admin/backups/restore",
                json={"backup_id": "2026-12/x.db"},
                headers=user["headers"],
            ),
            client.get("/api/v1/admin/backups/operations", headers=user["headers"]),
        ):
            assert resp.status_code == 403, resp.text
            assert resp.json()["error"]["code"] == "forbidden"


def test_manual_backup_list_and_operations(client, admin, task_admin, tmp_path):
    _create_task(client, task_admin, "SP-01", "备份任务")
    data = _manual_backup(client, admin)
    backup = data["backup"]
    operation = data["operation"]

    assert backup["id"].startswith(f"{MONTH}/ccteamtask-")
    assert backup["month"] == MONTH
    assert backup["sizeBytes"] > 0
    assert len(backup["sha256"]) == 64
    assert backup["userVersion"] == 4
    backup_path = _backup_root(tmp_path) / backup["id"]
    assert backup_path.is_file()

    conn = sqlite3.connect(str(backup_path))
    try:
        names = {row[0] for row in conn.execute("SELECT name FROM tasks").fetchall()}
    finally:
        conn.close()
    assert "备份任务" in names

    assert operation["type"] == "backup"
    assert operation["trigger"] == "manual"
    assert operation["status"] == "success"
    assert operation["actorId"] == admin["id"]
    assert operation["actorName"] == admin["name"]
    assert operation["backupId"] == backup["id"]
    assert operation["error"] is None

    listing = client.get("/api/v1/admin/backups", headers=admin["headers"])
    assert listing.status_code == 200
    payload = listing.json()
    assert payload["backups"][0]["id"] == backup["id"]
    assert payload["backups"][0]["sha256"] == backup["sha256"]
    assert payload["schedule"] == {
        "enabled": False,
        "time": "04:00",
        "nextRunAt": None,
        "retentionDays": 30,
    }

    logs = client.get("/api/v1/admin/backups/operations", headers=admin["headers"])
    assert logs.status_code == 200
    operations = logs.json()["operations"]
    assert operations[0]["id"] == operation["id"]
    assert operations[0]["durationMs"] >= 0


def test_restore_reverts_data_and_keeps_history(client, admin, task_admin, tmp_path):
    _create_task(client, task_admin, "SP-01", "恢复前任务")
    backup = _manual_backup(client, admin)["backup"]
    _create_task(client, task_admin, "SP-02", "恢复后新增任务")
    assert _task_names(client, admin) == {"恢复前任务", "恢复后新增任务"}

    resp = client.post(
        "/api/v1/admin/backups/restore",
        json={"backup_id": backup["id"]},
        headers=admin["headers"],
    )
    assert resp.status_code == 200, resp.text
    result = resp.json()
    assert result["operation"]["type"] == "restore"
    assert result["operation"]["status"] == "success"
    assert result["operation"]["backupId"] == backup["id"]
    assert result["operation"]["safetyBackupId"] == result["safetyBackup"]["id"]
    assert result["safetyBackup"]["trigger"] == "pre_restore"
    assert (_backup_root(tmp_path) / result["safetyBackup"]["id"]).is_file()
    assert _task_names(client, admin) == {"恢复前任务"}

    operations = client.get(
        "/api/v1/admin/backups/operations", headers=admin["headers"]
    ).json()["operations"]
    triggers = [item["trigger"] for item in operations]
    assert triggers[:3] == ["manual", "pre_restore", "manual"]
    assert operations[0]["backupId"] == backup["id"]
    assert operations[0]["safetyBackupId"] == result["safetyBackup"]["id"]
    assert not list((tmp_path / "backup").rglob("*.tmp"))


def test_restore_rejects_invalid_and_incompatible_backups(client, admin, task_admin, tmp_path):
    _create_task(client, task_admin, "SP-01", "保留任务")
    backup = _manual_backup(client, admin)["backup"]
    month_dir = _backup_root(tmp_path) / MONTH

    missing = client.post(
        "/api/v1/admin/backups/restore",
        json={"backup_id": f"{MONTH}/missing.db"},
        headers=admin["headers"],
    )
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "backup_not_found"

    for bad_id in (
        f"{MONTH}/../../test.db",
        f"{MONTH}\\ccteamtask.db",
        f"{MONTH}/operations.jsonl",
    ):
        resp = client.post(
            "/api/v1/admin/backups/restore",
            json={"backup_id": bad_id},
            headers=admin["headers"],
        )
        assert resp.status_code in (404, 422), resp.text

    corrupt_path = month_dir / "corrupt.db"
    corrupt_path.write_bytes(b"not a sqlite database")
    corrupt = client.post(
        "/api/v1/admin/backups/restore",
        json={"backup_id": f"{MONTH}/corrupt.db"},
        headers=admin["headers"],
    )
    assert corrupt.status_code == 422
    assert corrupt.json()["error"]["code"] == "invalid_backup"

    empty_path = month_dir / "empty-schema.db"
    conn = sqlite3.connect(str(empty_path))
    try:
        conn.execute("CREATE TABLE meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL)")
        conn.execute("PRAGMA user_version = 3")
        conn.commit()
    finally:
        conn.close()
    empty = client.post(
        "/api/v1/admin/backups/restore",
        json={"backup_id": f"{MONTH}/empty-schema.db"},
        headers=admin["headers"],
    )
    assert empty.status_code == 422
    assert empty.json()["error"]["code"] == "invalid_backup"

    future_path = month_dir / "future.db"
    shutil.copyfile(_backup_root(tmp_path) / backup["id"], future_path)
    conn = sqlite3.connect(str(future_path))
    try:
        conn.execute("PRAGMA user_version = 999")
        conn.commit()
    finally:
        conn.close()
    future = client.post(
        "/api/v1/admin/backups/restore",
        json={"backup_id": f"{MONTH}/future.db"},
        headers=admin["headers"],
    )
    assert future.status_code == 409
    assert future.json()["error"]["code"] == "backup_incompatible"

    assert _task_names(client, admin) == {"保留任务"}
    assert client.get("/api/v1/me", headers=admin["headers"]).status_code == 200


def test_restore_migrates_older_backup(client, admin, tmp_path):
    from app import auth

    old_path = _backup_root(tmp_path) / MONTH / "old-v1.db"
    old_path.parent.mkdir(parents=True, exist_ok=True)
    now = "2026-12-22T00:00:00Z"
    conn = sqlite3.connect(str(old_path))
    try:
        conn.executescript(
            (Path(__file__).resolve().parent.parent / "app" / "migrations" / "001_init.sql").read_text(
                encoding="utf-8"
            )
        )
        conn.execute("PRAGMA user_version = 1")
        conn.execute(
            "INSERT INTO users (id, name, role, status, token_hash, token_prefix, token_status,"
            " created_at, updated_at) VALUES (?, ?, 'system_admin', 'active', ?, ?, 'active', ?, ?)",
            (
                admin["id"],
                admin["name"],
                auth.hash_token(admin["token"]),
                auth.token_prefix(admin["token"]),
                now,
                now,
            ),
        )
        conn.execute(
            "INSERT INTO tasks (id, code, parent_id, name, status, owner_id, rev, created_by,"
            " created_at, updated_by, updated_at)"
            " VALUES (1, '1', NULL, '旧版本任务', '待启动', ?, 1, ?, ?, ?, ?)",
            (admin["id"], admin["id"], now, admin["id"], now),
        )
        conn.execute("UPDATE meta SET value = 1 WHERE key = 'rev'")
        conn.commit()
    finally:
        conn.close()

    resp = client.post(
        "/api/v1/admin/backups/restore",
        json={"backup_id": f"{MONTH}/old-v1.db"},
        headers=admin["headers"],
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["backup"]["userVersion"] == 1
    assert _task_names(client, admin) == {"旧版本任务"}
    task_types = client.get("/api/v1/task-types", headers=admin["headers"])
    assert task_types.status_code == 200
    assert len(task_types.json()["taskTypes"]) >= 11


def test_backup_failure_is_recorded(client, admin, monkeypatch):
    def fail(*_args, **_kwargs):
        raise backup_service.BackupError("模拟备份失败")

    monkeypatch.setattr(backup_service, "_write_backup_file", fail)
    resp = client.post("/api/v1/admin/backups", headers=admin["headers"])
    assert resp.status_code == 500
    assert resp.json()["error"]["code"] == "backup_failed"

    operations = client.get(
        "/api/v1/admin/backups/operations", headers=admin["headers"]
    ).json()["operations"]
    assert operations[0]["type"] == "backup"
    assert operations[0]["status"] == "failed"
    assert operations[0]["error"] == "模拟备份失败"


def test_schedule_helpers_auto_backup_and_config(client, monkeypatch, tmp_path):
    tz = timezone(timedelta(hours=8))
    before = datetime(2026, 12, 24, 3, 59, 59, tzinfo=tz)
    assert backup_scheduler.next_run_at(before, (4, 0)) == datetime(2026, 12, 24, 4, 0, tzinfo=tz)
    after = datetime(2026, 12, 24, 4, 0, tzinfo=tz)
    assert backup_scheduler.next_run_at(after, (4, 0)) == datetime(2026, 12, 25, 4, 0, tzinfo=tz)

    backup_service.run_auto_backup()
    operations = backup_service.list_operations()
    assert operations[0]["trigger"] == "auto"
    assert operations[0]["actorId"] is None
    assert operations[0]["actorName"] == "system"
    assert operations[0]["status"] == "success"

    for key in ("BACKUP_ENABLED", "BACKUP_TIME", "BACKUP_DIR", "BACKUP_RETENTION_DAYS", "DB_PATH"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("DB_PATH", str(tmp_path / "data" / "x.db"))
    assert config.backup_enabled() is True
    assert config.backup_time() == (4, 0)
    assert config.backup_dir() == tmp_path / "data" / "backup"
    assert config.backup_retention_days() == 30

    monkeypatch.setenv("BACKUP_ENABLED", "false")
    monkeypatch.setenv("BACKUP_TIME", "05:30")
    monkeypatch.setenv("BACKUP_DIR", str(tmp_path / "custom-backup"))
    monkeypatch.setenv("BACKUP_RETENTION_DAYS", "7")
    assert config.backup_enabled() is False
    assert config.backup_time() == (5, 30)
    assert config.backup_dir() == tmp_path / "custom-backup"
    assert config.backup_retention_days() == 7
    assert backup_scheduler.schedule_info() == {
        "enabled": False,
        "time": "05:30",
        "nextRunAt": None,
        "retentionDays": 7,
    }

    monkeypatch.setenv("BACKUP_TIME", "25:00")
    try:
        config.backup_time()
    except ValueError:
        pass
    else:
        raise AssertionError("非法 BACKUP_TIME 应报错")

    monkeypatch.setenv("BACKUP_ENABLED", "maybe")
    try:
        config.backup_enabled()
    except ValueError:
        pass
    else:
        raise AssertionError("非法 BACKUP_ENABLED 应报错")

    monkeypatch.setenv("BACKUP_RETENTION_DAYS", "-1")
    try:
        config.backup_retention_days()
    except ValueError:
        pass
    else:
        raise AssertionError("非法 BACKUP_RETENTION_DAYS 应报错")


def test_cleanup_removes_expired_backups_after_backup(client, admin, task_admin, monkeypatch, tmp_path):
    monkeypatch.setenv("BACKUP_RETENTION_DAYS", "30")
    _create_task(client, task_admin, "SP-01", "保留任务")
    first = _manual_backup(client, admin)
    second = _manual_backup(client, admin)
    root = _backup_root(tmp_path)
    old_timestamp = time.time() - 31 * 86400
    for backup in (first["backup"], second["backup"]):
        os.utime(root / backup["id"], (old_timestamp, old_timestamp))

    old_dir = root / "2020-01"
    old_dir.mkdir(parents=True, exist_ok=True)
    external = old_dir / "external.db"
    external.write_bytes(b"old backup")
    os.utime(external, (old_timestamp, old_timestamp))

    auto = backup_service.run_auto_backup()
    removed = set(auto["operation"]["removedBackups"])
    assert removed == {
        first["backup"]["id"],
        second["backup"]["id"],
        "2020-01/external.db",
    }
    assert not (root / first["backup"]["id"]).exists()
    assert not (root / second["backup"]["id"]).exists()
    assert not external.exists()
    assert not old_dir.exists()
    assert (root / auto["backup"]["id"]).is_file()

    listing = client.get("/api/v1/admin/backups", headers=admin["headers"]).json()["backups"]
    assert [item["id"] for item in listing] == [auto["backup"]["id"]]
    operations = client.get(
        "/api/v1/admin/backups/operations", headers=admin["headers"]
    ).json()["operations"]
    assert set(operations[0]["removedBackups"]) == removed


def test_cleanup_disabled_when_retention_days_zero(client, admin, monkeypatch, tmp_path):
    monkeypatch.setenv("BACKUP_RETENTION_DAYS", "0")
    first = _manual_backup(client, admin)
    old_timestamp = time.time() - 365 * 86400
    os.utime(_backup_root(tmp_path) / first["backup"]["id"], (old_timestamp, old_timestamp))
    second = _manual_backup(client, admin)
    assert second["operation"]["removedBackups"] == []
    assert (_backup_root(tmp_path) / first["backup"]["id"]).is_file()
    assert (_backup_root(tmp_path) / second["backup"]["id"]).is_file()


def test_upload_offline_backup_and_restore(client, admin, task_admin, owner1, tmp_path):
    assert client.post(
        "/api/v1/admin/backups/upload",
        files={"file": ("x.db", b"x", "application/octet-stream")},
    ).status_code == 401
    for user in (task_admin, owner1):
        resp = client.post(
            "/api/v1/admin/backups/upload",
            files={"file": ("x.db", b"x", "application/octet-stream")},
            headers=user["headers"],
        )
        assert resp.status_code == 403, resp.text
        assert resp.json()["error"]["code"] == "forbidden"

    _create_task(client, task_admin, "SP-01", "上传前任务")
    source = _manual_backup(client, admin)["backup"]
    raw = (_backup_root(tmp_path) / source["id"]).read_bytes()
    _create_task(client, task_admin, "SP-02", "上传后任务")

    resp = client.post(
        "/api/v1/admin/backups/upload",
        files={"file": ("offline.db", raw, "application/octet-stream")},
        headers=admin["headers"],
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    backup = data["backup"]
    operation = data["operation"]
    assert backup["id"].startswith(f"{MONTH}/upload-")
    assert backup["trigger"] == "upload"
    assert backup["userVersion"] == 4
    assert backup["sha256"] == source["sha256"]
    assert (_backup_root(tmp_path) / backup["id"]).is_file()
    assert operation["type"] == "backup"
    assert operation["trigger"] == "upload"
    assert operation["status"] == "success"
    assert operation["backupId"] == backup["id"]
    assert operation["actorId"] == admin["id"]

    listing = client.get("/api/v1/admin/backups", headers=admin["headers"]).json()["backups"]
    uploaded = next(item for item in listing if item["id"] == backup["id"])
    assert uploaded["trigger"] == "upload"
    assert uploaded["sha256"] == source["sha256"]

    restored = client.post(
        "/api/v1/admin/backups/restore",
        json={"backup_id": backup["id"]},
        headers=admin["headers"],
    )
    assert restored.status_code == 200, restored.text
    assert _task_names(client, admin) == {"上传前任务"}


def test_upload_offline_backup_rejects_invalid_and_oversized(client, admin, monkeypatch, tmp_path):
    source = _manual_backup(client, admin)["backup"]
    source_path = _backup_root(tmp_path) / source["id"]
    raw = source_path.read_bytes()

    def upload(content: bytes):
        return client.post(
            "/api/v1/admin/backups/upload",
            files={"file": ("offline.db", content, "application/octet-stream")},
            headers=admin["headers"],
        )

    empty = upload(b"")
    assert empty.status_code == 422
    assert empty.json()["error"]["code"] == "invalid_backup"

    corrupt = upload(b"not a sqlite database")
    assert corrupt.status_code == 422
    assert corrupt.json()["error"]["code"] == "invalid_backup"

    future_path = tmp_path / "future.db"
    shutil.copyfile(source_path, future_path)
    conn = sqlite3.connect(str(future_path))
    try:
        conn.execute("PRAGMA user_version = 999")
        conn.commit()
    finally:
        conn.close()
    future = upload(future_path.read_bytes())
    assert future.status_code == 409
    assert future.json()["error"]["code"] == "backup_incompatible"

    monkeypatch.setattr(backup_service, "MAX_UPLOAD_BYTES", 10)
    oversized = upload(raw)
    assert oversized.status_code == 413
    assert oversized.json()["error"]["code"] == "backup_too_large"

    month_dir = _backup_root(tmp_path) / MONTH
    assert not list(month_dir.glob("upload-*.db"))
    assert not list(_backup_root(tmp_path).rglob("*.tmp"))
    operations = client.get(
        "/api/v1/admin/backups/operations", headers=admin["headers"]
    ).json()["operations"]
    failed_uploads = [item for item in operations if item["trigger"] == "upload" and item["status"] == "failed"]
    assert len(failed_uploads) == 4
    assert all(item["error"] for item in failed_uploads)


def test_maintenance_gate_waits_for_exclusive():
    order: list[str] = []
    active_entered = threading.Event()
    release_active = threading.Event()
    new_shared_entered = threading.Event()

    def existing_shared():
        with maintenance.shared():
            order.append("existing-in")
            active_entered.set()
            release_active.wait(2)
            order.append("existing-out")

    def exclusive_worker():
        with maintenance.exclusive():
            order.append("exclusive-in")
            time.sleep(0.02)
            order.append("exclusive-out")

    def waiting_shared():
        with maintenance.shared():
            new_shared_entered.set()

    first = threading.Thread(target=existing_shared)
    first.start()
    assert active_entered.wait(1)
    second = threading.Thread(target=exclusive_worker)
    second.start()
    try:
        deadline = time.time() + 1
        while not maintenance._maintenance and time.time() < deadline:
            time.sleep(0.005)
        assert maintenance._maintenance is True
        third = threading.Thread(target=waiting_shared)
        third.start()
        time.sleep(0.05)
        assert not new_shared_entered.is_set()
        release_active.set()
        first.join(1)
        second.join(1)
        third.join(1)
        assert order == ["existing-in", "existing-out", "exclusive-in", "exclusive-out"]
        assert new_shared_entered.is_set()
    finally:
        release_active.set()
