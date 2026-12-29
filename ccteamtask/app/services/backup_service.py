"""数据库在线备份、恢复与操作记录。"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import sqlite3
import threading
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

from .. import config, db, maintenance
from ..display import SYSTEM_ADMIN_DISPLAY_NAME, actor_display_name
from ..errors import ApiError

OPERATIONS_FILE = "operations.jsonl"
MONTH_PATTERN = re.compile(r"^\d{4}-\d{2}$")
MAX_UPLOAD_BYTES = 512 * 1024 * 1024
_operation_lock = threading.Lock()


class BackupError(Exception):
    """内部错误：message 为可记录、可返回给管理员的安全摘要。"""


@contextmanager
def operation_lock():
    """与手工/自动备份及整库恢复串行执行。"""
    with _operation_lock:
        yield


def _root() -> Path:
    return config.backup_dir().resolve()


def _utc_from_timestamp(timestamp: float) -> str:
    return (
        datetime.fromtimestamp(timestamp, tz=timezone.utc)
        .isoformat(timespec="seconds")
        .replace("+00:00", "Z")
    )


def _chmod(path: Path, mode: int) -> None:
    try:
        os.chmod(path, mode)
    except OSError:
        pass


def _ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)
    _chmod(path, 0o700)


def _safe_unlink(path: Path) -> None:
    try:
        path.unlink()
    except OSError:
        pass


def _connect_readonly(path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    return conn


def _integrity_ok(conn: sqlite3.Connection) -> bool:
    rows = conn.execute("PRAGMA integrity_check").fetchall()
    return [tuple(row) for row in rows] == [("ok",)]


def _table_names(conn: sqlite3.Connection) -> set[str]:
    return {
        str(row[0])
        for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()
    }


def _inspect_version(path: Path) -> int | None:
    try:
        conn = _connect_readonly(path)
        try:
            return int(conn.execute("PRAGMA user_version").fetchone()[0])
        finally:
            conn.close()
    except (sqlite3.Error, OSError):
        return None


def _validate_source(path: Path) -> int:
    """校验待恢复备份为可识别的 ccteamtask 数据库且版本不超过当前代码。"""
    try:
        conn = _connect_readonly(path)
        try:
            if not _integrity_ok(conn):
                raise BackupError("备份文件完整性校验失败")
            version = int(conn.execute("PRAGMA user_version").fetchone()[0])
            tables = _table_names(conn)
        finally:
            conn.close()
    except sqlite3.Error:
        raise ApiError(422, "invalid_backup", "备份文件无效或已损坏") from None
    if version <= 0:
        raise ApiError(422, "invalid_backup", "备份文件无效或缺少版本信息")
    if version > db.latest_version():
        raise ApiError(409, "backup_incompatible", "备份文件版本高于当前服务支持的版本")
    if not {"meta", "users", "tasks", "audit_log"}.issubset(tables):
        raise ApiError(422, "invalid_backup", "备份文件缺少核心数据表")
    return version


def _validate_ready_file(path: Path) -> None:
    try:
        conn = _connect_readonly(path)
        try:
            if not _integrity_ok(conn):
                raise BackupError("恢复文件完整性校验失败")
            version = int(conn.execute("PRAGMA user_version").fetchone()[0])
            tables = _table_names(conn)
        finally:
            conn.close()
    except sqlite3.Error:
        raise BackupError("恢复文件校验失败") from None
    if version != db.latest_version():
        raise BackupError("恢复文件版本校验失败")
    if not {"meta", "users", "tasks", "audit_log", "task_types"}.issubset(tables):
        raise BackupError("恢复文件缺少数据表")


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _next_operation_id(path: Path) -> int:
    max_id = 0
    if path.is_file():
        try:
            lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            lines = []
        for line in lines:
            try:
                item = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(item, dict):
                try:
                    max_id = max(max_id, int(item.get("id", 0)))
                except (TypeError, ValueError):
                    continue
    return max_id + 1


def _append_operation(
    root: Path,
    *,
    op_type: str,
    trigger: str,
    status: str,
    started_at: str,
    started_monotonic: float,
    backup_id: str | None = None,
    safety_backup_id: str | None = None,
    size_bytes: int | None = None,
    sha256: str | None = None,
    user_version: int | None = None,
    actor_id: int | None = None,
    actor_name: str | None = None,
    error: str | None = None,
    removed_backups: list[str] | None = None,
    extra: dict | None = None,
) -> dict:
    record = {
        "id": 0,
        "type": op_type,
        "trigger": trigger,
        "status": status,
        "startedAt": started_at,
        "finishedAt": db.utc_now(),
        "durationMs": max(0, int(round((time.monotonic() - started_monotonic) * 1000))),
        "backupId": backup_id,
        "safetyBackupId": safety_backup_id,
        "sizeBytes": size_bytes,
        "sha256": sha256,
        "userVersion": user_version,
        "actorId": actor_id,
        "actorName": actor_name,
        "error": error,
        "removedBackups": removed_backups or [],
    }
    if extra:
        record.update(extra)
    try:
        _ensure_dir(root)
        operations_path = root / OPERATIONS_FILE
        record["id"] = _next_operation_id(operations_path)
        with operations_path.open("a", encoding="utf-8") as file:
            file.write(json.dumps(record, ensure_ascii=False) + "\n")
            file.flush()
            try:
                os.fsync(file.fileno())
            except OSError:
                pass
    except OSError:
        pass
    return record


def _load_operations(root: Path) -> list[dict]:
    operations_path = root / OPERATIONS_FILE
    if not operations_path.is_file():
        return []
    try:
        lines = operations_path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return []
    items: list[dict] = []
    for line in lines:
        try:
            item = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(item, dict) and isinstance(item.get("id"), int):
            item.setdefault("removedBackups", [])
            items.append(item)
    return items


def _relative_id(path: Path, root: Path) -> str:
    return path.resolve().relative_to(root.resolve()).as_posix()


def _backup_dto(
    path: Path,
    root: Path,
    *,
    trigger: str | None = None,
    sha256: str | None = None,
    user_version: int | None = None,
) -> dict:
    stat = path.stat()
    backup_id = _relative_id(path, root)
    month = backup_id.split("/", 1)[0]
    return {
        "id": backup_id,
        "month": month,
        "fileName": path.name,
        "createdAt": _utc_from_timestamp(stat.st_mtime),
        "sizeBytes": stat.st_size,
        "sha256": sha256,
        "userVersion": user_version if user_version is not None else _inspect_version(path),
        "trigger": trigger,
    }


def _unique_backup_path(month_dir: Path, prefix: str, now_local: datetime) -> Path:
    stem = f"{prefix}-{now_local.strftime('%Y%m%d-%H%M%S')}"
    candidate = month_dir / f"{stem}.db"
    index = 2
    while candidate.exists():
        candidate = month_dir / f"{stem}-{index}.db"
        index += 1
    return candidate


def _write_backup_file(
    root: Path,
    *,
    trigger: str,
    prefix: str,
) -> dict:
    _ensure_dir(root)
    now_local = datetime.now().astimezone()
    month_dir = root / now_local.strftime("%Y-%m")
    _ensure_dir(month_dir)
    final_path = _unique_backup_path(month_dir, prefix, now_local)
    temp_path = month_dir / f".{final_path.name}.{uuid.uuid4().hex}.tmp"
    source = None
    destination = None
    try:
        source = db.connect()
        destination = sqlite3.connect(str(temp_path), isolation_level=None)
        source.backup(destination)
        destination.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        destination.execute("PRAGMA journal_mode=DELETE")
        destination.close()
        destination = None
        source.close()
        source = None
        for suffix in ("-wal", "-shm"):
            _safe_unlink(Path(str(temp_path) + suffix))
        conn = _connect_readonly(temp_path)
        try:
            if not _integrity_ok(conn):
                raise BackupError("备份文件完整性校验失败")
            version = int(conn.execute("PRAGMA user_version").fetchone()[0])
        finally:
            conn.close()
        digest = _sha256(temp_path)
        _chmod(temp_path, 0o600)
        os.replace(temp_path, final_path)
        return _backup_dto(final_path, root, trigger=trigger, sha256=digest, user_version=version)
    except BackupError:
        raise
    except Exception:
        raise BackupError("数据库备份失败") from None
    finally:
        if destination is not None:
            destination.close()
        if source is not None:
            source.close()
        for leftover in (temp_path, Path(str(temp_path) + "-wal"), Path(str(temp_path) + "-shm")):
            if leftover.exists():
                _safe_unlink(leftover)


def _run_backup(
    *,
    root: Path,
    trigger: str,
    actor_id: int | None,
    actor_name: str,
    prefix: str = "ccteamtask",
) -> tuple[dict, dict]:
    started_at = db.utc_now()
    started = time.monotonic()
    try:
        retention_days = config.backup_retention_days()
        backup = _write_backup_file(root, trigger=trigger, prefix=prefix)
        removed_backups: list[str] = []
        if trigger != "pre_restore":
            try:
                removed_backups = _prune_old_backups(
                    root,
                    keep_id=backup["id"],
                    retention_days=retention_days,
                )
            except OSError:
                removed_backups = []
    except Exception as exc:
        message = str(exc) if isinstance(exc, BackupError) else "数据库备份失败"
        operation = _append_operation(
            root,
            op_type="backup",
            trigger=trigger,
            status="failed",
            started_at=started_at,
            started_monotonic=started,
            actor_id=actor_id,
            actor_name=actor_name,
            error=message,
        )
        if isinstance(exc, ApiError):
            raise
        raise ApiError(500, "backup_failed", message) from None
    operation = _append_operation(
        root,
        op_type="backup",
        trigger=trigger,
        status="success",
        started_at=started_at,
        started_monotonic=started,
        backup_id=backup["id"],
        size_bytes=backup["sizeBytes"],
        sha256=backup["sha256"],
        user_version=backup["userVersion"],
        actor_id=actor_id,
        actor_name=actor_name,
        removed_backups=removed_backups,
    )
    return backup, operation


def create_safety_backup(actor) -> tuple[dict, dict]:
    """调用方需已持有 maintenance.exclusive() 与 operation_lock()。"""
    root = _root()
    return _run_backup(
        root=root,
        trigger="pre_restore",
        actor_id=int(actor["id"]),
        actor_name=actor_display_name(actor),
        prefix="pre-restore",
    )


def append_operation(**kwargs) -> dict:
    return _append_operation(_root(), **kwargs)


def manual_backup(actor) -> dict:
    root = _root()
    with maintenance.shared():
        with _operation_lock:
            backup, operation = _run_backup(
                root=root,
                trigger="manual",
                actor_id=int(actor["id"]),
                actor_name=actor_display_name(actor),
            )
    return {"backup": backup, "operation": operation}


def run_auto_backup() -> dict:
    root = _root()
    with maintenance.shared():
        with _operation_lock:
            backup, operation = _run_backup(
                root=root,
                trigger="auto",
                actor_id=None,
                actor_name="system",
            )
    return {"backup": backup, "operation": operation}


def upload_backup(actor: dict, stream) -> dict:
    """接收离线数据库备份文件：流式写临时文件、校验后原子落盘。"""
    root = _root()
    started_at = db.utc_now()
    started = time.monotonic()
    actor_id = int(actor["id"])
    actor_name = actor_display_name(actor)
    temp_path: Path | None = None
    failure: ApiError | None = None
    try:
        _ensure_dir(root)
        now_local = datetime.now().astimezone()
        month_dir = root / now_local.strftime("%Y-%m")
        _ensure_dir(month_dir)
        final_path = _unique_backup_path(month_dir, "upload", now_local)
        temp_path = month_dir / f".{final_path.name}.{uuid.uuid4().hex}.tmp"
        size = 0
        with temp_path.open("wb") as file:
            while True:
                chunk = stream.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise ApiError(413, "backup_too_large", "备份文件超过上传大小上限")
                file.write(chunk)
        if size == 0:
            raise ApiError(422, "invalid_backup", "备份文件无效或已损坏")
        version = _validate_source(temp_path)
        digest = _sha256(temp_path)
        _chmod(temp_path, 0o600)
        with _operation_lock:
            os.replace(temp_path, final_path)
            temp_path = None
            backup = _backup_dto(final_path, root, trigger="upload", sha256=digest, user_version=version)
            operation = _append_operation(
                root,
                op_type="backup",
                trigger="upload",
                status="success",
                started_at=started_at,
                started_monotonic=started,
                backup_id=backup["id"],
                size_bytes=backup["sizeBytes"],
                sha256=digest,
                user_version=version,
                actor_id=actor_id,
                actor_name=actor_name,
            )
        return {"backup": backup, "operation": operation}
    except ApiError as exc:
        failure = exc
    except Exception:
        failure = ApiError(500, "backup_failed", "数据库备份失败")
    finally:
        if temp_path is not None:
            _safe_unlink(temp_path)
            _safe_unlink(Path(str(temp_path) + "-wal"))
            _safe_unlink(Path(str(temp_path) + "-shm"))
    _append_operation(
        root,
        op_type="backup",
        trigger="upload",
        status="failed",
        started_at=started_at,
        started_monotonic=started,
        actor_id=actor_id,
        actor_name=actor_name,
        error=failure.message,
    )
    raise failure


def list_backups() -> list[dict]:
    root = _root()
    if not root.is_dir():
        return []
    latest_operations: dict[str, dict] = {}
    for operation in _load_operations(root):
        if (
            operation.get("type") == "backup"
            and operation.get("status") == "success"
            and isinstance(operation.get("backupId"), str)
        ):
            latest_operations[operation["backupId"]] = operation
    backups: list[dict] = []
    try:
        month_dirs = list(root.iterdir())
    except OSError:
        return []
    for month_dir in month_dirs:
        if not month_dir.is_dir() or month_dir.is_symlink() or not MONTH_PATTERN.fullmatch(month_dir.name):
            continue
        try:
            files = list(month_dir.iterdir())
        except OSError:
            continue
        for path in files:
            if (
                path.is_symlink()
                or not path.is_file()
                or path.name.startswith(".")
                or path.suffix != ".db"
            ):
                continue
            try:
                backup_id = _relative_id(path, root)
                operation = latest_operations.get(backup_id)
                backups.append(
                    _backup_dto(
                        path,
                        root,
                        trigger=operation.get("trigger") if operation else None,
                        sha256=operation.get("sha256") if operation else None,
                    )
                )
            except (OSError, ValueError):
                continue
    backups.sort(key=lambda item: (item["createdAt"], item["id"]), reverse=True)
    return backups


def list_operations(limit: int = 200, conn: sqlite3.Connection | None = None) -> list[dict]:
    items = list(reversed(_load_operations(_root())))[:limit]
    if conn is None:
        return items
    roles = {
        int(row["id"]): row["role"]
        for row in conn.execute("SELECT id, role FROM users").fetchall()
    }
    for item in items:
        actor_id = item.get("actorId")
        if isinstance(actor_id, int) and roles.get(actor_id) == "system_admin":
            item["actorName"] = SYSTEM_ADMIN_DISPLAY_NAME
    return items


def _prune_old_backups(
    root: Path,
    *,
    keep_id: str,
    retention_days: int,
    now: float | None = None,
) -> list[str]:
    if retention_days <= 0:
        return []
    cutoff = (time.time() if now is None else now) - retention_days * 86400
    try:
        month_dirs = list(root.iterdir())
    except OSError:
        return []
    items: list[tuple[float, str, Path]] = []
    for month_dir in month_dirs:
        if not month_dir.is_dir() or month_dir.is_symlink() or not MONTH_PATTERN.fullmatch(month_dir.name):
            continue
        try:
            files = list(month_dir.iterdir())
        except OSError:
            continue
        for path in files:
            if (
                path.is_symlink()
                or not path.is_file()
                or path.name.startswith(".")
                or path.suffix != ".db"
            ):
                continue
            try:
                stat = path.stat()
                items.append((stat.st_mtime, _relative_id(path, root), path))
            except (OSError, ValueError):
                continue
    if not items:
        return []
    items.sort(key=lambda item: (item[0], item[1]))
    keep_ids = {keep_id, items[-1][1]}
    removed: list[str] = []
    for mtime, backup_id, path in items:
        if backup_id in keep_ids or mtime >= cutoff:
            continue
        try:
            path.unlink()
        except OSError:
            continue
        removed.append(backup_id)
    for month_dir in month_dirs:
        if month_dir.is_dir() and not month_dir.is_symlink() and MONTH_PATTERN.fullmatch(month_dir.name):
            try:
                month_dir.rmdir()
            except OSError:
                pass
    return removed


def _resolve_backup(root: Path, backup_id: str) -> Path:
    def not_found() -> ApiError:
        return ApiError(404, "backup_not_found", "备份文件不存在")

    if not backup_id or "\\" in backup_id:
        raise not_found()
    relative = PurePosixPath(backup_id)
    if relative.is_absolute() or len(relative.parts) != 2:
        raise not_found()
    month, name = relative.parts
    if not MONTH_PATTERN.fullmatch(month) or name in (".", "..") or not name.endswith(".db"):
        raise not_found()
    candidate = root / month / name
    if candidate.is_symlink():
        raise not_found()
    try:
        resolved = candidate.resolve(strict=True)
    except (OSError, RuntimeError):
        raise not_found() from None
    if resolved.parent != root / month or not resolved.is_file():
        raise not_found()
    return resolved


def _prepare_stage(source_path: Path) -> Path:
    raw_db_path = config.db_path()
    if raw_db_path == ":memory:" or raw_db_path.startswith("file:"):
        raise ApiError(409, "backup_incompatible", "当前数据库配置不支持在线恢复")
    db_file = Path(raw_db_path).expanduser()
    db_file.parent.mkdir(parents=True, exist_ok=True)
    stage = db_file.parent / f".{db_file.name}.restore-{uuid.uuid4().hex}.tmp"
    try:
        shutil.copyfile(source_path, stage)
        db.init_db(str(stage))
        conn = db.connect(str(stage))
        try:
            conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchall()
            conn.execute("PRAGMA journal_mode=DELETE").fetchall()
        finally:
            conn.close()
        for suffix in ("-wal", "-shm"):
            _safe_unlink(Path(str(stage) + suffix))
        _validate_ready_file(stage)
        return stage
    except ApiError:
        _safe_unlink(stage)
        raise
    except BackupError:
        _safe_unlink(stage)
        raise
    except Exception:
        _safe_unlink(stage)
        raise BackupError("恢复暂存文件准备失败") from None


def _checkpoint_live(db_file: Path) -> None:
    if db_file.exists():
        conn = db.connect(str(db_file))
        try:
            row = conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()
            if row is not None and int(row[0]) != 0:
                raise BackupError("数据库仍有活动连接，无法恢复")
        finally:
            conn.close()
    for suffix in ("-wal", "-shm"):
        leftover = Path(str(db_file) + suffix)
        if leftover.exists():
            _safe_unlink(leftover)


def _swap_stage(stage: Path, db_file: Path) -> None:
    _checkpoint_live(db_file)
    os.replace(stage, db_file)


def _verify_live() -> None:
    conn = db.connect()
    try:
        if not _integrity_ok(conn):
            raise BackupError("恢复后数据库完整性校验失败")
    finally:
        conn.close()


def _rollback_from_backup(root: Path, backup_id: str) -> None:
    source = _resolve_backup(root, backup_id)
    stage = _prepare_stage(source)
    try:
        _swap_stage(stage, Path(config.db_path()).expanduser())
    except Exception:
        _safe_unlink(stage)
        raise


def restore_backup(actor, backup_id: str) -> dict:
    root = _root()
    source = _resolve_backup(root, backup_id)
    source_id = _relative_id(source, root)
    actor_id = int(actor["id"])
    actor_name = actor_display_name(actor)
    with maintenance.exclusive():
        with _operation_lock:
            started_at = db.utc_now()
            started = time.monotonic()
            stage: Path | None = None
            safety_backup: dict | None = None
            try:
                _validate_source(source)
                stage = _prepare_stage(source)
                safety_backup, _operation = _run_backup(
                    root=root,
                    trigger="pre_restore",
                    actor_id=actor_id,
                    actor_name=actor_name,
                    prefix="pre-restore",
                )
                source_backup = _backup_dto(source, root)
                db_file = Path(config.db_path()).expanduser()
                _swap_stage(stage, db_file)
                stage = None
                try:
                    _verify_live()
                except Exception:
                    try:
                        _rollback_from_backup(root, safety_backup["id"])
                    except Exception:
                        raise BackupError("恢复后校验与回滚均失败") from None
                    raise BackupError("恢复后数据库校验失败，已回滚到恢复前状态") from None
                operation = _append_operation(
                    root,
                    op_type="restore",
                    trigger="manual",
                    status="success",
                    started_at=started_at,
                    started_monotonic=started,
                    backup_id=source_id,
                    safety_backup_id=safety_backup["id"],
                    size_bytes=source_backup["sizeBytes"],
                    sha256=source_backup["sha256"],
                    user_version=source_backup["userVersion"],
                    actor_id=actor_id,
                    actor_name=actor_name,
                )
                return {
                    "operation": operation,
                    "backup": source_backup,
                    "safetyBackup": safety_backup,
                }
            except ApiError as exc:
                _append_operation(
                    root,
                    op_type="restore",
                    trigger="manual",
                    status="failed",
                    started_at=started_at,
                    started_monotonic=started,
                    backup_id=source_id,
                    safety_backup_id=safety_backup["id"] if safety_backup else None,
                    actor_id=actor_id,
                    actor_name=actor_name,
                    error=exc.message,
                )
                if exc.code in ("invalid_backup", "backup_incompatible"):
                    raise
                raise ApiError(500, "restore_failed", "数据库恢复失败") from None
            except Exception as exc:
                message = str(exc) if isinstance(exc, BackupError) else "数据库恢复失败"
                _append_operation(
                    root,
                    op_type="restore",
                    trigger="manual",
                    status="failed",
                    started_at=started_at,
                    started_monotonic=started,
                    backup_id=source_id,
                    safety_backup_id=safety_backup["id"] if safety_backup else None,
                    actor_id=actor_id,
                    actor_name=actor_name,
                    error=message,
                )
                raise ApiError(500, "restore_failed", message) from None
            finally:
                if stage is not None:
                    _safe_unlink(stage)
                    _safe_unlink(Path(str(stage) + "-wal"))
                    _safe_unlink(Path(str(stage) + "-shm"))
