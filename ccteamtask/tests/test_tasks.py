"""M2 集成测试：任务 CRUD、权限矩阵、审计、归档恢复、乐观锁与事务。"""
from __future__ import annotations

import itertools

import pytest

from app import db
from app.services import audit_service, task_service

_CODE_SEQ = itertools.count(1)


def _auto_code() -> str:
    return f"T-{next(_CODE_SEQ)}"


def create(client, user, **body):
    return client.post("/api/v1/tasks", json=body, headers=user["headers"])


def patch(client, user, task_id, **body):
    return client.patch(f"/api/v1/tasks/{task_id}", json=body, headers=user["headers"])


def delete(client, user, task_id, base_rev):
    return client.request(
        "DELETE", f"/api/v1/tasks/{task_id}", json={"base_rev": base_rev}, headers=user["headers"]
    )


def restore(client, user, task_id, base_rev):
    return client.post(
        f"/api/v1/tasks/{task_id}/restore", json={"base_rev": base_rev}, headers=user["headers"]
    )


def purge(client, user, task_id, base_rev):
    return client.request(
        "DELETE", f"/api/v1/archive/{task_id}", json={"base_rev": base_rev}, headers=user["headers"]
    )


def make_root(client, creator, name="root", owner=None, **extra):
    if owner is not None:
        extra["owner_id"] = owner["id"]
    extra.setdefault("code", _auto_code())
    resp = create(client, creator, name=name, **extra)
    assert resp.status_code == 201, resp.text
    return resp.json()


def make_child(client, user, parent_id, name="child", **extra):
    extra.setdefault("code", _auto_code())
    resp = create(client, user, name=name, parent_id=parent_id, **extra)
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_create_root_permissions_and_code_sequence(client, admin, task_admin, owner1):
    r1 = create(client, task_admin, code="SP-01", name="A")
    assert r1.status_code == 201, r1.text
    assert r1.json()["code"] == "SP-01"
    assert r1.json()["ownerId"] == task_admin["id"]
    assert r1.json()["id"].startswith("T-") and len(r1.json()["id"]) == 19

    r2 = create(client, admin, code="  SP-02  ", name="B", owner_id=owner1["id"])
    assert r2.status_code == 201
    assert r2.json()["code"] == "SP-02"
    assert r2.json()["ownerId"] == owner1["id"]

    denied = create(client, owner1, code="SP-03", name="C")
    assert denied.status_code == 403
    assert denied.json()["error"]["code"] == "forbidden"

    # 系统管理员未指定负责人时不能默认成为负责人
    invalid = create(client, admin, code="SP-04", name="D")
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "invalid_owner"

    # 任务ID由前端提交，服务端校验必填、非空与唯一
    assert create(client, task_admin, name="no-code").status_code == 422
    assert create(client, task_admin, code="   ", name="blank-code").status_code == 422
    duplicate = create(client, task_admin, code="SP-01", name="dup-code")
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["code"] == "task_code_exists"


def test_create_child_permissions_and_codes(client, admin, task_admin, owner1, owner2):
    root = make_root(client, task_admin, name="root", owner=owner1, code="SP-01")
    # 负责人本人在 own 父任务下建子任务，可指定任意 active 非管理员负责人
    c1 = make_child(client, owner1, root["id"], name="c1", owner_id=owner2["id"], code="SP-01-01")
    assert c1["code"] == "SP-01-01"
    assert c1["ownerId"] == owner2["id"]

    # owner2 负责 c1，在 c1 下建子任务成功
    c2 = create(client, owner2, code="SP-01-01-01", name="c2", parent_id=c1["id"])
    assert c2.status_code == 201
    assert c2.json()["code"] == "SP-01-01-01"

    # owner2 在 root 下建子任务：既非 own 也非 under → 403
    forbidden = create(client, owner2, code="SP-01-02", name="sib", parent_id=root["id"])
    assert forbidden.status_code == 403

    # 任务管理员在他人根任务下建子任务：非 own/under → 403
    denied_admin = create(client, task_admin, code="SP-01-03", name="x", parent_id=root["id"])
    assert denied_admin.status_code == 403

    # 系统管理员可在任意父任务下建子任务
    c3 = create(client, admin, code="SP-01-02", name="c3", parent_id=root["id"], owner_id=task_admin["id"])
    assert c3.status_code == 201
    assert c3.json()["code"] == "SP-01-02"

    # 任务管理员在 own 父任务下建子任务并指定负责人
    troot = make_root(client, task_admin, name="troot", code="PM-01")
    tchild = make_child(client, task_admin, troot["id"], name="tchild", owner_id=owner2["id"], code="PM-01-01")
    assert tchild["code"] == "PM-01-01"
    assert tchild["ownerId"] == owner2["id"]

    # 父任务不存在
    assert create(client, admin, code="X-01", name="x", parent_id="T-20261224-Z2345672", owner_id=owner1["id"]).status_code == 404

    # 删除后任务ID仍保留在表中，重复提交被拒绝
    parent = make_root(client, task_admin, name="tr", code="PM-02")
    k1 = make_child(client, task_admin, parent["id"], name="k1", code="PM-02-01")
    assert delete(client, task_admin, k1["id"], k1["rev"]).status_code == 200
    duplicate = create(client, task_admin, code="PM-02-01", name="k2", parent_id=parent["id"])
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["code"] == "task_code_exists"
    k2 = make_child(client, task_admin, parent["id"], name="k2", code="PM-02-02")
    assert k2["code"] == "PM-02-02"


