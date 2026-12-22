from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends

from ..auth import get_current_user

router = APIRouter(prefix="/api/v1")


@router.get("/me")
def get_me(user: sqlite3.Row = Depends(get_current_user)) -> dict:
    return {"id": user["id"], "name": user["name"], "role": user["role"]}
