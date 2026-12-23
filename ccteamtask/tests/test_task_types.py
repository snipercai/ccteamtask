"""全局任务类型元数据接口测试：预置、增删、权限、引用保护、审计与 rev。"""
from __future__ import annotations

from app import db

PRESET_CODES = ["DS", "PO", "PD", "DT", "PM", "SP", "OM", "TM", "CP", "GA", "IM"]
PRESET_NAMES = [
    "数据安全",
    "平台运维",
    "平台研发",
    "传输通道",
    "项目管理",
    "专项任务",
    "运营管理",
    "团队管理",
    "党建纪检",
    "综合事务",
    "个人事务",
]


def list_types(client, user):
    return client.get("/api/v1/task-types", headers=user["headers"])


def create_type(client, user, code, name):
    return client.post("/api/v1/task-types", json={"code": code, "name": name}, headers=user["headers"])


def update_type(client, user, code, payload):
    return client.patch(f"/api/v1/task-types/{code}", json=payload, headers=user["headers"])


def delete_type(client, user, code):
    return client.request("DELETE", f"/api/v1/task-types/{code}", headers=user["headers"])


def current_rev():
    conn = db.connect()
    try:
        return int(conn.execute("SELECT value FROM meta WHERE key = 'rev'").fetchone()["value"])
    finally:
        conn.close()


def test_presets_seeded_and_list_for_all_roles(client, admin, task_admin, owner1):
    for user in (admin, task_admin, owner1):
        resp = list_types(client, user)
        assert resp.status_code == 200, resp.text
        types = resp.json()["taskTypes"]
        assert [t["code"] for t in types] == PRESET_CODES
        assert [t["name"] for t in types] == PRESET_NAMES
        assert set(types[0].keys()) == {"id", "code", "name", "createdBy", "createdAt"}


def test_create_and_delete_type_with_audit_and_rev(client, admin, task_admin, owner1):
    rev_before = current_rev()
    resp = create_type(client, task_admin, "qa", "质量保障")
    assert resp.status_code == 201, resp.text
    dto = resp.json()
    assert dto["code"] == "QA"
    assert dto["name"] == "质量保障"
    assert dto["createdBy"] == task_admin["id"]
    assert current_rev() == rev_before + 1

    dup = create_type(client, admin, "QA", "重复")
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "task_type_exists"
    assert current_rev() == rev_before + 1

    bad = create_type(client, admin, "TOOLONG", "编码过长")
    assert bad.status_code == 422
    bad_name = create_type(client, admin, "ZZ", "   ")
    assert bad_name.status_code == 422

    # task_owner 无管理权限
    denied = create_type(client, owner1, "ZZ", "无权")
    assert denied.status_code == 403
    denied_delete = delete_type(client, owner1, "QA")
    assert denied_delete.status_code == 403

    audit_before = current_rev()
    deleted = delete_type(client, admin, "QA")
    assert deleted.status_code == 200, deleted.text
    assert deleted.json()["code"] == "QA"
    assert current_rev() == audit_before + 1
    codes = [t["code"] for t in list_types(client, owner1).json()["taskTypes"]]
    assert "QA" not in codes

    missing = delete_type(client, admin, "QA")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "task_type_not_found"

    audits = client.get(
        "/api/v1/admin/audit", params={"entity_type": "task_type"}, headers=admin["headers"]
    )
    assert audits.status_code == 200, audits.text
    rows = audits.json()["audit"]
    actions = [(r["action"], r["entityLabel"]) for r in rows]
    assert ("task_type.create", "QA") in actions
    assert ("task_type.delete", "QA") in actions


