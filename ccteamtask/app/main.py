"""FastAPI 应用入口：CORS、异常映射、路由注册、启动迁移。"""
from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import config, db
from .errors import ApiError
from .routes import archive, audit, me, task_types, tasks, users


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.init_db()
    yield


def create_app() -> FastAPI:
    app = FastAPI(title="CCTeamTask API", version="0.1.0", lifespan=lifespan)

    origins = config.cors_origins()
    if origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=origins,
            allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=["Authorization", "Content-Type"],
            allow_credentials=False,
        )

    @app.exception_handler(ApiError)
    async def handle_api_error(_request: Request, exc: ApiError):
        body = {"error": {"code": exc.code, "message": exc.message}}
        body.update(exc.extra)
        return JSONResponse(status_code=exc.status_code, content=body)

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_request: Request, _exc: RequestValidationError):
        return JSONResponse(
            status_code=422,
            content={"error": {"code": "validation_error", "message": "请求参数校验失败"}},
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_error(_request: Request, exc: StarletteHTTPException):
        code = "not_found" if exc.status_code == 404 else "http_error"
        message = "资源不存在" if exc.status_code == 404 else "请求处理失败"
        return JSONResponse(status_code=exc.status_code, content={"error": {"code": code, "message": message}})

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok"}

    app.include_router(me.router)
    app.include_router(users.router)
    app.include_router(audit.router)
    app.include_router(tasks.router)
    app.include_router(task_types.router)
    app.include_router(archive.router)
    return app


app = create_app()
