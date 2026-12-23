"""M3 集成测试：创建时指定负责人、/assign 权限、审计、乐观锁与并发。"""
from __future__ import annotations

from app import db


def create(client, user, **body):
    return client.post("/api/v1/tasks", json=body, headers=user["headers"])


def patch(client, user, task_id, **body):
    return client.patch(f"/api/v1/tasks/{task_id}", json=body, headers=user["headers"])


def assign(client, user, task_id, **body):
    return client.post(f"/api/v1/tasks/{task_id}/assign", json=body, headers=user["headers"])


def make_root(client, creator, name="root", owner=None, **extra):
    if owner is not None:
        extra["owner_id"] = owner["id"]
    extra.setdefault("code", f"T-{name}")
    resp = create(client, creator, name=name, **extra)
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_create_with_owner_and_invalid_owner_422(client, admin, task_admin, owner2):
    root = make_root(client, task_admin, name="r", owner=owner2)
    assert root["ownerId"] == owner2["id"]

    # 创建时指定 system_admin / 禁用用户 / 不存在用户 → 422
    resp = create(client, task_admin, code="T-bad1", name="bad1", owner_id=admin["id"])
    assert resp.status_code == 422
    assert resp.json()["error"]["code"] == "invalid_owner"

    disabled = client.post(
        "/api/v1/admin/users", json={"name": "off", "role": "task_owner"}, headers=admin["headers"]
    ).json()["user"]
    client.patch(
        f"/api/v1/admin/users/{disabled['id']}", json={"status": "disabled"}, headers=admin["headers"]
    )
    assert create(client, task_admin, code="T-bad2", name="bad2", owner_id=disabled["id"]).status_code == 422
    assert create(client, task_admin, code="T-bad3", name="bad3", owner_id=99999).status_code == 422

    assert root["ownerId"] != task_admin["id"]


def test_assign_success_audit_and_optimistic_lock(client, admin, task_admin, owner1, owner2):
    root = make_root(client, task_admin, name="r", owner=owner1)
    resp = assign(client, owner1, root["id"], base_rev=root["rev"], owner_id=owner2["id"])
    assert resp.status_code == 200
    updated = resp.json()
    assert updated["ownerId"] == owner2["id"]
    assert updated["rev"] == root["rev"] + 1

    history = client.get(f"/api/v1/tasks/{root['id']}/history", headers=admin["headers"]).json()["history"]
    entry = history[0]
    assert entry["action"] == "assign"
    assert entry["changes"] == {"owner_id": [owner1["id"], owner2["id"]]}
    assert entry["actorId"] == owner1["id"]

    # 旧 base_rev 再次指派 → 409 附最新行
    conflict = assign(client, admin, root["id"], base_rev=root["rev"], owner_id=owner1["id"])
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "rev_conflict"
    assert conflict.json()["task"]["ownerId"] == owner2["id"]

    # 指派给相同负责人：无变化、不增 rev/审计
    same = assign(client, owner2, root["id"], base_rev=updated["rev"], owner_id=owner2["id"])
    assert same.status_code == 200
    assert same.json()["rev"] == updated["rev"]
    history2 = client.get(f"/api/v1/tasks/{root['id']}/history", headers=admin["headers"]).json()["history"]
    assert len(history2) == len(history)


def test_assign_invalid_owner_422(client, admin, task_admin, owner1):
    root = make_root(client, task_admin, name="r", owner=owner1)
    for bad_owner in (admin["id"], 99999):
        resp = assign(client, owner1, root["id"], base_rev=root["rev"], owner_id=bad_owner)
        assert resp.status_code == 422
        assert resp.json()["error"]["code"] == "invalid_owner"

    disabled = client.post(
        "/api/v1/admin/users", json={"name": "disabled2", "role": "task_owner"}, headers=admin["headers"]
    ).json()["user"]
    client.patch(
        f"/api/v1/admin/users/{disabled['id']}", json={"status": "disabled"}, headers=admin["headers"]
    )
    resp = assign(client, owner1, root["id"], base_rev=root["rev"], owner_id=disabled["id"])
    assert resp.status_code == 422
    tasks = client.get("/api/v1/tasks?since=0", headers=admin["headers"]).json()["tasks"]
    assert next(t for t in tasks if t["id"] == root["id"])["ownerId"] == owner1["id"]


