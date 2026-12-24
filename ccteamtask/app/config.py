"""运行配置：统一从 ccteamtask/.env 读取，进程环境变量优先。"""
from __future__ import annotations

import os
from pathlib import Path

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8000
DEFAULT_BACKUP_ENABLED = True
DEFAULT_BACKUP_TIME = "04:00"
DEFAULT_BACKUP_RETENTION_DAYS = 30
PACKAGE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = PACKAGE_DIR / "data" / "ccteamtask.db"
DOTENV_PATH = PACKAGE_DIR / ".env"


def parse_dotenv(path: Path) -> dict[str, str]:
    """解析简单的 KEY=VALUE .env 文件（忽略空行/注释，支持 export 前缀与成对引号）。"""
    values: dict[str, str] = {}
    if not path.is_file():
        return values
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return values
    for raw in lines:
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export "):].strip()
        if "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if not key:
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        values[key] = value
    return values


def load_dotenv(path: Path | str | None = None) -> None:
    """把 .env 中的配置写入进程环境；已存在的环境变量不覆盖。"""
    target = Path(path) if path is not None else DOTENV_PATH
    for key, value in parse_dotenv(target).items():
        os.environ.setdefault(key, value)


load_dotenv()

DEFAULT_CORS_ORIGINS = "*"


def host() -> str:
    raw = os.environ.get("HOST", "").strip()
    return raw or DEFAULT_HOST


def port() -> int:
    raw = os.environ.get("PORT", "").strip()
    if not raw:
        return DEFAULT_PORT
    return int(raw)


def db_path() -> str:
    raw = os.environ.get("DB_PATH", "").strip()
    return raw or str(DEFAULT_DB_PATH)


def cors_origins() -> list[str]:
    """默认放通所有来源（*）；可在 .env 中配置逗号分隔的来源白名单收紧。"""
    raw = os.environ.get("CORS_ORIGINS", "").strip()
    if not raw:
        return [DEFAULT_CORS_ORIGINS]
    return [item.strip() for item in raw.split(",") if item.strip()]


def backup_enabled() -> bool:
    raw = os.environ.get("BACKUP_ENABLED", "").strip().lower()
    if not raw:
        return DEFAULT_BACKUP_ENABLED
    if raw in ("true", "1", "yes", "on"):
        return True
    if raw in ("false", "0", "no", "off"):
        return False
    raise ValueError("BACKUP_ENABLED 必须为 true 或 false")


def backup_time() -> tuple[int, int]:
    """自动备份时间（服务器本地时间），格式 HH:MM。"""
    raw = os.environ.get("BACKUP_TIME", "").strip() or DEFAULT_BACKUP_TIME
    try:
        hour_text, minute_text = raw.split(":")
        if len(hour_text) != 2 or len(minute_text) != 2:
            raise ValueError
        if not (hour_text.isdigit() and minute_text.isdigit()):
            raise ValueError
        hour, minute = int(hour_text), int(minute_text)
    except ValueError:
        raise ValueError("BACKUP_TIME 必须为 HH:MM") from None
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        raise ValueError("BACKUP_TIME 必须为 HH:MM")
    return hour, minute


def backup_dir() -> Path:
    """备份根目录；默认在数据库文件同级的 backup 子目录，按月再分目录。"""
    raw = os.environ.get("BACKUP_DIR", "").strip()
    if raw:
        return Path(raw).expanduser()
    raw_db = os.environ.get("DB_PATH", "").strip() or str(DEFAULT_DB_PATH)
    if raw_db == ":memory:" or raw_db.startswith("file:"):
        return PACKAGE_DIR / "data" / "backup"
    return Path(raw_db).expanduser().parent / "backup"


def backup_retention_days() -> int:
    """旧备份保留天数；0 表示关闭自动清理。"""
    raw = os.environ.get("BACKUP_RETENTION_DAYS", "").strip()
    if not raw:
        return DEFAULT_BACKUP_RETENTION_DAYS
    if not raw.isdigit():
        raise ValueError("BACKUP_RETENTION_DAYS 必须为非负整数")
    return int(raw)