def test_modify_permission_matrix(client, admin, task_admin, owner1, owner2):
    root = make_root(client, task_admin, name="root", owner=owner1)
    c1 = make_child(client, owner1, root["id"], name="c1", owner_id=owner2["id"])
    c2 = make_child(client, owner1, root["id"], name="c2")

    # owner1 修改 own 任务
    resp = patch(client, owner1, root["id"], base_rev=root["rev"], name="root2")
    assert resp.status_code == 200
    assert resp.json()["name"] == "root2"
    root_rev = resp.json()["rev"]

    # owner1 修改后代（under）
    resp = patch(client, owner1, c1["id"], base_rev=c1["rev"], progress="50%")
    assert resp.status_code == 200
    assert resp.json()["progress"] == "50%"
    c1_rev = resp.json()["rev"]

    # owner1 修改自己负责的 c2（own）
    resp = patch(client, owner1, c2["id"], base_rev=c2["rev"], name="c2-new")
    assert resp.status_code == 200
    c2_rev = resp.json()["rev"]

    # owner2 修改非责任范围的 root：拒绝 403
    resp = patch(client, owner2, root["id"], base_rev=root_rev, name="hack")
    assert resp.status_code == 403
    assert resp.json()["error"]["code"] == "forbidden"

    # owner2 修改自己负责的 c1 成功
    resp = patch(client, owner2, c1["id"], base_rev=c1_rev, progress="80%")
    assert resp.status_code == 200
    c1_rev = resp.json()["rev"]

    # 任务管理员可管理所有根任务节点本身（即使非 own）
    resp = patch(client, task_admin, root["id"], base_rev=root_rev, name="root-by-admin")
    assert resp.status_code == 200
    assert resp.json()["name"] == "root-by-admin"
    root_rev = resp.json()["rev"]

    # 任务管理员修改责任范围外的普通非根任务拒绝
    resp = patch(client, task_admin, c2["id"], base_rev=c2_rev, name="x")
    assert resp.status_code == 403

    # 系统管理员可修改任意未删除任务
    resp = patch(client, admin, c2["id"], base_rev=c2_rev, name="x-by-admin")
    assert resp.status_code == 200

    # owner1 修改他人负责的根任务拒绝
    other_root = make_root(client, task_admin, name="other", owner=owner2)
    assert patch(client, owner1, other_root["id"], base_rev=other_root["rev"], name="hack").status_code == 403

    # 普通用户可查看全部任务与历史
    listing = client.get("/api/v1/tasks?since=0", headers=owner2["headers"])
    assert listing.status_code == 200
    assert len(listing.json()["tasks"]) == 4
    assert client.get(f"/api/v1/tasks/{root['id']}/history", headers=owner2["headers"]).status_code == 200
    # 使用过的更新仍是最新 rev
    assert c1_rev > 0 and root_rev > 0


