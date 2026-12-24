"""自动备份调度：服务运行期间每日按本地时间执行一次在线备份。"""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone

from . import config
from .services import backup_service


def next_run_at(now: datetime, time_hm: tuple[int, int]) -> datetime:
    hour, minute = time_hm
    candidate = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if candidate <= now:
        candidate += timedelta(days=1)
    return candidate


def seconds_until_next(now: datetime, time_hm: tuple[int, int]) -> float:
    return max(0.0, (next_run_at(now, time_hm) - now).total_seconds())


def schedule_info() -> dict:
    enabled = config.backup_enabled()
    time_hm = config.backup_time()
    next_run = None
    if enabled:
        local_next = next_run_at(datetime.now().astimezone(), time_hm)
        next_run = (
            local_next.astimezone(timezone.utc)
            .isoformat(timespec="seconds")
            .replace("+00:00", "Z")
        )
    return {
        "enabled": enabled,
        "time": f"{time_hm[0]:02d}:{time_hm[1]:02d}",
        "nextRunAt": next_run,
        "retentionDays": config.backup_retention_days(),
    }


async def run() -> None:
    while True:
        time_hm = config.backup_time()
        delay = seconds_until_next(datetime.now().astimezone(), time_hm)
        await asyncio.sleep(delay)
        try:
            await asyncio.to_thread(backup_service.run_auto_backup)
        except asyncio.CancelledError:
            raise
        except Exception:
            pass
