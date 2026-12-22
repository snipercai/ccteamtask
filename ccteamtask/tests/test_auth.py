from __future__ import annotations

from app import auth, cli, db


def _create_via_api(client, admin, name="alice", role="task_owner"):
    resp = client.post(
        "/api/v1/admin/users",
        json={"name": name, "role": role},
        headers=admin["headers"],
    )
    assert resp.status_code == 201
    data = resp.json()
    return data["user"], data["token"], {"Authorization": f"Bearer {data['token']}"}


def test_me_with_valid_token(client, admin):
    resp = client.get("/api/v1/me", headers=admin["headers"])
    assert resp.status_code == 200
    assert resp.json() == {"id": admin["id"], "name": "admin", "role": "system_admin"}


def test_missing_or_invalid_token_401(client):
    assert client.get("/api/v1/me").status_code == 401
    assert client.get("/api/v1/me", headers={"Authorization": "Bearer cct_invalid"}).status_code == 401
    resp = client.get("/api/v1/me", headers={"Authorization": "Basic abc"})
    assert resp.status_code == 401
    assert resp.json()["error"]["code"] == "unauthorized"


def test_disabled_token_and_user_status_rejected(client, make_user):
    disabled_token_user = make_user("t1", "task_owner", token_status="disabled")
    assert client.get("/api/v1/me", headers=disabled_token_user["headers"]).status_code == 401

    disabled_user = make_user("t2", "task_owner", status="disabled")
    assert client.get("/api/v1/me", headers=disabled_user["headers"]).status_code == 401

    deleted_user = make_user("t3", "task_owner", status="deleted", token_status="none")
    assert client.get("/api/v1/me", headers=deleted_user["headers"]).status_code == 401


def test_non_admin_forbidden_on_admin_api(client, task_admin, owner1):
    for user in (task_admin, owner1):
        assert client.get("/api/v1/admin/audit", headers=user["headers"]).status_code == 403
        resp = client.post(
            "/api/v1/admin/users", json={"name": "x", "role": "task_owner"}, headers=user["headers"]
        )
        assert resp.status_code == 403
        assert resp.json()["error"]["code"] == "forbidden"
        assert client.delete(f"/api/v1/admin/users/{user['id']}", headers=user["headers"]).status_code == 403
        assert client.post(f"/api/v1/admin/users/{user['id']}/token/reset", headers=user["headers"]).status_code == 403


def test_create_user_returns_token_once_and_stores_hash_only(client, admin):
    user, token, headers = _create_via_api(client, admin)
    assert token.startswith("cct_")
    assert user["role"] == "task_owner"
    assert "token" not in user
    assert "tokenHash" not in user
    assert user["tokenStatus"] == "active"
    assert user["tokenPrefix"] == token[:8]

    # 后续查询不再返回明文或哈希
    listing = client.get("/api/v1/users", headers=admin["headers"])
    assert listing.status_code == 200
    body = listing.text
    assert token not in body
    assert auth.hash_token(token) not in body
    users = listing.json()["users"]
    alice = next(u for u in users if u["id"] == user["id"])
    assert alice["tokenPrefix"] == token[:8]

    # 普通用户看不到 Token 状态字段
    other = client.get("/api/v1/users", headers=headers)
    assert other.status_code == 200
    alice_view = next(u for u in other.json()["users"] if u["id"] == user["id"])
    assert "tokenStatus" not in alice_view
    assert "tokenPrefix" not in alice_view

    # 数据库只存哈希与前缀
    conn = db.connect()
    try:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        assert row["token_hash"] == auth.hash_token(token)
        assert row["token_hash"] != token
        assert row["token_prefix"] == token[:8]
    finally:
        conn.close()

    # 审计不含明文或哈希
    audit = client.get("/api/v1/admin/audit", headers=admin["headers"])
    assert audit.status_code == 200
    assert token not in audit.text
    assert auth.hash_token(token) not in audit.text
    actions = [a["action"] for a in audit.json()["audit"]]
    assert "user.create" in actions