def test_patch_whitelist_and_only_changed_fields(client, admin, task_admin, owner1):
    root = make_root(client, task_admin, name="n", owner=owner1, planned_date="2026-12-31", workload=2.5)
    for illegal in (
        {"owner_id": 99},
        {"id": 999},
        {"parent_id": 123},
        {"deleted_at": "2026-01-01"},
        {"delete_batch": "b"},
        {"rev": 999},
        {"created_by": 1},
    ):
        resp = patch(client, owner1, root["id"], base_rev=root["rev"], **illegal)
        assert resp.status_code == 422, illegal
    tasks = client.get("/api/v1/tasks?since=0", headers=admin["headers"]).json()["tasks"]
    unchanged = next(t for t in tasks if t["id"] == root["id"])
    assert unchanged["ownerId"] == owner1["id"]
    assert unchanged["rev"] == root["rev"]

    # 修改只记录实际变化字段
    resp = patch(
        client, owner1, root["id"], base_rev=root["rev"], status="进行中", planned_date="2026-12-31"
    )
    assert resp.status_code == 200
    assert resp.json()["rev"] == root["rev"] + 1
    history = client.get(f"/api/v1/tasks/{root['id']}/history", headers=owner1["headers"]).json()["history"]
    update_entry = next(h for h in history if h["action"] == "update")
    assert update_entry["changes"] == {"status": ["待启动", "进行中"]}

    # 无实际变化的 PATCH 不增加 rev 与审计
    rev_before = resp.json()["rev"]
    resp2 = patch(client, owner1, root["id"], base_rev=rev_before, name="n")
    assert resp2.status_code == 200
    assert resp2.json()["rev"] == rev_before
    history2 = client.get(f"/api/v1/tasks/{root['id']}/history", headers=owner1["headers"]).json()["history"]
    assert len(history2) == len(history)

    # 非法值
    assert patch(client, owner1, root["id"], base_rev=rev_before, status="bad").status_code == 422
    assert patch(client, owner1, root["id"], base_rev=rev_before, planned_date="2026/01/01").status_code == 422
    assert patch(client, owner1, root["id"], base_rev=rev_before, name=None).status_code == 422
    assert patch(client, owner1, root["id"], base_rev=rev_before, workload=-1).status_code == 422


def test_patch_code_update_uniqueness_and_validation(client, admin, task_admin, owner1):
    a = make_root(client, task_admin, name="a", owner=owner1)
    b = make_root(client, task_admin, name="b", owner=owner1)
    # 非法值
    assert patch(client, owner1, a["id"], base_rev=a["rev"], code="   ").status_code == 422
    assert patch(client, owner1, a["id"], base_rev=a["rev"], code=None).status_code == 422
    assert patch(client, owner1, a["id"], base_rev=a["rev"], code="X" * 101).status_code == 422
    # 与其他任务（含已归档任务）任务ID重复
    dup = patch(client, owner1, a["id"], base_rev=a["rev"], code=b["code"])
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "task_code_exists"
    archived = delete(client, owner1, b["id"], b["rev"])
    assert archived.status_code == 200
    dup_archived = patch(client, owner1, a["id"], base_rev=a["rev"], code=b["code"])
    assert dup_archived.status_code == 409

    # 成功修改（裁剪首尾空格），写入审计与历史
    ok = patch(client, owner1, a["id"], base_rev=a["rev"], code="  NEW-CODE  ")
    assert ok.status_code == 200
    assert ok.json()["code"] == "NEW-CODE"
    assert ok.json()["rev"] > a["rev"]
    history = client.get(f"/api/v1/tasks/{a['id']}/history", headers=owner1["headers"]).json()["history"]
    entry = next(h for h in history if h["action"] == "update")
    assert entry["changes"] == {"code": [a["code"], "NEW-CODE"]}
    assert entry["entityLabel"] == "NEW-CODE"

    # 无实际变化不增加 rev 与审计
    same = patch(client, owner1, a["id"], base_rev=ok.json()["rev"], code="NEW-CODE")
    assert same.status_code == 200
    assert same.json()["rev"] == ok.json()["rev"]
    history2 = client.get(f"/api/v1/tasks/{a['id']}/history", headers=owner1["headers"]).json()["history"]
    assert len(history2) == len(history)


