"""帮助文档与反馈留言接口测试：权限、校验、分页检索、审计与 rev。"""
from __future__ import annotations

from app import db


def _rev() -> int:
    conn = db.connect()
    try:
        return int(conn.execute("SELECT value FROM meta WHERE key = 'rev'").fetchone()["value"])
    finally:
        conn.close()


def _audit_count(entity_type: str | None = None) -> int:
    conn = db.connect()
    try:
        if entity_type is None:
            return int(conn.execute("SELECT COUNT(*) AS c FROM audit_log").fetchone()["c"])
        return int(
            conn.execute("SELECT COUNT(*) AS c FROM audit_log WHERE entity_type = ?", (entity_type,)).fetchone()["c"]
        )
    finally:
        conn.close()


def _auth(user: dict) -> dict:
    return user["headers"]


def test_help_requires_auth_and_admin(client, admin, task_admin, owner1):
    assert client.get("/api/v1/help").status_code == 401
    assert client.get("/api/v1/feedback").status_code == 401

    empty = client.get("/api/v1/help", headers=_auth(owner1))
    assert empty.status_code == 200
    assert empty.json() == {"help": None}

    for user in (task_admin, owner1):
        denied = client.patch(
            "/api/v1/admin/help",
            json={"title": "使用帮助", "content": "# 标题\n内容"},
            headers=_auth(user),
        )
        assert denied.status_code == 403
        assert denied.json()["error"]["code"] == "forbidden"


