"""命令行管理工具：init-admin / reset-admin / delete-admin（Token 明文仅打印一次）。"""
from __future__ import annotations

import argparse
import sys

from . import auth, db
from .services import audit_service


class CliError(Exception):
    pass


def init_admin(name: str) -> str:
    db.init_db()
    conn = db.connect()
    try:
        with db.write_tx(conn):
            existing = conn.execute(
                "SELECT id FROM users WHERE role = 'system_admin' AND status <> 'deleted' LIMIT 1"
            ).fetchone()
            if existing is not None:
                raise CliError("已存在系统管理员，拒绝重复初始化")
            token = auth.generate_token()
            now = db.utc_now()
            cur = conn.execute(
                "INSERT INTO users (name, role, status, token_hash, token_prefix, token_status, created_at, updated_at)"
                " VALUES (?, 'system_admin', 'active', ?, ?, 'active', ?, ?)",
                (name, auth.hash_token(token), auth.token_prefix(token), now, now),
            )
            user_id = int(cur.lastrowid)
            db.bump_rev(conn)
            audit_service.write_audit(
                conn,
                actor_id=user_id,
                actor_name=name,
                action="user.create",
                entity_type="user",
                entity_id=user_id,
                entity_label=name,
                changes={"name": [None, name], "role": [None, "system_admin"]},
                at=now,
            )
            return token
    finally:
        conn.close()


def reset_admin(name: str) -> str:
    db.init_db()
    conn = db.connect()
    try:
        with db.write_tx(conn):
            row = conn.execute(
                "SELECT * FROM users WHERE name = ? AND role = 'system_admin' AND status = 'active'",
                (name,),
            ).fetchone()
            if row is None:
                raise CliError("未找到启用状态的系统管理员")
            token = auth.generate_token()
            now = db.utc_now()
            conn.execute(
                "UPDATE users SET token_hash = ?, token_prefix = ?, token_status = 'active',"
                " token_reset_at = ?, updated_at = ? WHERE id = ?",
                (auth.hash_token(token), auth.token_prefix(token), now, now, row["id"]),
            )
            db.bump_rev(conn)
            audit_service.write_audit(
                conn,
                actor_id=row["id"],
                actor_name=row["name"],
                action="user.reset_token",
                entity_type="user",
                entity_id=row["id"],
                entity_label=row["name"],
                changes={"token_status": [row["token_status"], "active"]},
                at=now,
            )
            return token
    finally:
        conn.close()


def delete_admin(name: str) -> None:
    """软删除系统管理员并清除其 Token（保留任务与审计），随后可重新 init-admin。"""
    db.init_db()
    conn = db.connect()
    try:
        with db.write_tx(conn):
            row = conn.execute(
                "SELECT * FROM users WHERE name = ? AND role = 'system_admin' AND status <> 'deleted'",
                (name,),
            ).fetchone()
            if row is None:
                raise CliError("未找到可删除的系统管理员")
            now = db.utc_now()
            conn.execute(
                "UPDATE users SET status = 'deleted', token_hash = NULL, token_prefix = NULL,"
                " token_status = 'none', updated_at = ? WHERE id = ?",
                (now, row["id"]),
            )
            db.bump_rev(conn)
            audit_service.write_audit(
                conn,
                actor_id=row["id"],
                actor_name=row["name"],
                action="user.delete",
                entity_type="user",
                entity_id=row["id"],
                entity_label=row["name"],
                changes={"status": [row["status"], "deleted"]},
                note="CLI delete-admin",
                at=now,
            )
    finally:
        conn.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="ccteamtask", description="团队任务台账后端管理命令")
    sub = parser.add_subparsers(dest="command", required=True)
    p_init = sub.add_parser("init-admin", help="初始化首个系统管理员")
    p_init.add_argument("--name", required=True)
    p_reset = sub.add_parser("reset-admin", help="重置系统管理员 Token")
    p_reset.add_argument("--name", required=True)
    p_delete = sub.add_parser("delete-admin", help="删除系统管理员（软删除），之后可重新 init-admin")
    p_delete.add_argument("--name", required=True)
    args = parser.parse_args(argv)
    try:
        if args.command == "init-admin":
            token = init_admin(args.name)
        elif args.command == "reset-admin":
            token = reset_admin(args.name)
        else:
            delete_admin(args.name)
            print(f"已删除系统管理员: {args.name}；可运行 init-admin --name <名字> 重新创建")
            return 0
    except CliError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(f"Token（仅显示一次，请立即保存）: {token}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
