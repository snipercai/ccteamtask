from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app import auth, db
from app.main import create_app


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "test.db"))
    monkeypatch.setenv("BACKUP_ENABLED", "false")
    app = create_app()
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def make_user(client):
    def _make(name: str, role: str, status: str = "active", token_status: str = "active") -> dict:
        token = auth.generate_token()
        conn = db.connect()
        try:
            now = db.utc_now()
            with db.write_tx(conn):
                cur = conn.execute(
                    "INSERT INTO users (name, role, status, token_hash, token_prefix, token_status,"
                    " created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    (name, role, status, auth.hash_token(token), auth.token_prefix(token), token_status, now, now),
                )
                user_id = int(cur.lastrowid)
        finally:
            conn.close()
        return {
            "id": user_id,
            "name": name,
            "role": role,
            "token": token,
            "headers": {"Authorization": f"Bearer {token}"},
        }

    return _make


@pytest.fixture()
def admin(make_user):
    return make_user("admin", "system_admin")


@pytest.fixture()
def task_admin(make_user):
    return make_user("taskadmin", "task_admin")


@pytest.fixture()
def owner1(make_user):
    return make_user("owner1", "task_owner")


@pytest.fixture()
def owner2(make_user):
    return make_user("owner2", "task_owner")