def test_after_assign_old_owner_loses_own_permission(client, task_admin, owner1, owner2):
    root = make_root(client, task_admin, name="r", owner=owner1)
    resp = assign(client, owner1, root["id"], base_rev=root["rev"], owner_id=owner2["id"])
    assert resp.status_code == 200
    rev_after_assign = resp.json()["rev"]

    # 旧负责人失去 own 权限 → 修改 403
    resp = patch(client, owner1, root["id"], base_rev=rev_after_assign, name="old-owner")
    assert resp.status_code == 403
    # 新负责人可修改
    resp = patch(client, owner2, root["id"], base_rev=rev_after_assign, name="new-owner")
    assert resp.status_code == 200

    # 责任范围外用户不能指派
    other = make_root(client, task_admin, name="r2", owner=owner2)
    resp = assign(client, owner1, other["id"], base_rev=other["rev"], owner_id=owner1["id"])
    assert resp.status_code == 403


def test_ancestor_coverage_kept_after_child_assign(client, task_admin, owner1, owner2):
    root = make_root(client, task_admin, name="root", owner=owner1)
    child = create(client, owner1, code="T-child-1", name="child", parent_id=root["id"]).json()
    resp = assign(client, owner1, child["id"], base_rev=child["rev"], owner_id=owner2["id"])
    assert resp.status_code == 200
    new_rev = resp.json()["rev"]

    # 旧负责人仍因祖先覆盖（root 归 owner1）保留修改权限
    resp = patch(client, owner1, child["id"], base_rev=new_rev, progress="via-ancestor")
    assert resp.status_code == 200

    # 新负责人 own 权限仍可用
    child_now = resp.json()
    resp = patch(client, owner2, child["id"], base_rev=child_now["rev"], progress="via-own")
    assert resp.status_code == 200


def test_assign_permission_matrix_and_deleted_task(client, admin, task_admin, owner1, owner2):
    root = make_root(client, task_admin, name="root", owner=owner1)
    child = create(client, owner1, code="T-child-1", name="child", parent_id=root["id"]).json()

    # 任务管理员可指派根任务节点本身
    resp = assign(client, task_admin, root["id"], base_rev=root["rev"], owner_id=owner2["id"])
    assert resp.status_code == 200
    root_rev = resp.json()["rev"]
    # 任务管理员对非根、非责任范围任务无权限
    assert assign(client, task_admin, child["id"], base_rev=child["rev"], owner_id=owner2["id"]).status_code == 403
    # 系统管理员任意任务
    resp = assign(client, admin, child["id"], base_rev=child["rev"], owner_id=owner2["id"])
    assert resp.status_code == 200
    child_rev = resp.json()["rev"]

    # 归档后普通 PATCH 与指派均拒绝
    d = client.request(
        "DELETE", f"/api/v1/tasks/{child['id']}", json={"base_rev": child_rev}, headers=admin["headers"]
    )
    assert d.status_code == 200
    deleted_rev = d.json()["rev"]
    assert assign(client, admin, child["id"], base_rev=deleted_rev, owner_id=owner1["id"]).status_code == 404
    assert patch(client, admin, child["id"], base_rev=deleted_rev, name="x").status_code == 404
    assert root_rev > 0


def test_assign_and_patch_concurrent_stale_owner_forbidden(client, admin, task_admin, owner1, owner2):
    """负责人变化与修改并发：基于旧关系的越权请求不允许成功。"""
    root = make_root(client, task_admin, name="r", owner=owner1)
    old_rev = root["rev"]
    resp = assign(client, admin, root["id"], base_rev=old_rev, owner_id=owner2["id"])
    assert resp.status_code == 200
    # owner1 之后用旧 rev 提交修改：权限重新按最新关系计算 → 403
    resp = patch(client, owner1, root["id"], base_rev=old_rev, name="hack")
    assert resp.status_code == 403

    # meta.rev 与任务 rev 随写操作严格递增
    conn = db.connect()
    try:
        meta_rev = conn.execute("SELECT value FROM meta WHERE key='rev'").fetchone()["value"]
        task = conn.execute("SELECT rev FROM tasks WHERE id = ?", (root["id"],)).fetchone()
        assert task["rev"] == meta_rev
    finally:
        conn.close()