def test_audit_create_and_history_order(client, admin, task_admin, owner1, owner2):
    root = make_root(client, task_admin, name="first", owner=owner1)
    child = make_child(client, owner1, root["id"], name="second")
    resp = patch(client, owner2, child["id"], base_rev=child["rev"], progress="p1")
    assert resp.status_code == 403
    resp = patch(client, owner1, child["id"], base_rev=child["rev"], progress="p1")
    assert resp.status_code == 200
    history = client.get(f"/api/v1/tasks/{child['id']}/history", headers=owner1["headers"]).json()["history"]
    assert [h["action"] for h in history] == ["update", "create"]
    create_entry = history[-1]
    assert create_entry["changes"]["name"] == [None, "second"]
    assert create_entry["changes"]["owner_id"] == [None, owner1["id"]]
    assert create_entry["actorId"] == owner1["id"]
    assert create_entry["actorName"] == "owner1"
    assert create_entry["entityLabel"] == child["code"]

    # 普通 API 不存在修改/删除审计入口
    assert client.delete("/api/v1/admin/audit", headers=admin["headers"]).status_code == 405
    assert client.patch("/api/v1/admin/audit", json={}, headers=admin["headers"]).status_code == 405


def test_optimistic_lock_conflict_returns_latest(client, admin, task_admin, owner1, owner2):
    root = make_root(client, task_admin, name="v1", owner=owner1)
    first = patch(client, owner1, root["id"], base_rev=root["rev"], name="v2")
    assert first.status_code == 200

    # 权限校验先于乐观锁：越权 + 旧版本返回 403
    forbidden = patch(client, owner2, root["id"], base_rev=0, name="hack")
    assert forbidden.status_code == 403

    conflict = patch(client, admin, root["id"], base_rev=root["rev"], name="v3")
    assert conflict.status_code == 409
    body = conflict.json()
    assert body["error"]["code"] == "rev_conflict"
    assert body["task"]["name"] == "v2"
    assert body["task"]["rev"] == first.json()["rev"]
    assert body["task"]["id"] == root["id"]

    # 使用最新 rev 重试成功
    retry = patch(client, admin, root["id"], base_rev=first.json()["rev"], name="v3")
    assert retry.status_code == 200
    assert retry.json()["name"] == "v3"


def test_archive_single_and_restore(client, admin, task_admin, owner1):
    root = make_root(client, task_admin, name="single", owner=owner1)
    since_before = client.get("/api/v1/tasks?since=0", headers=admin["headers"]).json()["rev"]

    # base_rev 冲突
    stale = delete(client, owner1, root["id"], root["rev"] + 5)
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "rev_conflict"

    resp = delete(client, owner1, root["id"], root["rev"])
    assert resp.status_code == 200
    archived = resp.json()
    assert archived["deletedAt"] is not None
    assert archived["deletedBy"] == owner1["id"]
    assert archived["deleteBatch"]

    active = client.get("/api/v1/tasks?since=0", headers=admin["headers"]).json()["tasks"]
    assert all(t["id"] != root["id"] for t in active)
    delta = client.get(f"/api/v1/tasks?since={since_before}", headers=admin["headers"]).json()["tasks"]
    tomb = next(t for t in delta if t["id"] == root["id"])
    assert tomb["deletedAt"] is not None

    # 归档任务不可修改/不可建子任务
    assert patch(client, owner1, root["id"], base_rev=archived["rev"], name="x").status_code == 404
    assert create(client, owner1, code="SP-ARCH-01", name="child", parent_id=root["id"]).status_code == 409

    # 可查归档列表与历史
    archive_list = client.get("/api/v1/archive", headers=owner1["headers"]).json()["tasks"]
    assert any(t["id"] == root["id"] for t in archive_list)
    history = client.get(f"/api/v1/tasks/{root['id']}/history", headers=owner1["headers"])
    assert history.status_code == 200
    assert history.json()["history"][0]["action"] == "archive"

    # 恢复 rev 冲突
    bad = restore(client, owner1, root["id"], root["rev"])
    assert bad.status_code == 409
    assert bad.json()["error"]["code"] == "rev_conflict"

    # 恢复
    ok = restore(client, owner1, root["id"], archived["rev"])
    assert ok.status_code == 200
    restored = ok.json()
    assert restored["deletedAt"] is None
    assert restored["deleteBatch"] is None
    assert restored["rev"] > archived["rev"]
    assert any(
        t["id"] == root["id"]
        for t in client.get("/api/v1/tasks?since=0", headers=owner1["headers"]).json()["tasks"]
    )
    history = client.get(f"/api/v1/tasks/{root['id']}/history", headers=owner1["headers"]).json()["history"]
    assert history[0]["action"] == "restore"
    again = restore(client, owner1, root["id"], restored["rev"])
    assert again.status_code == 409
    assert all(
        t["id"] != root["id"]
        for t in client.get("/api/v1/archive", headers=owner1["headers"]).json()["tasks"]
    )