def test_user_disable_and_enable_via_patch(client, admin):
    user, _, headers = _create_via_api(client, admin, "bob")
    assert client.get("/api/v1/me", headers=headers).status_code == 200

    resp = client.patch(f"/api/v1/admin/users/{user['id']}", json={"status": "disabled"}, headers=admin["headers"])
    assert resp.status_code == 200
    assert resp.json()["user"]["status"] == "disabled"
    assert client.get("/api/v1/me", headers=headers).status_code == 401

    resp = client.patch(f"/api/v1/admin/users/{user['id']}", json={"status": "active"}, headers=admin["headers"])
    assert resp.status_code == 200
    assert client.get("/api/v1/me", headers=headers).status_code == 200

    audit = client.get("/api/v1/admin/audit", headers=admin["headers"]).json()["audit"]
    actions = [a["action"] for a in audit]
    assert "user.disable" in actions
    assert "user.enable" in actions


def test_token_reset_invalidates_old_token(client, admin):
    user, old_token, old_headers = _create_via_api(client, admin, "carol")
    resp = client.post(f"/api/v1/admin/users/{user['id']}/token/reset", headers=admin["headers"])
    assert resp.status_code == 200
    new_token = resp.json()["token"]
    assert new_token.startswith("cct_")
    assert new_token != old_token
    assert client.get("/api/v1/me", headers=old_headers).status_code == 401
    assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {new_token}"}).status_code == 200

    audit = client.get("/api/v1/admin/audit", headers=admin["headers"])
    assert "user.reset_token" in [a["action"] for a in audit.json()["audit"]]
    assert old_token not in audit.text
    assert new_token not in audit.text


def test_token_disable_enable_delete(client, admin):
    user, token, headers = _create_via_api(client, admin, "dave")

    resp = client.post(f"/api/v1/admin/users/{user['id']}/token/disable", headers=admin["headers"])
    assert resp.status_code == 200
    assert resp.json()["user"]["tokenStatus"] == "disabled"
    assert client.get("/api/v1/me", headers=headers).status_code == 401

    resp = client.post(f"/api/v1/admin/users/{user['id']}/token/enable", headers=admin["headers"])
    assert resp.status_code == 200
    assert resp.json()["user"]["tokenStatus"] == "active"
    assert client.get("/api/v1/me", headers=headers).status_code == 200

    resp = client.delete(f"/api/v1/admin/users/{user['id']}/token", headers=admin["headers"])
    assert resp.status_code == 200
    assert resp.json()["user"]["tokenStatus"] == "none"
    assert resp.json()["user"]["tokenPrefix"] is None
    assert client.get("/api/v1/me", headers=headers).status_code == 401
    # 无 Token 时禁用返回 409
    assert client.post(f"/api/v1/admin/users/{user['id']}/token/disable", headers=admin["headers"]).status_code == 409

    # 删除后可重新重置出可用 Token
    resp = client.post(f"/api/v1/admin/users/{user['id']}/token/reset", headers=admin["headers"])
    assert resp.status_code == 200
    new_headers = {"Authorization": f"Bearer {resp.json()['token']}"}
    assert client.get("/api/v1/me", headers=new_headers).status_code == 200

    audit = client.get("/api/v1/admin/audit", headers=admin["headers"]).text
    conn = db.connect()
    try:
        stored = conn.execute("SELECT token_hash FROM users WHERE id = ?", (user["id"],)).fetchone()["token_hash"]
    finally:
        conn.close()
    assert stored and stored not in audit
    assert token not in audit


