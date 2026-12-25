"""permissions.py 纯函数表驱动单测：覆盖权限矩阵全部单元格。"""
from __future__ import annotations

import pytest

from app import permissions


def user(role: str, uid: int = 1) -> dict:
    return {"id": uid, "role": role}


def task(tid: int = 1, owner_id: int | None = None, parent_id: int | None = None) -> dict:
    return {"id": tid, "owner_id": owner_id, "parent_id": parent_id}


def test_own_under_is_root():
    u = user("task_owner", 5)
    own_task = task(1, owner_id=5)
    other = task(2, owner_id=6)
    assert permissions.own(u, own_task) is True
    assert permissions.own(u, other) is False
    assert permissions.own(u, task(3, owner_id=None)) is False
    assert permissions.is_root(task(1, parent_id=None)) is True
    assert permissions.is_root(task(1, owner_id=5, parent_id=9)) is False
    assert permissions.under(u, [other, own_task]) is True
    assert permissions.under(u, [other]) is False
    assert permissions.under(u, []) is False


@pytest.mark.parametrize(
    "role,expected",
    [
        ("system_admin", True),
        ("task_admin", True),
        ("task_owner", False),
    ],
)
def test_create_root_matrix(role, expected):
    assert permissions.can_create_root(user(role)) is expected


@pytest.mark.parametrize(
    "role,relation,expected",
    [
        ("system_admin", "other", True),
        ("system_admin", "own", True),
        ("system_admin", "under", True),
        ("task_admin", "own", True),
        ("task_admin", "under", True),
        ("task_admin", "other", False),
        ("task_owner", "own", True),
        ("task_owner", "under", True),
        ("task_owner", "other", False),
    ],
)
def test_create_child_matrix(role, relation, expected):
    u = user(role, 1)
    if relation == "own":
        parent = task(10, owner_id=1)
        ancestors = [task(9, owner_id=2)]
    elif relation == "under":
        parent = task(10, owner_id=2)
        ancestors = [task(9, owner_id=1)]
    else:
        parent = task(10, owner_id=2)
        ancestors = [task(9, owner_id=3)]
    assert permissions.can_create_child(u, parent, ancestors) is expected


@pytest.mark.parametrize(
    "role,target_is_root,relation,expected",
    [
        ("system_admin", True, "other", True),
        ("system_admin", False, "other", True),
        ("task_admin", True, "other", True),
        ("task_admin", False, "own", True),
        ("task_admin", False, "under", True),
        ("task_admin", False, "other", False),
        ("task_owner", True, "own", True),
        ("task_owner", False, "own", True),
        ("task_owner", False, "under", True),
        ("task_owner", False, "other", False),
        ("task_owner", True, "other", False),
    ],
)
def test_modify_matrix(role, target_is_root, relation, expected):
    u = user(role, 1)
    parent = None if target_is_root else 99
    if relation == "own":
        t = task(10, owner_id=1, parent_id=parent)
        ancestors = []
    elif relation == "under":
        t = task(10, owner_id=2, parent_id=parent)
        ancestors = [task(9, owner_id=1)]
    else:
        t = task(10, owner_id=2, parent_id=parent)
        ancestors = [task(9, owner_id=3)]
    assert permissions.can_modify(u, t, ancestors) is expected
    # assign 与修改权限相同
    assert permissions.can_assign(u, t, ancestors) is expected


@pytest.mark.parametrize(
    "role,target_relation,new_parent_type,new_parent_relation,expected",
    [
        ("system_admin", "other", "other", "other", True),
        ("system_admin", "other", "root", "other", True),
        ("task_admin", "own", "other", "other", False),
        ("task_admin", "own", "own", "own", True),
        ("task_admin", "own", "root", "other", True),
        ("task_admin", "other", "own", "own", False),
        ("task_admin", "other", "root", "other", False),
        ("task_owner", "own", "own", "own", True),
        ("task_owner", "own", "own", "under", True),
        ("task_owner", "own", "own", "other", False),
        ("task_owner", "own", "root", "other", False),
        ("task_owner", "under", "own", "own", True),
        ("task_owner", "other", "own", "own", False),
    ],
)
def test_move_matrix(role, target_relation, new_parent_type, new_parent_relation, expected):
    u = user(role, 1)
    if target_relation == "own":
        t = task(10, owner_id=1, parent_id=9)
        ancestors = []
    elif target_relation == "under":
        t = task(10, owner_id=2, parent_id=9)
        ancestors = [task(9, owner_id=1)]
    else:
        t = task(10, owner_id=2, parent_id=9)
        ancestors = [task(9, owner_id=3)]

    if new_parent_type == "root":
        new_parent = None
        new_parent_ancestors = []
    elif new_parent_relation == "own":
        new_parent = task(20, owner_id=1)
        new_parent_ancestors = []
    elif new_parent_relation == "under":
        new_parent = task(20, owner_id=2)
        new_parent_ancestors = [task(19, owner_id=1)]
    else:
        new_parent = task(20, owner_id=2)
        new_parent_ancestors = [task(19, owner_id=3)]

    assert permissions.can_move(u, t, ancestors, new_parent, new_parent_ancestors) is expected


def test_archive_subtree_permission():
    admin = user("system_admin", 1)
    tadmin = user("task_admin", 2)
    owner = user("task_owner", 3)

    root = task(1, owner_id=9)
    non_root = task(2, owner_id=9, parent_id=1)
    root_entries = [(root, []), (non_root, [root])]
    assert permissions.can_archive_subtree(admin, root, root_entries) is True
    assert permissions.can_archive_subtree(admin, non_root, root_entries) is True
    # 任务管理员可归档任意根任务整树（即使子树含他人任务）
    assert permissions.can_archive_subtree(tadmin, root, root_entries) is True
    # 非根任务要求子树每个节点都可修改
    assert permissions.can_archive_subtree(tadmin, non_root, root_entries) is False
    assert permissions.can_archive_subtree(owner, root, root_entries) is False

    owned_root = task(10, owner_id=3)
    owned_child = task(11, owner_id=4, parent_id=10)
    ok_entries = [(owned_root, []), (owned_child, [owned_root])]
    assert permissions.can_archive_subtree(owner, owned_root, ok_entries) is True
    # 任务管理员对非根任务仍需 own/under 才能修改；此处非 own/under → False
    assert permissions.can_archive_subtree(tadmin, owned_child, ok_entries) is False
    # 任一节点不在责任范围则整体失败（该节点无被本人负责的祖先）
    bad_entries = ok_entries + [(task(12, owner_id=5, parent_id=10), [])]
    assert permissions.can_archive_subtree(owner, owned_root, bad_entries) is False
    assert permissions.can_archive_subtree(tadmin, owned_child, bad_entries) is False


def test_restore_permission_same_as_archive():
    owner = user("task_owner", 3)
    t = task(1, owner_id=3)
    assert permissions.can_restore_subtree(owner, t, [(t, [])]) is True
    other = task(1, owner_id=4)
    assert permissions.can_restore_subtree(owner, other, [(other, [])]) is False
    assert permissions.can_view_task_history(user("task_owner")) is True
    assert permissions.can_manage_users(user("system_admin")) is True
    assert permissions.can_manage_users(user("task_admin")) is False
    assert permissions.can_manage_users(user("task_owner")) is False
    assert permissions.can_manage_task_types(user("system_admin")) is True
    assert permissions.can_manage_task_types(user("task_admin")) is True
    assert permissions.can_manage_task_types(user("task_owner")) is False
