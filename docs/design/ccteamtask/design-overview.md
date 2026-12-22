# 后端模块设计概览（ccteamtask）

## 1. 设计背景与模块定位

`ccteamtask` 是团队任务台账的独立后端服务，也是团队任务数据的**唯一权威数据源**（设计方案 D02、D13）。前端插件不直接写团队数据，所有团队写操作必须经过本服务 API。

**当前状态（2026-12-22）**：项目处于初始化阶段，后端仅存在说明文档，尚无源代码、迁移脚本与测试。本概览依据 [`ccteamtask设计方案V1.5.md`](../ccteamtask设计方案V1.5.md) 整理，属于设计导读，不替代设计方案。

## 2. 设计目标（后端范围）

- 集中存储团队任务、用户与审计数据（SQLite 单文件 `ccteamtask.db`，WAL）。
- 提供 `/api/v1` REST API 与 Access Token（`cct_` 前缀）认证。
- 在服务端实现三级固定角色（`system_admin` / `task_admin` / `task_owner`）与任务责任范围权限控制。
- 所有写操作在同一事务内完成权限校验、数据修改、`rev` 自增与审计写入；支持乐观锁并发控制。
- 支持任务树、服务端 `code` 生成、负责人创建指定与 `/assign`、整树软删除归档与恢复。
- 提供系统管理员引导与用户/Token 管理。

明确不做：多团队/多租户、自定义角色、SSO/LDAP、消息队列、Redis、微服务、多节点高可用、分发/签收/拒绝流程、物理删除等（设计方案 1.4、14.2）。

## 3. 架构与技术选型

- 运行时 Python 3.12；FastAPI + Pydantic v2；标准库 `sqlite3`（同步）；uvicorn；pytest；原生 SQL，不引入 ORM。
- 路由使用同步 `def`，由 FastAPI 自动放入线程池；不使用 `async def` 路由，不使用 `aiosqlite`。
- SQLite 单文件、单进程；连接初始化执行 `PRAGMA journal_mode=WAL`、`synchronous=NORMAL`、`busy_timeout=5000`、`foreign_keys=ON`。
- 数据库文件必须位于本地磁盘（不得 NFS/SMB），不得多 worker 指向同一 `.db`。
- 迁移使用 `PRAGMA user_version`，脚本只追加，已发布迁移不可修改。

详细约束见设计方案第四章 4.2、4.3。

## 4. 模块划分（规划）

| 规划路径 | 职责 | 对应权威章节 |
|---|---|---|
| `app/main.py` | FastAPI 应用、CORS、异常映射 | 第四章、第十章 |
| `app/config.py` | `PORT`、`DB_PATH`、`CORS_ORIGINS` | 第十章 |
| `app/db.py` | sqlite3 连接、PRAGMA、`user_version` 迁移 | 4.3、6.6 |
| `app/migrations/` | 只追加的 SQL 迁移脚本 | 6.1、6.6 |
| `app/models.py` | Pydantic v2 请求/响应模型 | 6.1、第十章 |
| `app/auth.py` | Token 生成/哈希/校验、依赖注入 | 7.3 |
| `app/permissions.py` | 权限纯函数，**唯一权威实现** | 第八章 |
| `app/routes/` | `me`、`users`、`tasks`、`archive`、`audit` | 第十章 |
| `app/services/` | `task_service`、`user_service`、`audit_service` | 第六、九章 |
| `app/cli.py` | `init-admin` / `reset-admin` / `delete-admin`（实现补充，供删除管理员后重建） | 7.4 |
| `tests/` | pytest 单元与集成测试 | 第十六章 |

以上路径均为**规划，尚未创建**；实施时以设计方案第三章结构为准。

## 5. 关键设计要点（索引，不重复正文）

- **数据模型**：`meta`、`users`、`tasks`、`audit_log` 表与索引，字段与约束以设计方案 6.1 为准；`sign_*`、`pendingOwnerId` 等已删除字段不得引入。
- **写操作一致性**：同一事务内完成权限校验 → 改行 → `meta.rev` 自增并赋给行 `rev` → 写 `audit_log`；任一步失败整体回滚（6.2、9.4、9.9）。
- **权限唯一权威**：`own(u,t)`、`under(u,t)`、`isRoot(t)` 定义与权限矩阵以第八章为准；权限只在 `app/permissions.py` 实现，路由/服务层调用它；祖先链用递归 CTE 实时计算。
- **用户与 Token**：角色固定三种；Token 仅存 SHA-256 `token_hash` 与 `token_prefix`，明文仅在创建/重置响应中返回一次；禁用用户使全部 Token 失效；不得禁用/删除/降级最后一个 active 系统管理员；删除仍负责未归档任务的用户返回 409（第七章）。
- **任务流程**：`code` 服务端生成且不可编辑；`owner_id` 仅通过创建指定或 `POST /tasks/:id/assign` 变更；`PATCH` 白名单字段；已删除任务除恢复外一律拒绝；整树归档共享 `delete_batch`，恢复时父任务仍删除返回 409（第九、十章）。
- **API 与错误**：统一前缀 `/api/v1`，除 `/health` 外需 `Authorization: Bearer <token>`；响应任务 DTO 驼峰命名；错误体 `{error:{code,message}}`，正确使用 401/403/404/409/422；响应永不返回 Token 字段（一次性明文除外）（第十章）。
- **审计**：`audit_log` 只追加，普通 API 不得修改/删除；`changes` 为字段级 diff，只含实际变化字段（6.2、6.3、9.8）。
- **安全**：服务端参数校验；操作者身份只来自 Token；错误不泄露 Token、数据库路径与内部敏感信息；CORS 白名单（第十二章、第十章）。

## 6. 待确认事项

- 配置统一放在 `ccteamtask/.env`（进程环境变量优先）：`HOST` 默认 `127.0.0.1`、`PORT` 默认 `8000`、`DB_PATH` 默认 `ccteamtask.db`、`CORS_ORIGINS` 默认 `*`（按用户要求默认放通所有来源，可配置逗号分隔白名单收紧）。
- 后端接口文档/数据库设计说明是否从设计方案拆分独立成文，待用户确认；当前以设计方案第十、六章为权威，不在本目录重复拆分。
- 错误码 `code` 具体取值清单待实现时定义并补充文档。

## 7. 相关文档

- [`ccteamtask设计方案V1.5.md`](../ccteamtask设计方案V1.5.md)
- [`../../../ccteamtask/README.md`](../../../ccteamtask/README.md) — 后端模块说明
- [`../../development/ccteamtask/development-guide.md`](../../development/ccteamtask/development-guide.md) — 后端开发指南
- [`../../testing/ccteamtask/test-plan.md`](../../testing/ccteamtask/test-plan.md) — 后端测试计划
- [`../../deployment/ccteamtask/deployment-guide.md`](../../deployment/ccteamtask/deployment-guide.md) — 后端部署指南
- [`../../ai/coding-standards.md`](../../ai/coding-standards.md) — 编码规范
