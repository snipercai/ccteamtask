# 后端开发指南（ccteamtask）

## 1. 文档概述与当前状态

本文档说明后端模块 `ccteamtask/` 的开发环境、规划项目结构、构建运行与调试方式，适用于后端开发人员与 AI。

**当前状态（2026-12-22）**：项目处于初始化阶段，`ccteamtask/` 尚无源代码、依赖清单、构建脚本与测试。本文档依据 [`ccteamtask设计方案V1.5.md`](../../design/ccteamtask设计方案V1.5.md)（下称“设计方案”）整理，凡涉及命令、路径与依赖的部分均属于**规划，尚未实现或验证**。

公共协作要求（分支、提交、PR、通用检查）见根目录 [`CONTRIBUTING.md`](../../../CONTRIBUTING.md)，本文档仅覆盖后端模块。

## 2. 开发环境

| 项目 | 版本或要求 | 说明 |
|---|---|---|
| 操作系统 | 待确认 | 尚未指定 |
| Python | 3.12 | 设计方案 D13 确定；后端运行与测试 |
| 后端依赖 | FastAPI、Pydantic v2、uvicorn、pytest | 版本与安装方式待 `ccteamtask/pyproject.toml` 创建后确认 |
| 数据库 | 标准库 `sqlite3`（同步） | 不使用 ORM，不使用 `aiosqlite` |
| SQLite CLI | 待确认 | 仅备份运维使用（见部署指南） |
| Git | 近期版本均可 | 仓库：<https://github.com/snipercai/ccteamtask> |

## 3. 规划项目结构

当前目录仅有 [`ccteamtask/README.md`](../../../ccteamtask/README.md)。以下为设计方案第三章规划的后端结构，**均尚未创建**：

```text
ccteamtask/
├─ app/
│  ├─ main.py              # FastAPI app、CORS、异常映射
│  ├─ config.py            # PORT、DB_PATH、CORS_ORIGINS
│  ├─ db.py                # sqlite3 连接、PRAGMA、user_version 迁移
│  ├─ migrations/          # 只追加的 SQL 迁移
│  ├─ models.py            # Pydantic v2 请求/响应模型
│  ├─ auth.py              # Token 生成/哈希/校验、依赖注入
│  ├─ permissions.py       # 权限纯函数，唯一权威
│  ├─ routes/              # me、users、tasks、archive、audit
│  ├─ services/            # task_service、user_service、audit_service
│  └─ cli.py               # init-admin / reset-admin
├─ tests/                  # pytest 测试
└─ pyproject.toml          # name: ccteamtask
```

后端模块职责与设计索引见 [`../../design/ccteamtask/design-overview.md`](../../design/ccteamtask/design-overview.md)。

## 4. 环境配置（规划）

- 当前不存在 `pyproject.toml` 或环境模板，依赖安装命令与虚拟环境要求**待实现后确认**。
- 规划配置通过环境变量提供：`PORT`、`DB_PATH`（SQLite 文件路径，如 `ccteamtask.db`）、`CORS_ORIGINS`（白名单）。默认值待代码实现时确认；不得在仓库写入真实 Token、密钥或数据库凭据。
- 本地运行产生的 `ccteamtask.db`、`.env` 等已加入 [`.gitignore`](../../../.gitignore)。
- 测试应通过临时 `DB_PATH` 指向隔离临时数据库，不污染本地开发库。

## 5. 构建与运行（规划，尚未验证）

以下命令来自设计方案，待后端代码创建后执行验证并更新状态：

| 操作 | 命令 / 方式 | 目录 | 状态 |
|---|---|---|---|
| 安装依赖 | 待 `pyproject.toml` 创建后补充 | `ccteamtask/` | 待实现 |
| 初始化首个系统管理员 | `python -m app.cli init-admin --name <名字>`（Token 仅打印一次） | `ccteamtask/` | 待实现 |
| 启动后端 | `uvicorn app.main:app --host 0.0.0.0 --port 8000` | `ccteamtask/` | 待实现 |
| 健康检查 | `GET http://localhost:8000/health` 返回 200 | — | 待实现 |
| 运行后端测试 | `pytest`（需先安装测试依赖） | `ccteamtask/` | 待实现 |

## 6. 开发与调试

- 开发顺序遵循设计方案第十五章：M0 脚手架 → M1 用户与认证 → M2 权限/任务 CRUD/审计/软删除 → M3 创建指定负责人与 `/assign` → M4–M6 前端阶段中的后端配合 → M7 收尾。
- 路由使用同步 `def`，SQLite 使用同步 `sqlite3`，由 FastAPI 自动放入线程池；不要改为 `async def` 或 `aiosqlite`。
- 写操作在同一事务内完成权限校验、数据修改、`rev` 自增与审计写入；写事务内不夹网络请求。
- 权限判断只在 `app/permissions.py` 实现，路由与服务层调用它，不在其他位置重复分支。
- 迁移脚本只追加，已发布不可修改；开发时修改未发布迁移前需确认未在其他环境使用。
- 日志不得输出 Token 明文/哈希与敏感配置；错误响应不得泄露数据库路径等内部信息。
- 详细技术约束见 [`../../ai/coding-standards.md`](../../ai/coding-standards.md)，安全要求见 [`../../ai/security-standards.md`](../../ai/security-standards.md)。

## 7. 常见问题与设计约定

| 问题 | 说明 |
|---|---|
| Token 明文丢失怎么办？ | 明文只在创建用户/重置 Token 时返回一次；由系统管理员重置 Token，旧 Token 立即失效（设计方案 7.3） |
| 修改任务返回 409 是什么？ | 乐观锁 `base_rev` 与当前 `rev` 不一致；返回 409 并附最新行，客户端提示并保留草稿（设计方案 9.9） |
| 恢复任务返回 409 是什么？ | 父任务仍处于删除状态，需先恢复父任务批次（设计方案 9.6） |
| 为什么不能直接在 `PATCH` 中改 `owner_id`？ | 负责人变更必须走 `POST /tasks/:id/assign`，以保证权限校验与审计（设计方案 6.2、9.3） |
| 为什么不能物理删除数据或审计记录？ | v1 要求软删除归档，审计只追加；普通 API 不得修改/删除审计（设计方案 1.4、6.2） |

其余问题在开发过程中补充，需附实际验证依据。

## 8. 参考资料

- [`ccteamtask设计方案V1.5.md`](../../design/ccteamtask设计方案V1.5.md)
- [`../../design/ccteamtask/design-overview.md`](../../design/ccteamtask/design-overview.md)
- [`../../ai/coding-standards.md`](../../ai/coding-standards.md)
- [`../../ai/testing-standards.md`](../../ai/testing-standards.md)
- [`../../testing/ccteamtask/test-plan.md`](../../testing/ccteamtask/test-plan.md)
- [`../../deployment/ccteamtask/deployment-guide.md`](../../deployment/ccteamtask/deployment-guide.md)

## 9. 变更记录

| 日期 | 变更内容 |
|---|---|
| 2026-12-22 | 初始创建：按模块拆分自原通用开发指南，整理后端开发环境与规划命令（代码尚未实现） |
