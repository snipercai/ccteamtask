# ccteamtask 后端模块

## 1. 当前状态

本目录目前**仅有本说明文档，尚无源代码、依赖清单或测试**（初始化阶段）。后端的结构、接口与行为以 [`../docs/design/ccteamtask设计方案V1.5.md`](../docs/design/ccteamtask设计方案V1.5.md) 为准，按第十五章 M0–M7 逐步实现。

## 2. 目录职责

`ccteamtask/` 是团队任务台账的独立后端服务，也是团队任务数据的唯一权威来源：

- 集中存储团队任务、用户与审计数据（SQLite 单文件 `ccteamtask.db`，WAL）。
- 提供 `/api/v1` REST API、Access Token 认证、三级角色与责任范围权限校验、乐观锁与操作审计。
- 负责系统管理员引导与用户/Token 管理。
- 团队数据的所有写操作必须通过本服务 API；前端不得绕过 API 直接写团队数据。

## 3. 规划结构

以下为设计方案第三章规划的结构，**均尚未创建**：

| 路径 | 规划职责 |
|---|---|
| `app/main.py` | FastAPI 应用、CORS、异常映射 |
| `app/config.py` | `PORT`、`DB_PATH`、`CORS_ORIGINS` 配置 |
| `app/db.py` | sqlite3 连接、PRAGMA、`user_version` 迁移 |
| `app/migrations/` | 只追加的 SQL 迁移脚本 |
| `app/models.py` | Pydantic v2 请求/响应模型 |
| `app/auth.py` | Token 生成/哈希/校验、依赖注入 |
| `app/permissions.py` | 权限纯函数，唯一权威实现 |
| `app/routes/` | `me`、`users`、`tasks`、`archive`、`audit` 路由 |
| `app/services/` | `task_service`、`user_service`、`audit_service` |
| `app/cli.py` | `init-admin` / `reset-admin` |
| `tests/` | pytest 自动化测试 |
| `pyproject.toml` | 项目元数据与依赖（name: `ccteamtask`） |

## 4. 规划运行方式

以下命令来自设计方案，**尚未实现与验证**：

```bash
# 在 ccteamtask/ 目录执行
python -m app.cli init-admin --name <名字>     # 初始化首个系统管理员，Token 仅打印一次
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

- 环境变量：`PORT`、`DB_PATH`、`CORS_ORIGINS`（默认值待实现确认）。
- 健康检查：`GET /health`。
- 详细部署、备份与安全说明见 [`../docs/deployment/ccteamtask/deployment-guide.md`](../docs/deployment/ccteamtask/deployment-guide.md)。

## 5. 关键约束

- 技术栈：Python 3.12 + FastAPI + Pydantic v2 + 标准库 `sqlite3`（同步）+ uvicorn + pytest；原生 SQL，不引入 ORM 或设计方案排除的基础设施。
- 路由使用同步 `def`，不使用 `async def` 或 `aiosqlite`。
- 权限判断只在 `app/permissions.py` 实现；写操作在同一事务内完成权限校验、数据修改、`rev` 自增与审计写入。
- Token 只存 SHA-256 哈希与前缀，明文仅在创建/重置响应中返回一次；日志、审计、错误不得出现明文或哈希。
- 迁移只追加，已发布迁移不可修改；数据库文件必须在本地磁盘，单进程使用，不得多 worker 共用同一 `.db`。
- 编码与安全要求见 [`../docs/ai/coding-standards.md`](../docs/ai/coding-standards.md) 与 [`../docs/ai/security-standards.md`](../docs/ai/security-standards.md)。

## 6. 相关文档（后端模块）

- [`../README.md`](../README.md) — 项目总入口
- [`../docs/design/ccteamtask设计方案V1.5.md`](../docs/design/ccteamtask设计方案V1.5.md) — 权威设计方案
- [`../docs/design/ccteamtask/design-overview.md`](../docs/design/ccteamtask/design-overview.md) — 后端设计概览
- [`../docs/development/ccteamtask/development-guide.md`](../docs/development/ccteamtask/development-guide.md) — 后端开发指南（规划）
- [`../docs/testing/ccteamtask/test-plan.md`](../docs/testing/ccteamtask/test-plan.md) — 后端测试计划
- [`../docs/deployment/ccteamtask/deployment-guide.md`](../docs/deployment/ccteamtask/deployment-guide.md) — 后端部署指南（规划）
