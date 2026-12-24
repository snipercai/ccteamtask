"""进程内数据库访问门控：恢复整库期间短暂阻止新访问并等待在途访问结束。"""
from __future__ import annotations

import threading
from contextlib import contextmanager

_condition = threading.Condition()
_active = 0
_maintenance = False


@contextmanager
def shared():
    """普通数据库访问租约；恢复维护期间等待。"""
    global _active
    with _condition:
        while _maintenance:
            _condition.wait()
        _active += 1
    try:
        yield
    finally:
        with _condition:
            _active -= 1
            if _active == 0:
                _condition.notify_all()


@contextmanager
def exclusive():
    """恢复独占租约：进入维护模式并等待所有普通访问结束。"""
    global _maintenance
    with _condition:
        while _maintenance:
            _condition.wait()
        _maintenance = True
        while _active > 0:
            _condition.wait()
    try:
        yield
    finally:
        with _condition:
            _maintenance = False
            _condition.notify_all()
