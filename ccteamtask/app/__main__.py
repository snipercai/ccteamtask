"""启动入口：python -m app，读取 .env / 环境变量中的 HOST、PORT、DB_PATH、CORS_ORIGINS。"""
import uvicorn

from . import config


if __name__ == "__main__":
    uvicorn.run("app.main:app", host=config.host(), port=config.port())
