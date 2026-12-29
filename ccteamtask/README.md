# ccteamtask 后端模块

## 1. 当前状态

已按设计方案第十五章完成 M0–M3 及 M7 后端部分：FastAPI 应用、SQLite 迁移（`001`–`005`）、统一任务内部 ID（`T-YYYYMMDD-XXXXXXXX`）、用户/Token 管理、权限、任务 CRUD、任务移动（`POST /api/v1/tasks/:id/move`）、指派、审计、归档恢复、全局任务类型元数据接口（查/增/改/删）、帮助文档与反馈留言接口、仅系统管理员可用的在线备份/恢复与离线备份上传 API、自动备份调度与旧备份自动清理、GitLab 业务数据迁移快照导出/校验预览/恢复（含离线快照），以及 128 项 pytest 测试均已落地并通过。前端界面手工验收、真实 GitLab 仓库联调与生产环境定时自动备份实操尚未执行（详见根 [README](../README.md)）。

## 2. 目录职责

`ccteamtask/` 是团队任务台账的独立后端服务，也是团队任务数据的唯一权威来源：

- 集中存储团队任务、用户与审计数据（SQLite 单文件，默认 `ccteamtask/data/ccteamtask.db`，WAL，自动创建目录）。
- 提供 `/api/v1` REST API、Access Token 认证、三级角色与责任范围权限校验、乐观锁与操作审计。
- 负责系统管理员引导与用户/Token 管理。
- 团队数据的所有写操作必须通过本服务 API；前端不得绕过 API 直接写团队数据。

## 3. 实际结构

| 路径 | 实际职责 |
|---|---|
| `pyproject.toml` | 项目元数据与依赖（name: `ccteamtask`，`requires-python >=3.12`） |
| `app/main.py` | FastAPI 应用、CORS 白名单、统一错误体与异常映射、启动迁移、路由注册 |
| `app/config.py` | 统一读取 `ccteamtask/.env` 与环境变量（环境变量优先）：`HOST`（默认 `127.0.0.1`）、`PORT`（默认 8000）、`DB_PATH`（默认 `ccteamtask/data/ccteamtask.db`，相对代码目录）、`CORS_ORIGINS`（默认 `*` 放通所有来源）、`BACKUP_ENABLED`（默认 `true`）、`BACKUP_TIME`（默认 `04:00`）、`BACKUP_DIR`（默认数据库同级 `backup/`）、`BACKUP_RETENTION_DAYS`（默认 `30`，`0` 关闭清理） |
| `app/maintenance.py` | 进程内数据库访问门控：恢复期间等待在途访问并阻塞新的共享访问 |
| `app/backup_scheduler.py` | 每日自动备份调度与下一次执行时间计算 |
| `app/__main__.py` | `python -m app` 启动入口，按配置的 `HOST`/`PORT` 运行 uvicorn |
| `app/db.py` | `sqlite3` 连接与 PRAGMA（WAL、busy_timeout、foreign_keys）、`BEGIN IMMEDIATE` 写事务、基于 `PRAGMA user_version` 的只追加迁移、`meta.rev`（`root_seq` 仅存量兼容保留） |
| `app/migrations/001_init.sql` | `meta`、`users`、`tasks`、`audit_log` 及索引 |
| `app/migrations/002_task_types.sql` | 全局任务类型表与 11 个预置类型、扩展审计实体类型 |
| `app/migrations/003_recode_tasks.sql` | 存量任务 `code` 按个人台账任务ID规则一次性重排并推进变更行 `rev` |
| `app/migrations/004_unify_task_ids.sql` | 统一任务内部 ID 为 `T-YYYYMMDD-XXXXXXXX` 并重建审计引用 |
| `app/migrations/005_help_feedback.sql` | 新增 `help_document`、`feedback` 表并扩展审计实体类型 |
| `app/models.py` | Pydantic v2 请求模型（请求字段 snake_case，`extra="forbid"`） |
| `app/auth.py` | Token 生成（`cct_` + 32 字节随机数 base64url）/SHA-256 哈希/前 8 位前缀、FastAPI 认证依赖、`require_system_admin`、`require_backup_admin` 与恢复短连接认证 |
| `app/permissions.py` | 权限纯函数唯一权威实现（own / under / isRoot、创建/修改/指派/移动任务/整树归档恢复、用户管理权限、备份恢复权限） |
| `app/errors.py` | `ApiError`（统一错误体 `{error:{code,message}}`，可附 `task`） |
| `app/routes/` | `me.py`、`users.py`（含 `/admin/users*`）、`tasks.py`、`task_types.py`、`archive.py`、`audit.py`、`backups.py`（`/admin/backups*`）、`migrations.py`（`/admin/migrations*`）、`help.py`、`feedback.py` |
| `app/services/` | `task_service.py`、`task_type_service.py`、`user_service.py`、`audit_service.py`、`backup_service.py`（在线备份、离线上传、恢复校验与操作记录）、`migration_service.py`（GitLab 业务数据快照与离线快照导出、校验预览与恢复）、`help_service.py`、`feedback_service.py` |
| `app/cli.py` | `init-admin --name` / `reset-admin --name` / `delete-admin --name`（Token 明文仅打印一次；`delete-admin` 软删除管理员并清空 Token） |
| `tests/` | pytest 128 项（认证、权限、任务、统一任务 ID 与迁移、任务ID修改、任务类型元数据、指派、任务移动、审计、归档恢复、帮助与反馈、备份恢复/离线上传/清理与调度、GitLab 迁移快照导出/校验/恢复与离线快照、冲突/回滚、SQLite 连接跨线程使用回归、真实 uvicorn HTTP 冒烟） |
| `Dockerfile` / `.dockerignore` | 生产镜像构建（`python:3.12-slim`、非 root 用户 `10001`、可选离线 wheelhouse 安装） |
| `deploy/` | 部署资源：`k8s/` 清单（namespace/configmap/pvc/deployment/service）、`local/ccteamtask.service` 与说明 |

