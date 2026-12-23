"""真实 HTTP 冒烟：启动 uvicorn 子进程，验证 /health、登录、任务写操作与 CORS 配置。"""
from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def test_real_uvicorn_flow(tmp_path):
    env = dict(os.environ)
    env["DB_PATH"] = str(tmp_path / "smoke.db")
    env["CORS_ORIGINS"] = "https://app.example.test"
    env["HOST"] = "127.0.0.1"
    cwd = str(Path(__file__).resolve().parent.parent)

    init = subprocess.run(
        [sys.executable, "-m", "app.cli", "init-admin", "--name", "root"],
        cwd=cwd, env=env, capture_output=True, text=True, encoding="utf-8",
    )
    assert init.returncode == 0, init.stderr
    token = init.stdout.strip().split(": ")[-1]
    assert token.startswith("cct_")

    port = _free_port()
    env["PORT"] = str(port)
    proc = subprocess.Popen(
        [sys.executable, "-m", "app"],
        cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
    )
    try:
        base = f"http://127.0.0.1:{port}"
        deadline = time.time() + 20
        while time.time() < deadline:
            try:
                r = httpx.get(f"{base}/health", timeout=1.0)
                if r.status_code == 200:
                    break
            except httpx.HTTPError:
                time.sleep(0.2)
        else:
            raise AssertionError("uvicorn did not become ready")

        assert httpx.get(f"{base}/health").json() == {"status": "ok"}
        headers = {"Authorization": f"Bearer {token}"}
        me = httpx.get(f"{base}/api/v1/me", headers=headers)
        assert me.status_code == 200 and me.json()["role"] == "system_admin"

        # CORS 预检：白名单来源允许，非白名单不返回 ACAO
        pre = httpx.options(
            f"{base}/api/v1/me",
            headers={"Origin": "https://app.example.test", "Access-Control-Request-Method": "GET"},
        )
        assert pre.headers.get("access-control-allow-origin") == "https://app.example.test"
        denied = httpx.options(
            f"{base}/api/v1/me",
            headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
        )
        assert denied.headers.get("access-control-allow-origin") is None

        # 创建用户 → 新 Token 登录 → 建任务 → 指派 → 归档 → 恢复 → 历史
        created = httpx.post(
            f"{base}/api/v1/admin/users",
            json={"name": "worker", "role": "task_owner"},
            headers=headers,
        )
        assert created.status_code == 201
        worker_token = created.json()["token"]
        worker = {"Authorization": f"Bearer {worker_token}"}
        task = httpx.post(
            f"{base}/api/v1/tasks",
            json={"code": "SP-01", "name": "冒烟任务", "owner_id": created.json()["user"]["id"]},
            headers=headers,
        )
        assert task.status_code == 201
        task = task.json()
        assert task["code"] == "SP-01" and task["ownerId"] == created.json()["user"]["id"]

        patched = httpx.patch(
            f"{base}/api/v1/tasks/{task['id']}",
            json={"base_rev": task["rev"], "status": "进行中"},
            headers=worker,
        )
        assert patched.status_code == 200
        task = patched.json()

        archived = httpx.request(
            "DELETE", f"{base}/api/v1/tasks/{task['id']}", json={"base_rev": task["rev"]}, headers=worker
        )
        assert archived.status_code == 200
        assert archived.json()["deletedAt"] is not None
        archive_list = httpx.get(f"{base}/api/v1/archive", headers=worker)
        assert any(t["id"] == task["id"] for t in archive_list.json()["tasks"])

        restored = httpx.post(
            f"{base}/api/v1/tasks/{task['id']}/restore",
            json={"base_rev": archived.json()["rev"]},
            headers=worker,
        )
        assert restored.status_code == 200
        history = httpx.get(f"{base}/api/v1/tasks/{task['id']}/history", headers=worker)
        actions = [h["action"] for h in history.json()["history"]]
        assert actions[0] == "restore" and "archive" in actions and "update" in actions and "create" in actions
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