def test_delete_in_use_blocked_then_allowed_after_archive(client, admin, task_admin, owner1):
    create_type(client, admin, "QA", "质量保障")
    task = client.post(
        "/api/v1/tasks",
        json={"code": "QA-01", "name": "使用类型的任务", "task_type": "QA", "owner_id": owner1["id"]},
        headers=task_admin["headers"],
    )
    assert task.status_code == 201, task.text
    task_dto = task.json()

    blocked = delete_type(client, admin, "QA")
    assert blocked.status_code == 409
    body = blocked.json()
    assert body["error"]["code"] == "task_type_in_use"
    assert body["count"] == 1

    archived = client.request(
        "DELETE",
        f"/api/v1/tasks/{task_dto['id']}",
        json={"base_rev": task_dto["rev"]},
        headers=admin["headers"],
    )
    assert archived.status_code == 200, archived.text

    ok = delete_type(client, admin, "QA")
    assert ok.status_code == 200, ok.text


def test_update_type_name_and_code_with_audit_and_rev(client, admin, task_admin, owner1):
    rev_before = current_rev()
    renamed = update_type(client, task_admin, "ds", {"name": "  数据合规  "})
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["code"] == "DS"
    assert renamed.json()["name"] == "数据合规"
    assert current_rev() == rev_before + 1

    # 无实际变化不写审计、不自增 rev
    same = update_type(client, task_admin, "DS", {"name": "数据合规"})
    assert same.status_code == 200
    assert current_rev() == rev_before + 1

    # 参数校验与权限
    assert update_type(client, admin, "DS", {}).status_code == 422
    assert update_type(client, admin, "DS", {"name": "   "}).status_code == 422
    assert update_type(client, admin, "DS", {"code": "TOOLONG"}).status_code == 422
    assert update_type(client, owner1, "DS", {"name": "无权"}).status_code == 403
    missing = update_type(client, admin, "ZZ", {"name": "不存在"})
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "task_type_not_found"

    # 修改编码：目标编码重复 409；无活动引用时允许修改
    create_type(client, admin, "QA", "质量保障")
    dup = update_type(client, admin, "QA", {"code": "DS"})
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "task_type_exists"
    changed = update_type(client, admin, "qa", {"code": "ql", "name": "质量"})
    assert changed.status_code == 200, changed.text
    assert (changed.json()["code"], changed.json()["name"]) == ("QL", "质量")
    codes = [t["code"] for t in list_types(client, owner1).json()["taskTypes"]]
    assert "QA" not in codes and "QL" in codes

    audits = client.get(
        "/api/v1/admin/audit", params={"entity_type": "task_type"}, headers=admin["headers"]
    )
    rows = audits.json()["audit"]
    update_rows = [r for r in rows if r["action"] == "task_type.update"]
    assert any(r["entityLabel"] == "DS" and r["changes"]["name"] == ["数据安全", "数据合规"] for r in update_rows)
    assert any(r["entityLabel"] == "QL" and r["changes"]["code"] == ["QA", "QL"] for r in update_rows)


def test_update_code_blocked_when_active_tasks_refer(client, admin, owner1):
    task = client.post(
        "/api/v1/tasks",
        json={"code": "DS-01", "name": "引用类型任务", "task_type": "DS", "owner_id": owner1["id"]},
        headers=admin["headers"],
    )
    assert task.status_code == 201, task.text
    blocked = update_type(client, admin, "DS", {"code": "DX"})
    assert blocked.status_code == 409
    assert blocked.json()["error"]["code"] == "task_type_in_use"
    assert blocked.json()["count"] == 1

    # 仅改名称允许
    renamed = update_type(client, admin, "DS", {"name": "数据安全2"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "数据安全2"


def test_delete_blocked_for_legacy_type_value(client, admin, owner1):
    create_type(client, admin, "QA", "质量保障")
    task = client.post(
        "/api/v1/tasks",
        json={"code": "QA-02", "name": "旧格式", "task_type": "质量保障(QA)", "owner_id": owner1["id"]},
        headers=admin["headers"],
    )
    assert task.status_code == 201, task.text
    blocked = delete_type(client, admin, "QA")
    assert blocked.status_code == 409
    assert blocked.json()["error"]["code"] == "task_type_in_use"
