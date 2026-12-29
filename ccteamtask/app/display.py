"""对外展示名称：系统管理员统一显示为“系统管理员”，不暴露具体姓名。"""
from __future__ import annotations

from typing import Any

SYSTEM_ADMIN_DISPLAY_NAME = "系统管理员"


def display_user_name(name: Any, role: Any) -> str | None:
    if name is None:
        return None
    if role == "system_admin":
        return SYSTEM_ADMIN_DISPLAY_NAME
    return str(name)


def actor_display_name(actor: Any) -> str:
    if isinstance(actor, dict):
        return display_user_name(actor.get("name"), actor.get("role")) or SYSTEM_ADMIN_DISPLAY_NAME
    return display_user_name(actor["name"], actor["role"]) or SYSTEM_ADMIN_DISPLAY_NAME