def test_rename_role_and_unique_name(client, admin):
    user, _, headers = _create_via_api(client, admin, "erin")
    resp = client.patch(
        f"/api/v1/admin/users/{user['id']}",
        json={"name": "erin2", "role": "task_admin"},
        headers=admin["headers"],
    )
    assert resp.status_code == 200
    assert resp.json()["user"]["name"] == "erin2"
    assert resp.json()["user"]["role"] == "task_admin"
    assert client.get("/api/v1/me", headers=headers).json()["name"] == "erin2"

    # 重名拒绝
    _create_via_api(client, admin, "frank")
    resp = client.patch(
        f"/api/v1/admin/users/{user['id']}", json={"name": "frank"}, headers=admin["headers"]
    )
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "name_taken"

    # 空更新无副作用返回 200
    resp = client.patch(f"/api/v1/admin/users/{user['id']}", json={}, headers=admin["headers"])
    assert resp.status_code == 200

    # null 字段拒绝（422）
    resp = client.patch(f"/api/v1/admin/users/{user['id']}", json={"name": None}, headers=admin["headers"])
    assert resp.status_code == 422


def test_last_active_system_admin_protected(client, admin, make_user):
    other_admin = make_user("admin2", "system_admin")

    # 仅剩一个时拒绝禁用/降级/删除
    resp = client.patch(
        f"/api/v1/admin/users/{admin['id']}", json={"status": "disabled"}, headers=other_admin["headers"]
    )
    assert resp.status_code == 200
    # 此时 admin 被禁用，other_admin 成为最后一个 active 管理员
    resp = client.patch(
        f"/api/v1/admin/users/{other_admin['id']}", json={"status": "disabled"}, headers=other_admin["headers"]
    )
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "last_admin"
    resp = client.patch(
        f"/api/v1/admin/users/{other_admin['id']}", json={"role": "task_admin"}, headers=other_admin["headers"]
    )
    assert resp.status_code == 409
    resp = client.delete(f"/api/v1/admin/users/{other_admin['id']}", headers=other_admin["headers"])
    assert resp.status_code == 409


def test_delete_user_soft_delete_and_blocks_when_owning_tasks(client, admin, make_user):
    user, token, headers = _create_via_api(client, admin, "grace")
    # 直接插入一条该用户负责的未归档任务
    conn = db.connect()
    try:
        now = db.utc_now()
        with db.write_tx(conn):
            conn.execute(
                "INSERT INTO tasks (code, name, status, owner_id, rev, created_by, created_at, updated_by, updated_at)"
                " VALUES ('1', 't', '待启动', ?, 1, ?, ?, ?, ?)",
                (user["id"], admin["id"], now, admin["id"], now),
            )
    finally:
        conn.close()
    resp = client.delete(f"/api/v1/admin/users/{user['id']}", headers=admin["headers"])
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "user_owns_tasks"

    # 归档该任务后可删除用户（软删除，行仍存在）
    conn = db.connect()
    try:
        with db.write_tx(conn):
            conn.execute("UPDATE tasks SET deleted_at = ?", (db.utc_now(),))
    finally:
        conn.close()
    resp = client.delete(f"/api/v1/admin/users/{user['id']}", headers=admin["headers"])
    assert resp.status_code == 200
    assert resp.json()["user"]["status"] == "deleted"
    assert client.get("/api/v1/me", headers=headers).status_code == 401
    conn = db.connect()
    try:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        assert row is not None
        assert row["status"] == "deleted"
        assert row["token_hash"] is None
        assert row["token_status"] == "none"
    finally:
        conn.close()
    audit = client.get("/api/v1/admin/audit", headers=admin["headers"]).json()["audit"]
    assert "user.delete" in [a["action"] for a in audit]


def test_assignable_directory_filters_active_non_admin(client, admin, owner1, make_user):
    make_user("disabled_owner", "task_owner", status="disabled")
    make_user("admin2", "system_admin")
    resp = client.get("/api/v1/users?assignable=true", headers=owner1["headers"])
    assert resp.status_code == 200
    names = [u["name"] for u in resp.json()["users"]]
    assert names == ["owner1"]
    roles = {u["role"] for u in resp.json()["users"]}
    assert "system_admin" not in roles

    full = client.get("/api/v1/users", headers=owner1["headers"])
    assert full.status_code == 200
    assert len(full.json()["users"]) >= 3