def test_archive_subtree_same_batch_and_restore(client, task_admin, owner1):
    root = make_root(client, task_admin, name="r", owner=owner1)
    c = make_child(client, owner1, root["id"], name="c")
    g = make_child(client, owner1, c["id"], name="g")

    resp = delete(client, owner1, root["id"], root["rev"])
    assert resp.status_code == 200
    batch = resp.json()["deleteBatch"]
    conn = db.connect()
    try:
        rows = conn.execute("SELECT * FROM tasks WHERE delete_batch = ?", (batch,)).fetchall()
        assert {r["id"] for r in rows} == {root["id"], c["id"], g["id"]}
        assert all(r["rev"] == resp.json()["rev"] for r in rows)
        audit = conn.execute(
            "SELECT * FROM audit_log WHERE entity_type='task' AND entity_id=? AND action='archive'",
            (root["id"],),
        ).fetchall()
        assert len(audit) == 1
        assert "3" in audit[0]["note"]
    finally:
        conn.close()

    restored = restore(client, owner1, root["id"], resp.json()["rev"])
    assert restored.status_code == 200
    assert restored.json()["deletedAt"] is None
    active_ids = {t["id"] for t in client.get("/api/v1/tasks?since=0", headers=owner1["headers"]).json()["tasks"]}
    assert {root["id"], c["id"], g["id"]}.issubset(active_ids)


def test_archive_permission_and_no_partial_delete(client, admin, task_admin, owner1, owner2):
    root = make_root(client, task_admin, name="r", owner=owner1)
    c = make_child(client, owner1, root["id"], name="c", owner_id=owner2["id"])

    # owner2 无权归档不属于其责任的根任务（虽然负责其中子节点）→ 整体 403
    resp = delete(client, owner2, root["id"], root["rev"])
    assert resp.status_code == 403
    active_ids = {t["id"] for t in client.get("/api/v1/tasks?since=0", headers=admin["headers"]).json()["tasks"]}
    assert {root["id"], c["id"]}.issubset(active_ids)

    # 任务管理员归档非根子树：c 由 owner2 负责，task_admin 不在责任范围 → 403
    resp = delete(client, task_admin, c["id"], c["rev"])
    assert resp.status_code == 403
    active_ids = {t["id"] for t in client.get("/api/v1/tasks?since=0", headers=admin["headers"]).json()["tasks"]}
    assert {root["id"], c["id"]}.issubset(active_ids)

    # 任务管理员归档根任务允许整树归档
    resp = delete(client, task_admin, root["id"], root["rev"])
    assert resp.status_code == 200
    assert resp.json()["deleteBatch"]

    # 系统管理员可归档任意子树
    other = make_root(client, task_admin, name="r2", owner=owner1)
    oc = make_child(client, owner1, other["id"], name="c2", owner_id=owner2["id"])
    resp = delete(client, admin, other["id"], other["rev"])
    assert resp.status_code == 200
    del_ids = {t["id"] for t in client.get("/api/v1/tasks?since=0", headers=admin["headers"]).json()["tasks"]}
    assert other["id"] not in del_ids and oc["id"] not in del_ids

    # owner2 归档自己负责的子任务成功
    r3 = make_root(client, task_admin, name="r3", owner=owner1)
    c3 = make_child(client, owner1, r3["id"], name="c3", owner_id=owner2["id"])
    assert delete(client, owner2, c3["id"], c3["rev"]).status_code == 200


def test_restore_blocked_when_parent_still_deleted(client, task_admin, owner1):
    root = make_root(client, task_admin, name="r", owner=owner1)
    c = make_child(client, owner1, root["id"], name="c")

    d_child = delete(client, owner1, c["id"], c["rev"])
    assert d_child.status_code == 200
    child_archived = d_child.json()

    d_root = delete(client, owner1, root["id"], root["rev"])
    assert d_root.status_code == 200
    root_archived = d_root.json()

    resp = restore(client, owner1, c["id"], child_archived["rev"])
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "parent_deleted"

    assert restore(client, owner1, root["id"], root_archived["rev"]).status_code == 200
    assert restore(client, owner1, c["id"], child_archived["rev"]).status_code == 200


