"""回归：FastAPI 同步依赖与路由可能在不同 AnyIO 线程创建、使用、关闭同一连接。"""
from __future__ import annotations

import threading

from app import db


def test_connection_usable_and_closable_from_other_thread(tmp_path):
    conn = db.connect(str(tmp_path / "cross.db"))
    errors: list[BaseException] = []

    def worker() -> None:
        try:
            assert conn.execute("SELECT 1").fetchone()[0] == 1
        except BaseException as exc:
            errors.append(exc)
        finally:
            try:
                conn.close()
            except BaseException as exc:
                errors.append(exc)

    thread = threading.Thread(target=worker)
    thread.start()
    thread.join()
    assert not errors