## 4. 运行方式（已验证）

```powershell
# 在 ccteamtask/ 目录执行
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install fastapi uvicorn python-multipart pytest httpx   # 或 pip install -e ".[dev]"
Copy-Item .env.example .env                                              # 统一配置：HOST/PORT/DB_PATH/CORS_ORIGINS/BACKUP_*
.\.venv\Scripts\python.exe -m app.cli init-admin --name <名字>            # 首个系统管理员，Token 仅打印一次
.\.venv\Scripts\python.exe -m app                                        # 按 .env 启动，默认每日 04:00 自动备份
.\.venv\Scripts\python.exe -m pytest -q                                  # 128 passed
```

- 健康检查：`GET /health` → 200 `{"status":"ok"}`。
- 配置：统一在 `ccteamtask/.env`（模板 `.env.example`，不提交）；`HOST`、`PORT`、`DB_PATH`、`CORS_ORIGINS`（默认 `*` 放通所有来源，可改为逗号分隔白名单；仅允许 `Authorization`/`Content-Type` 头）、`BACKUP_ENABLED`、`BACKUP_TIME`、`BACKUP_DIR`、`BACKUP_RETENTION_DAYS`。管理员通过 `/api/v1/admin/backups*` 手工备份/上传离线 `.db` 备份/恢复并查看操作记录；迁移恢复支持带 `commit_id` 的 GitLab 快照与离线快照（省略 `commit_id` 时触发方式 `upload`）；旧备份默认保留 30 天并在成功自动/手工备份后清理；详情见 [API 设计](docs/api-design.md)。
- 详细 API 与 DTO 见 [API 设计](docs/api-design.md)，数据库结构见 [数据库设计](docs/database-design.md)。
- 离线生产发布打包、本地（Linux/Windows）/Docker/K8s 部署、备份与安全说明见 [后端部署指南](docs/deployment-guide.md)；技术决策见 [模块决策目录](docs/decisions/README.md)（`0001` 部署载体、`0002` 在线备份恢复、`0003` 全局任务类型、`0004` 客户端生成展示编号）。

## 5. 关键约束

- 技术栈：Python >=3.12 + FastAPI + Pydantic v2 + 标准库 `sqlite3`（同步）+ uvicorn + `python-multipart`（备份文件上传）+ pytest；原生 SQL，不引入 ORM 或设计方案排除的基础设施。
- 路由使用同步 `def`，不使用 `async def` 或 `aiosqlite`；SQLite 连接按请求独占、顺序使用，启用 `check_same_thread=False` 以适配 FastAPI 同步依赖与路由可能落在不同 AnyIO 线程。
- 权限判断只在 `app/permissions.py` 实现；写操作在同一事务内完成权限校验、数据修改、`rev` 自增与审计写入。
- Token 只存 SHA-256 哈希与前缀，明文仅在创建/重置响应或 `init-admin`/`reset-admin` 输出一次；日志、审计、错误不得出现明文或哈希。
- 迁移只追加，已发布迁移不可修改；数据库文件必须在本地磁盘，单进程使用，不得多 worker 共用同一 `.db`。

## 6. 相关文档（后端模块）

- [`../README.md`](../README.md) — 项目总入口
- [`../docs/ccteamtask设计方案V1.5.md`](../docs/ccteamtask设计方案V1.5.md) — 权威设计方案
- [`docs/README.md`](docs/README.md) — 后端模块文档说明
- [`docs/design-overview.md`](docs/design-overview.md) — 后端设计概览
- [`docs/functional-requirements.md`](docs/functional-requirements.md) — 后端功能需求（v1）
- [`docs/architecture.md`](docs/architecture.md) — 后端模块架构
- [`docs/api-design.md`](docs/api-design.md) — API 设计（接口清单、错误码、权限矩阵与并发语义）
- [`docs/database-design.md`](docs/database-design.md) — 数据库设计（表结构、索引、事务与迁移）
- [`docs/security.md`](docs/security.md) — 后端安全设计
- [`docs/development-guide.md`](docs/development-guide.md) — 后端开发指南（含 API 速查）
- [`docs/test-plan.md`](docs/test-plan.md) — 后端测试计划与执行情况
- [`docs/deployment-guide.md`](docs/deployment-guide.md) — 后端部署指南（离线打包与本地/Docker/K8s 部署）
- [`docs/decisions/README.md`](docs/decisions/README.md) — 后端模块技术决策索引（`0001`–`0004`）