def test_archive_list_filtered_by_permission(client, admin, task_admin, owner1, owner2):
    o1_task = make_root(client, task_admin, name="o1", owner=owner1)
    d1 = delete(client, owner1, o1_task["id"], o1_task["rev"]).json()
    o2_task = make_root(client, task_admin, name="o2", owner=owner2)
    d2 = delete(client, owner2, o2_task["id"], o2_task["rev"]).json()

    o1_list = {t["id"] for t in client.get("/api/v1/archive", headers=owner1["headers"]).json()["tasks"]}
    o2_list = {t["id"] for t in client.get("/api/v1/archive", headers=owner2["headers"]).json()["tasks"]}
    admin_list = {t["id"] for t in client.get("/api/v1/archive", headers=admin["headers"]).json()["tasks"]}
    tadmin_list = {t["id"] for t in client.get("/api/v1/archive", headers=task_admin["headers"]).json()["tasks"]}

    assert o1_list == {o1_task["id"]}
    assert o2_list == {o2_task["id"]}
    assert {o1_task["id"], o2_task["id"]}.issubset(admin_list)
    assert {o1_task["id"], o2_task["id"]}.issubset(tadmin_list)

    assert restore(client, owner2, o1_task["id"], d1["rev"]).status_code == 403
    assert restore(client, owner1, o2_task["id"], d2["rev"]).status_code == 403


def test_purge_archived_child_only_removes_itself_and_parent_removes_subtree(client, admin, task_admin, owner1):
    root = make_root(client, task_admin, name="purge-root", owner=owner1)
    child = make_child(client, owner1, root["id"], name="purge-child")
    sibling = make_child(client, owner1, root["id"], name="purge-sibling")
    archived = delete(client, owner1, root["id"], root["rev"]).json()
    rev_before = client.get("/api/v1/tasks?since=0", headers=admin["headers"]).json()["rev"]

    # 彻底删除子任务仅影响该子任务，父任务与兄弟子任务仍保留在归档中
    resp = purge(client, owner1, child["id"], archived["rev"])
    assert resp.status_code == 200, resp.text
    payload = resp.json()
    assert payload == {"taskId": child["id"], "code": child["code"], "purgedCount": 1}

    archive_ids = {t["id"] for t in client.get("/api/v1/archive", headers=admin["headers"]).json()["tasks"]}
    assert child["id"] not in archive_ids
    assert {root["id"], sibling["id"]}.issubset(archive_ids)
    active_ids = {t["id"] for t in client.get("/api/v1/tasks?since=0", headers=admin["headers"]).json()["tasks"]}
    assert child["id"] not in active_ids
    assert client.get(f"/api/v1/tasks/{child['id']}/history", headers=owner1["headers"]).status_code == 404

    conn = db.connect()
    try:
        assert conn.execute("SELECT 1 FROM tasks WHERE id = ?", (child["id"],)).fetchone() is None
        assert conn.execute("SELECT 1 FROM tasks WHERE id IN (?, ?)", (root["id"], sibling["id"])).fetchone() is not None
        audit = conn.execute(
            "SELECT * FROM audit_log WHERE entity_type='task' AND entity_id=? AND action='purge'",
            (child["id"],),
        ).fetchall()
        assert len(audit) == 1
        assert "1" in audit[0]["note"]
    finally:
        conn.close()

    assert client.get("/api/v1/tasks?since=0", headers=admin["headers"]).json()["rev"] > rev_before

    # 彻底删除父任务时连同其下剩余子任务一并删除
    resp2 = purge(client, owner1, root["id"], archived["rev"])
    assert resp2.status_code == 200, resp2.text
    assert resp2.json() == {"taskId": root["id"], "code": root["code"], "purgedCount": 2}
    archive_ids = {t["id"] for t in client.get("/api/v1/archive", headers=admin["headers"]).json()["tasks"]}
    assert not ({root["id"], sibling["id"]} & archive_ids)
    assert client.get(f"/api/v1/tasks/{root['id']}/history", headers=owner1["headers"]).status_code == 404

    conn = db.connect()
    try:
        assert conn.execute("SELECT 1 FROM tasks WHERE id IN (?, ?)", (root["id"], sibling["id"])).fetchone() is None
        audit = conn.execute(
            "SELECT * FROM audit_log WHERE entity_type='task' AND entity_id=? AND action='purge'",
            (root["id"],),
        ).fetchall()
        assert len(audit) == 1
        assert "2" in audit[0]["note"]
    finally:
        conn.close()

    reused = create(client, admin, code=root["code"], name="reuse-code", owner_id=owner1["id"])
    assert reused.status_code == 201, reused.text


