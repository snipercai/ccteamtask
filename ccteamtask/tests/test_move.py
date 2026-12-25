"""任务移动集成测试：/move 权限、审计、乐观锁、防环与边界。"""
from __future__ import annotations


def create(client, user, **body):
    return client.post("/api/v1/tasks", json=body, headers=user["headers"])


def move(client, user, task_id, **body):
    return client.post(f"/api/v1/tasks/{task_id}/move", json=body, headers=user["headers"])


def make_root(client, creator, name, owner=None, **extra):
    if owner is not None:
        extra["owner_id"] = owner["id"]
    extra.setdefault("code", f"T-{name}")
    resp = create(client, creator, name=name, **extra)
    assert resp.status_code == 201, resp.text
    return resp.json()


def make_child(client, user, parent_id, name, **extra):
    extra.setdefault("code", f"T-{name}")
    resp = create(client, user, name=name, parent_id=parent_id, **extra)
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_move_success_audit_subtree_and_noop(client, admin, task_admin, owner1):
    root1 = make_root(client, task_admin, "r1", owner=owner1)
    root2 = make_root(client, task_admin, "r2", owner=owner1)
    child = make_child(client, owner1, root1["id"], "c1")
    grandchild = make_child(client, owner1, child["id"], "g1")

    resp = move(client, owner1, child["id"], base_rev=child["rev"], parent_id=root2["id"])
    assert resp.status_code == 200, resp.text
    updated = resp.json()
    assert updated["parentId"] == root2["id"]
    assert updated["code"] == child["code"]
    assert updated["rev"] > child["rev"]

    history = client.get(f"/api/v1/tasks/{child['id']}/history", headers=admin["headers"]).json()["history"]
    entry = history[0]
    assert entry["action"] == "update"
    assert entry["changes"] == {"parent_id": [root1["id"], root2["id"]]}
    assert entry["actorId"] == owner1["id"]

    # 子树随任务整体移动：后代 parentId 不变
    tasks = client.get("/api/v1/tasks?since=0", headers=admin["headers"]).json()["tasks"]
    by_id = {t["id"]: t for t in tasks}
    assert by_id[grandchild["id"]]["parentId"] == child["id"]

    # 移动到当前上级：无变化，不增 rev、不写审计
    same = move(client, owner1, child["id"], base_rev=updated["rev"], parent_id=root2["id"])
    assert same.status_code == 200
    assert same.json()["rev"] == updated["rev"]
    history2 = client.get(f"/api/v1/tasks/{child['id']}/history", headers=admin["headers"]).json()["history"]
    assert len(history2) == len(history)

    # 旧 base_rev → 409 并附最新行
    conflict = move(client, owner1, child["id"], base_rev=child["rev"], parent_id=root1["id"])
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "rev_conflict"
    assert conflict.json()["task"]["parentId"] == root2["id"]


def test_move_root_and_permission_matrix(client, admin, task_admin, owner1, owner2):
    root1 = make_root(client, task_admin, "r1", owner=owner1)
    child = make_child(client, owner1, root1["id"], "c1")
    other_root = make_root(client, task_admin, "other", owner=owner2)
    other_child = make_child(client, owner2, other_root["id"], "oc1")

    # 任务负责人不能移到根（需可建根任务）
    denied_root = move(client, owner1, child["id"], base_rev=child["rev"], parent_id=None)
    assert denied_root.status_code == 403
    assert denied_root.json()["error"]["code"] == "forbidden"

    # 无权限用户不能移动他人任务
    denied_other = move(client, owner2, child["id"], base_rev=child["rev"], parent_id=other_root["id"])
    assert denied_other.status_code == 403

    # 可修改任务但对新上级无建子任务权限 → 403
    denied_parent = move(client, owner1, child["id"], base_rev=child["rev"], parent_id=other_root["id"])
    assert denied_parent.status_code == 403

    # 任务管理员不能移动责任范围外的非根任务
    denied_admin = move(client, task_admin, child["id"], base_rev=child["rev"], parent_id=root1["id"])
    assert denied_admin.status_code == 403

    # 任务管理员可将自己责任范围内的子任务移到根
    t_root = make_root(client, task_admin, "tr", owner=task_admin)
    t_child = make_child(client, task_admin, t_root["id"], "tc")
    promoted = move(client, task_admin, t_child["id"], base_rev=t_child["rev"], parent_id=None)
    assert promoted.status_code == 200, promoted.text
    assert promoted.json()["parentId"] is None

    # 系统管理员可移动任意任务到任意上级
    by_admin = move(client, admin, other_child["id"], base_rev=other_child["rev"], parent_id=root1["id"])
    assert by_admin.status_code == 200, by_admin.text
    assert by_admin.json()["parentId"] == root1["id"]


def test_move_invalid_parent_and_archived_cases(client, admin, task_admin, owner1):
    root = make_root(client, task_admin, "r", owner=owner1)
    child = make_child(client, owner1, root["id"], "c")
    grandchild = make_child(client, owner1, child["id"], "g")

    # 不存在的上级
    missing = move(client, owner1, child["id"], base_rev=child["rev"], parent_id="T-20261224-Z2345672")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "parent_not_found"

    # 移入自身或后代 → 409 invalid_parent
    self_move = move(client, admin, child["id"], base_rev=child["rev"], parent_id=child["id"])
    assert self_move.status_code == 409
    assert self_move.json()["error"]["code"] == "invalid_parent"
    cycle = move(client, admin, root["id"], base_rev=root["rev"], parent_id=grandchild["id"])
    assert cycle.status_code == 409
    assert cycle.json()["error"]["code"] == "invalid_parent"

    # 已归档上级 → 409 parent_archived
    archived_parent = make_root(client, task_admin, "arch", owner=owner1)
    archived = client.request(
        "DELETE",
        f"/api/v1/tasks/{archived_parent['id']}",
        json={"base_rev": archived_parent["rev"]},
        headers=admin["headers"],
    )
    assert archived.status_code == 200
    resp = move(client, admin, child["id"], base_rev=child["rev"], parent_id=archived_parent["id"])
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "parent_archived"

    # 已归档目标任务 → 404 task_not_found
    archived_target = client.request(
        "DELETE",
        f"/api/v1/tasks/{grandchild['id']}",
        json={"base_rev": grandchild["rev"]},
        headers=admin["headers"],
    )
    assert archived_target.status_code == 200
    resp = move(client, admin, grandchild["id"], base_rev=grandchild["rev"], parent_id=root["id"])
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "task_not_found"


def test_move_request_validation(client, admin, task_admin, owner1):
    root = make_root(client, task_admin, "r", owner=owner1)
    child = make_child(client, owner1, root["id"], "c")

    assert move(client, owner1, child["id"], parent_id=root["id"]).status_code == 422
    assert move(client, owner1, child["id"], base_rev=child["rev"], parent_id=root["id"], extra=1).status_code == 422
    # PATCH 仍拒绝直接改 parent_id
    resp = client.patch(
        f"/api/v1/tasks/{child['id']}",
        json={"base_rev": child["rev"], "parent_id": root["id"]},
        headers=owner1["headers"],
    )
    assert resp.status_code == 422
