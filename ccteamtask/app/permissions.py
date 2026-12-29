"""权限判断唯一权威实现。

定义（设计方案 8.1）：
- own(u,t)   ≡ t.owner_id = u.id
- under(u,t) ≡ t 的祖先链上存在 a 使 own(u,a)
- isRoot(t)  ≡ t.parent_id IS NULL

本模块只做纯函数判断，不访问数据库；调用方负责从服务端最新数据查询祖先链。
"""
from __future__ import annotations

from typing import Any, Iterable, Sequence

SYSTEM_ADMIN = "system_admin"
TASK_ADMIN = "task_admin"
TASK_OWNER = "task_owner"
ROLES = (SYSTEM_ADMIN, TASK_ADMIN, TASK_OWNER)


def _get(obj: Any, key: str, alt: str | None = None):
    if isinstance(obj, dict):
        if key in obj:
            return obj[key]
        if alt is not None and alt in obj:
            return obj[alt]
        return None
    try:
        return obj[key]
    except (KeyError, IndexError):
        if alt is not None:
            try:
                return obj[alt]
            except (KeyError, IndexError):
                return None
        return None


def own(user: Any, task: Any) -> bool:
    owner_id = _get(task, "owner_id", "ownerId")
    if owner_id is None:
        return False
    return owner_id == _get(user, "id")


def is_root(task: Any) -> bool:
    return _get(task, "parent_id", "parentId") is None


def under(user: Any, ancestors: Iterable[Any]) -> bool:
    return any(own(user, ancestor) for ancestor in ancestors)


def is_system_admin(user: Any) -> bool:
    return _get(user, "role") == SYSTEM_ADMIN


def can_manage_users(user: Any) -> bool:
    return is_system_admin(user)


def can_manage_task_types(user: Any) -> bool:
    """全局任务类型元数据增删权限：系统管理员与任务管理员。"""
    return _get(user, "role") in (SYSTEM_ADMIN, TASK_ADMIN)


def can_manage_backups(user: Any) -> bool:
    """数据库备份/恢复权限：仅系统管理员。"""
    return is_system_admin(user)


def can_manage_help(user: Any) -> bool:
    """全局帮助文档上传/编辑权限：仅系统管理员。"""
    return is_system_admin(user)


def can_manage_feedback(user: Any) -> bool:
    """反馈留言关闭/重新打开/删除权限：仅系统管理员。"""
    return is_system_admin(user)


def can_edit_feedback(user: Any, feedback: Any) -> bool:
    """反馈留言编辑权限：仅作者本人且留言未删除。"""
    if _get(feedback, "deleted_at", "deletedAt") is not None:
        return False
    author_id = _get(feedback, "author_id", "authorId")
    return author_id is not None and author_id == _get(user, "id")


def can_create_root(user: Any) -> bool:
    return _get(user, "role") in (SYSTEM_ADMIN, TASK_ADMIN)


def can_create_child(user: Any, parent: Any, parent_ancestors: Sequence[Any]) -> bool:
    role = _get(user, "role")
    if role == SYSTEM_ADMIN:
        return True
    if role in (TASK_ADMIN, TASK_OWNER):
        return own(user, parent) or under(user, parent_ancestors)
    return False


def can_modify(user: Any, task: Any, ancestors: Sequence[Any]) -> bool:
    role = _get(user, "role")
    if role == SYSTEM_ADMIN:
        return True
    if role == TASK_ADMIN:
        return is_root(task) or own(user, task) or under(user, ancestors)
    if role == TASK_OWNER:
        return own(user, task) or under(user, ancestors)
    return False


def can_assign(user: Any, task: Any, ancestors: Sequence[Any]) -> bool:
    return can_modify(user, task, ancestors)


def can_move(
    user: Any,
    task: Any,
    ancestors: Sequence[Any],
    new_parent: Any | None,
    new_parent_ancestors: Sequence[Any],
) -> bool:
    """移动任务：需可修改任务，且对新上级可建子任务；移到根任务需可建根任务。"""
    if not can_modify(user, task, ancestors):
        return False
    if new_parent is None:
        return can_create_root(user)
    return can_create_child(user, new_parent, new_parent_ancestors)


def can_modify_subtree_tasks(
    user: Any,
    entries: Sequence[tuple[Any, Sequence[Any]]],
) -> bool:
    """子树/批次内每个节点都必须可修改（整树权限检查）。"""
    return all(can_modify(user, task, ancestors) for task, ancestors in entries)


def can_archive_subtree(
    user: Any,
    target: Any,
    entries: Sequence[tuple[Any, Sequence[Any]]],
) -> bool:
    """整树归档权限（设计方案 8.4）：entries 为待归档节点及其各自祖先链。"""
    role = _get(user, "role")
    if role == SYSTEM_ADMIN:
        return True
    if role == TASK_ADMIN and is_root(target):
        return True
    return can_modify_subtree_tasks(user, entries)


def can_restore_subtree(
    user: Any,
    target: Any,
    entries: Sequence[tuple[Any, Sequence[Any]]],
) -> bool:
    """恢复权限同删除。entries 为同一 delete_batch 的节点及其各自祖先链。"""
    return can_archive_subtree(user, target, entries)


def can_view_task_history(user: Any) -> bool:
    return _get(user, "role") in ROLES
