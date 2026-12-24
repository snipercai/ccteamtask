# 后端生产镜像：Python 3.12 + FastAPI + uvicorn，单进程运行（不得多副本共用同一 SQLite 文件）
# 离线构建：先将 Linux wheelhouse 复制到 deploy/wheelhouse/，Dockerfile 会优先离线安装依赖
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    PORT=8000 \
    DB_PATH=/data/ccteamtask.db

WORKDIR /app

# 依赖范围与 pyproject.toml 保持一致
COPY pyproject.toml ./
COPY app ./app
COPY deploy /tmp/deploy
RUN if ls /tmp/deploy/wheelhouse/*.whl >/dev/null 2>&1; then \
        pip install --no-cache-dir --no-index --find-links=/tmp/deploy/wheelhouse \
            "fastapi>=0.110" "pydantic>=2.6" "uvicorn>=0.27" "python-multipart>=0.0.9"; \
    else \
        pip install --no-cache-dir "fastapi>=0.110" "pydantic>=2.6" "uvicorn>=0.27" "python-multipart>=0.0.9"; \
    fi \
    && rm -rf /tmp/deploy

RUN groupadd --gid 10001 ccteamtask \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin ccteamtask \
    && mkdir -p /data \
    && chown 10001:10001 /data

USER 10001:10001
EXPOSE 8000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD python -c "import os,urllib.request; urllib.request.urlopen('http://127.0.0.1:%s/health' % os.environ.get('PORT', '8000'), timeout=2)"

CMD ["python", "-m", "app"]