def test_help_save_update_noop_and_audit(client, admin, owner1):
    rev0 = _rev()
    audit0 = _audit_count("help")
    saved = client.patch(
        "/api/v1/admin/help",
        json={"title": "  使用帮助  ", "content": "# 帮助\n\n- 第一条"},
        headers=_auth(admin),
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["title"] == "使用帮助"
    assert body["content"] == "# 帮助\n\n- 第一条"
    assert body["updatedBy"] == admin["id"]
    assert body["updatedByName"] == "系统管理员"
    assert body["updatedAt"].endswith("Z")
    assert _rev() == rev0 + 1
    assert _audit_count("help") == audit0 + 1

    viewed = client.get("/api/v1/help", headers=_auth(owner1))
    assert viewed.status_code == 200
    assert viewed.json()["help"]["content"] == "# 帮助\n\n- 第一条"

    # 无变化不增 rev、不写审计
    rev1 = _rev()
    same = client.patch(
        "/api/v1/admin/help",
        json={"title": "使用帮助", "content": "# 帮助\n\n- 第一条"},
        headers=_auth(admin),
    )
    assert same.status_code == 200
    assert _rev() == rev1
    assert _audit_count("help") == audit0 + 1

    changed = client.patch(
        "/api/v1/admin/help",
        json={"title": "使用帮助 v2", "content": "# 帮助\n\n- 第一条\n- 第二条"},
        headers=_auth(admin),
    )
    assert changed.status_code == 200
    assert changed.json()["title"] == "使用帮助 v2"
    assert _rev() == rev1 + 1

    conn = db.connect()
    try:
        row = conn.execute("SELECT * FROM audit_log WHERE entity_type = 'help' ORDER BY id DESC LIMIT 1").fetchone()
    finally:
        conn.close()
    assert row["action"] == "help.update"
    assert row["entity_id"] == "1"
    assert row["note"] == "帮助文档已更新"
    assert "第二条" not in (row["changes"] or "")


def test_help_validation(client, admin):
    cases = [
        {"title": "   ", "content": "x"},
        {"title": "t", "content": "   "},
        {"title": "t" * 201, "content": "x"},
        {"title": "t", "content": "x" * 200001},
        {"title": "t", "content": "x", "extra": 1},
        {"title": "t"},
    ]
    for body in cases:
        resp = client.patch("/api/v1/admin/help", json=body, headers=_auth(admin))
        assert resp.status_code == 422, body


def test_feedback_create_list_filters_and_pagination(client, owner1, owner2, admin):
    created = client.post(
        "/api/v1/feedback",
        json={"title": "  希望增加导出  ", "content": "  台账能否支持按筛选导出  "},
        headers=_auth(owner1),
    )
    assert created.status_code == 201, created.text
    first = created.json()
    assert first["title"] == "希望增加导出"
    assert first["content"] == "台账能否支持按筛选导出"
    assert first["status"] == "open"
    assert first["authorId"] == owner1["id"]
    assert first["authorName"] == owner1["name"]
    assert first["closedAt"] is None and first["deletedAt"] is None

    second = client.post(
        "/api/v1/feedback",
        json={"title": "登录问题", "content": "Token 过期后提示不清晰 100% 复现"},
        headers=_auth(owner2),
    )
    assert second.status_code == 201
    third = client.post(
        "/api/v1/feedback",
        json={"title": "建议_筛选", "content": "增加快捷检索"},
        headers=_auth(owner1),
    )
    assert third.status_code == 201

    listed = client.get("/api/v1/feedback", headers=_auth(owner2))
    assert listed.status_code == 200
    data = listed.json()
    assert data["total"] == 3
    assert data["page"] == 1 and data["pageSize"] == 10 and data["totalPages"] == 1
    assert [item["id"] for item in data["items"]] == [third.json()["id"], second.json()["id"], first["id"]]

    page = client.get("/api/v1/feedback?page=2&page_size=2", headers=_auth(owner2)).json()
    assert page["total"] == 3 and page["totalPages"] == 2 and page["page"] == 2
    assert [item["id"] for item in page["items"]] == [first["id"]]

    by_keyword = client.get("/api/v1/feedback?keyword=快捷检索", headers=_auth(owner2)).json()
    assert by_keyword["total"] == 1 and by_keyword["items"][0]["id"] == third.json()["id"]

    by_author = client.get(f"/api/v1/feedback?author={owner2['name']}", headers=_auth(owner1)).json()
    assert by_author["total"] == 1 and by_author["items"][0]["id"] == second.json()["id"]

    by_date = client.get("/api/v1/feedback?date_from=2000-01-01&date_to=2000-01-02", headers=_auth(owner1)).json()
    assert by_date["total"] == 0 and by_date["totalPages"] == 0

    literal_percent = client.get("/api/v1/feedback?keyword=100%25", headers=_auth(owner1)).json()
    assert literal_percent["total"] == 1 and literal_percent["items"][0]["id"] == second.json()["id"]
    literal_underscore = client.get("/api/v1/feedback?keyword=%5F", headers=_auth(owner1)).json()
    assert literal_underscore["total"] == 1 and literal_underscore["items"][0]["id"] == third.json()["id"]

    bad_date = client.get("/api/v1/feedback?date_from=2026-13-01", headers=_auth(owner1))
    assert bad_date.status_code == 422 and bad_date.json()["error"]["code"] == "validation_error"
    bad_range = client.get("/api/v1/feedback?date_from=2026-12-02&date_to=2026-12-01", headers=_auth(owner1))
    assert bad_range.status_code == 422

    closed_only = client.get("/api/v1/feedback?status=closed", headers=_auth(admin)).json()
    assert closed_only["total"] == 0


def test_feedback_edit_own_and_validation(client, owner1, owner2, admin):
    created = client.post(
        "/api/v1/feedback", json={"title": "标题", "content": "内容"}, headers=_auth(owner1)
    ).json()
    feedback_id = created["id"]
    rev0 = _rev()

    edited = client.patch(
        f"/api/v1/feedback/{feedback_id}",
        json={"content": "修改后的内容"},
        headers=_auth(owner1),
    )
    assert edited.status_code == 200
    assert edited.json()["title"] == "标题"
    assert edited.json()["content"] == "修改后的内容"
    assert _rev() == rev0 + 1
    assert _audit_count("feedback") >= 2

    # 非作者（包括系统管理员）不能编辑他人留言
    for user in (owner2, admin):
        denied = client.patch(
            f"/api/v1/feedback/{feedback_id}", json={"title": "越权"}, headers=_auth(user)
        )
        assert denied.status_code == 403
        assert denied.json()["error"]["code"] == "forbidden"

    # 无变化不增 rev
    rev1 = _rev()
    same = client.patch(
        f"/api/v1/feedback/{feedback_id}", json={"title": "标题"}, headers=_auth(owner1)
    )
    assert same.status_code == 200
    assert _rev() == rev1

    for body in ({"title": "   "}, {"content": "   "}, {"title": None}, {}, {"title": "t" * 201}):
        resp = client.patch(f"/api/v1/feedback/{feedback_id}", json=body, headers=_auth(owner1))
        assert resp.status_code == 422, body

    missing = client.patch("/api/v1/feedback/999999", json={"title": "x"}, headers=_auth(owner1))
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "feedback_not_found"


def test_feedback_close_reopen_delete_permissions_and_audit(client, owner1, task_admin, admin):
    created = client.post(
        "/api/v1/feedback", json={"title": "待处理", "content": "问题描述"}, headers=_auth(owner1)
    ).json()
    feedback_id = created["id"]

    for user in (owner1, task_admin):
        assert client.post(f"/api/v1/feedback/{feedback_id}/close", headers=_auth(user)).status_code == 403
        assert client.post(f"/api/v1/feedback/{feedback_id}/reopen", headers=_auth(user)).status_code == 403
        assert client.delete(f"/api/v1/feedback/{feedback_id}", headers=_auth(user)).status_code == 403

    rev0 = _rev()
    closed = client.post(f"/api/v1/feedback/{feedback_id}/close", headers=_auth(admin))
    assert closed.status_code == 200
    assert closed.json()["status"] == "closed"
    assert closed.json()["closedAt"] is not None
    assert closed.json()["closedBy"] == admin["id"]
    assert _rev() == rev0 + 1

    # 已关闭仍允许作者编辑，状态不变
    edited = client.patch(
        f"/api/v1/feedback/{feedback_id}", json={"content": "补充说明"}, headers=_auth(owner1)
    )
    assert edited.status_code == 200
    assert edited.json()["status"] == "closed"

    rev1 = _rev()
    same_close = client.post(f"/api/v1/feedback/{feedback_id}/close", headers=_auth(admin))
    assert same_close.status_code == 200 and _rev() == rev1

    reopened = client.post(f"/api/v1/feedback/{feedback_id}/reopen", headers=_auth(admin))
    assert reopened.status_code == 200
    assert reopened.json()["status"] == "open"
    assert reopened.json()["closedAt"] is None and reopened.json()["closedBy"] is None

    rev2 = _rev()
    same_reopen = client.post(f"/api/v1/feedback/{feedback_id}/reopen", headers=_auth(admin))
    assert same_reopen.status_code == 200 and _rev() == rev2

    deleted = client.delete(f"/api/v1/feedback/{feedback_id}", headers=_auth(admin))
    assert deleted.status_code == 200
    assert deleted.json()["deletedAt"] is not None
    assert client.get("/api/v1/feedback", headers=_auth(owner1)).json()["total"] == 0
    assert client.patch(
        f"/api/v1/feedback/{feedback_id}", json={"title": "x"}, headers=_auth(owner1)
    ).status_code == 404
    assert client.post(f"/api/v1/feedback/{feedback_id}/close", headers=_auth(admin)).status_code == 404
    assert client.delete(f"/api/v1/feedback/{feedback_id}", headers=_auth(admin)).status_code == 404

    conn = db.connect()
    try:
        actions = [
            row["action"]
            for row in conn.execute(
                "SELECT action FROM audit_log WHERE entity_type = 'feedback' AND entity_id = ? ORDER BY id",
                (str(feedback_id),),
            ).fetchall()
        ]
    finally:
        conn.close()
    assert actions == [
        "feedback.create",
        "feedback.close",
        "feedback.update",
        "feedback.reopen",
        "feedback.delete",
    ]


def test_feedback_validation_and_admin_audit_query(client, owner1, admin):
    for body in ({"title": "", "content": "x"}, {"title": "t", "content": "   "}, {"title": "t"}, {"title": "t", "content": "x", "extra": 1}):
        resp = client.post("/api/v1/feedback", json=body, headers=_auth(owner1))
        assert resp.status_code == 422, body

    created = client.post(
        "/api/v1/feedback", json={"title": "审计测试", "content": "内容"}, headers=_auth(owner1)
    ).json()
    audit = client.get("/api/v1/admin/audit?entity_type=feedback", headers=_auth(admin))
    assert audit.status_code == 200
    assert any(row["entityId"] == str(created["id"]) for row in audit.json()["audit"])
    denied = client.get("/api/v1/admin/audit?entity_type=feedback", headers=_auth(owner1))
    assert denied.status_code == 403


def test_system_admin_display_name_anonymized(client, admin, owner1):
    created = client.post(
        "/api/v1/feedback", json={"title": "管理员留言", "content": "内容"}, headers=_auth(admin)
    )
    assert created.status_code == 201
    item = created.json()
    assert item["authorName"] == "系统管理员"
    assert admin["name"] != "系统管理员"

    by_author = client.get("/api/v1/feedback", params={"author": "系统管理员"}, headers=_auth(owner1)).json()
    assert by_author["total"] == 1 and by_author["items"][0]["id"] == item["id"]

    closed = client.post(f"/api/v1/feedback/{item['id']}/close", headers=_auth(admin))
    assert closed.status_code == 200
    audit = client.get("/api/v1/admin/audit?entity_type=feedback", headers=_auth(admin)).json()["audit"]
    assert audit and all(row["actorName"] == "系统管理员" for row in audit)
    assert all(admin["name"] != row["actorName"] for row in audit)