def test_cli_init_admin_and_reject_second(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "cli.db"))
    assert cli.main(["init-admin", "--name", "root"]) == 0
    out = capsys.readouterr().out
    assert "cct_" in out
    assert out.count("cct_") == 1
    token = out.strip().split(": ")[-1]

    assert cli.main(["init-admin", "--name", "root2"]) == 1
    captured = capsys.readouterr()
    assert "已存在系统管理员" in captured.err
    assert "cct_" not in captured.out

    # 初始化出的 Token 可实际认证，且库里不存明文
    from fastapi.testclient import TestClient
    from app.main import create_app

    with TestClient(create_app()) as client:
        me = client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})
        assert me.status_code == 200
        assert me.json()["role"] == "system_admin"
    conn = db.connect()
    try:
        row = conn.execute("SELECT token_hash FROM users WHERE name = 'root'").fetchone()
        assert row["token_hash"] == auth.hash_token(token)
        assert token not in row["token_hash"]
    finally:
        conn.close()

    # reset-admin 旧 Token 失效
    assert cli.main(["reset-admin", "--name", "root"]) == 0
    new_out = capsys.readouterr().out
    new_token = new_out.strip().split(": ")[-1]
    assert new_token.startswith("cct_")
    assert new_token != token
    with TestClient(create_app()) as client:
        assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401
        assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {new_token}"}).status_code == 200


def test_cors_default_allows_any_origin(client, monkeypatch):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    from fastapi.testclient import TestClient
    from app.main import create_app

    with TestClient(create_app()) as c:
        preflight = c.options(
            "/api/v1/me",
            headers={
                "Origin": "http://any.example.test",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization",
            },
        )
        assert preflight.status_code == 200
        assert preflight.headers.get("access-control-allow-origin") == "*"
        get_resp = c.get("/api/v1/me", headers={"Origin": "http://any.example.test"})
        assert get_resp.headers.get("access-control-allow-origin") == "*"


def test_cli_delete_admin_then_reinit(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "cli_delete.db"))
    assert cli.main(["init-admin", "--name", "oldroot"]) == 0
    old_token = capsys.readouterr().out.strip().split(": ")[-1]

    from fastapi.testclient import TestClient
    from app.main import create_app

    with TestClient(create_app()) as client:
        assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {old_token}"}).status_code == 200

    # 删除不存在的管理员返回 1
    assert cli.main(["delete-admin", "--name", "nobody"]) == 1
    assert "未找到可删除的系统管理员" in capsys.readouterr().err

    assert cli.main(["delete-admin", "--name", "oldroot"]) == 0
    out = capsys.readouterr().out
    assert "已删除系统管理员" in out
    assert "cct_" not in out

    # 旧 Token 失效，旧管理员行保留为 deleted 且无 Token 哈希
    with TestClient(create_app()) as client:
        assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {old_token}"}).status_code == 401
    conn = db.connect()
    try:
        old_row = conn.execute("SELECT * FROM users WHERE name = 'oldroot'").fetchone()
        assert old_row["status"] == "deleted"
        assert old_row["role"] == "system_admin"
        assert old_row["token_hash"] is None
        assert old_row["token_status"] == "none"
    finally:
        conn.close()

    # 删除后可以重新初始化（同名或新名均可），审计保留
    assert cli.main(["init-admin", "--name", "newroot"]) == 0
    new_token = capsys.readouterr().out.strip().split(": ")[-1]
    with TestClient(create_app()) as client:
        me = client.get("/api/v1/me", headers={"Authorization": f"Bearer {new_token}"})
        assert me.status_code == 200
        assert me.json()["name"] == "newroot"
        audit = client.get("/api/v1/admin/audit", headers={"Authorization": f"Bearer {new_token}"}).json()["audit"]
        actions = [a["action"] for a in audit]
        assert "user.delete" in actions and "user.create" in actions
        assert old_token not in client.get("/api/v1/admin/audit", headers={"Authorization": f"Bearer {new_token}"}).text