def test_purge_includes_archived_descendants_outside_batch(client, task_admin, owner1):
    root = make_root(client, task_admin, name="r", owner=owner1)
    child = make_child(client, owner1, root["id"], name="c")
    grandchild = make_child(client, owner1, child["id"], name="g")

    child_archived = delete(client, owner1, child["id"], child["rev"])
    assert child_archived.status_code == 200
    root_archived = delete(client, owner1, root["id"], root["rev"])
    assert root_archived.status_code == 200

    resp = purge(client, owner1, root["id"], root_archived.json()["rev"])
    assert resp.status_code == 200, resp.text
    assert resp.json()["purgedCount"] == 3
    archive_ids = {t["id"] for t in client.get("/api/v1/archive", headers=owner1["headers"]).json()["tasks"]}
    assert not ({root["id"], child["id"], grandchild["id"]} & archive_ids)


def test_purge_validation_and_permissions(client, task_admin, owner1, owner2):
    root = make_root(client, task_admin, name="r", owner=owner1)
    child = make_child(client, owner1, root["id"], name="c")

    assert purge(client, owner1, root["id"], root["rev"]).status_code == 409
    assert purge(client, owner1, "T-20000101-MISSING", 1).status_code == 404

    archived = delete(client, owner1, root["id"], root["rev"]).json()
    stale = purge(client, owner1, root["id"], archived["rev"] + 5)
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "rev_conflict"
    assert stale.json()["task"]["id"] == root["id"]

    forbidden = purge(client, owner2, root["id"], archived["rev"])
    assert forbidden.status_code == 403
    assert forbidden.json()["error"]["code"] == "forbidden"
    archive_ids = {t["id"] for t in client.get("/api/v1/archive", headers=owner1["headers"]).json()["tasks"]}
    assert {root["id"], child["id"]}.issubset(archive_ids)

    ok = purge(client, owner1, root["id"], archived["rev"])
    assert ok.status_code == 200
    assert ok.json()["purgedCount"] == 2


def test_transaction_rolls_back_on_audit_failure(client, admin, task_admin, owner1, monkeypatch):
    root = make_root(client, task_admin, name="tx", owner=owner1)
    conn = db.connect()
    try:
        before_meta = conn.execute("SELECT value FROM meta WHERE key='rev'").fetchone()["value"]
        before_audit = conn.execute("SELECT COUNT(*) AS c FROM audit_log").fetchone()["c"]
    finally:
        conn.close()

    def boom(*args, **kwargs):
        raise RuntimeError("audit failure")

    original_write_audit = audit_service.write_audit
    monkeypatch.setattr(audit_service, "write_audit", boom)
    conn = db.connect()
    try:
        from app.models import TaskPatch

        with pytest.raises(RuntimeError):
            task_service.patch_task(
                conn, owner1, root["id"], TaskPatch(base_rev=root["rev"], name="changed")
            )
        row = conn.execute("SELECT * FROM tasks WHERE id = ?", (root["id"],)).fetchone()
        assert row["name"] == "tx"
        assert row["rev"] == root["rev"]
        assert conn.execute("SELECT value FROM meta WHERE key='rev'").fetchone()["value"] == before_meta
        assert conn.execute("SELECT COUNT(*) AS c FROM audit_log").fetchone()["c"] == before_audit
    finally:
        conn.close()

    monkeypatch.setattr(audit_service, "write_audit", original_write_audit)
    ok = patch(client, owner1, root["id"], base_rev=root["rev"], name="changed")
    assert ok.status_code == 200
    assert ok.json()["name"] == "changed"
