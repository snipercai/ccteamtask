# 后端开发指南（ccteamtask）

## 1. 文档概述与当前状态

本文档说明后端模块 `ccteamtask/` 的开发环境、实际结构、运行方式、API 速查与调试约定，适用于后端开发人员与 AI。

**当前状态（2026-12-29）**：M0–M3 后端代码、帮助文档与反馈留言接口及测试已实现；`pytest -q` 128 passed（含真实 uvicorn HTTP 冒烟、统一任务 ID 迁移、任务移动、备份恢复/离线上传/清理、GitLab 数据迁移快照与离线快照、归档任务彻底删除、帮助/反馈与 SQLite 连接跨线程使用回归测试）；生产环境定时自动备份与真实 GitLab 仓库联调尚未实操。实际开发环境 Python 3.12.4（`pyproject.toml` 声明 `requires-python >= 3.12`）。

公共协作要求（分支、提交、PR、通用检查）见根目录 [`CONTRIBUTING.md`](../../CONTRIBUTING.md)，本文档仅覆盖后端模块。

## 2. 开发环境（实际验证）

| 项目 | 版本或要求 | 说明 |
|---|---|---|
| 操作系统 | Windows（本次开发环境） | 部署系统待确认 |
| Python | >= 3.12（本次 3.13.2） | 后端运行与测试 |
| 依赖 | fastapi 0.168.4、pydantic 2.14.4、uvicorn 0.58.0、python-multipart 0.0.26、pytest 9.2.0、httpx 0.29.0 | 开发虚拟环境 `.venv`（已 gitignore）；`python-multipart` 用于备份上传表单解析 |
| 数据库 | 标准库 `sqlite3`（同步） | 不使用 ORM，不使用 `aiosqlite` |
| SQLite CLI | 未检测到 | 仅部署环境备份运维使用 |
| Git | 已安装 | 仓库：<https://github.com/snipercai/ccteamtask> |

## 3. 实际项目结构

见 [`ccteamtask/README.md`](../README.md) 第 3 节（`app/`、`app/migrations/001_init.sql`、`app/routes/`、`app/services/`、`tests/`、`pyproject.toml`）。

后端模块职责与设计索引见 [`design-overview.md`](design-overview.md)。

## 4. 配置

配置统一放在 `ccteamtask/.env`（模板 `ccteamtask/.env.example`，`.env` 已 gitignore 不提交），由 `app/config.py` 启动时加载；**进程环境变量优先于 `.env`**。

| 变量 | 默认值 | 说明 |
|---|---|---|
| `HOST` | `127.0.0.1` | `python -m app` 的监听地址 |
| `PORT` | `8000` | `python -m app` 的监听端口（`uvicorn --port` 仍可显式覆盖） |
| `DB_PATH` | `ccteamtask/data/ccteamtask.db`（相对代码目录，自动创建目录） | SQLite 文件路径；测试通过临时目录隔离 |
| `CORS_ORIGINS` | `*` | 默认 `*` 放通所有来源，避免 DSH 等跨域页面因 `OPTIONS` 预检被拒而无法登录；如需收紧，改为逗号分隔来源白名单（如 `http://127.0.0.1:<端口>,http://localhost:<端口>`）。允许方法 GET/POST/PATCH/DELETE/OPTIONS，允许头 `Authorization`、`Content-Type`，`allow_credentials=False` |
| `BACKUP_ENABLED` | `true` | 自动备份开关（`true/false`） |
| `BACKUP_TIME` | `04:00` | 每日自动备份时间（服务器本地时间，`HH:MM`） |
| `BACKUP_DIR` | 数据库文件同级 `backup/` | 备份根目录，按月写入 `YYYY-MM/` 子目录；备份含 Token 哈希，需限制访问权限 |
| `BACKUP_RETENTION_DAYS` | `30` | 旧备份保留天数，成功自动/手工备份后清理超期备份并保留最新至少 1 份；`0` 关闭清理 |

- 不得在仓库写入真实 Token、密钥或数据库凭据；本地 `.db`、`.env` 等已 gitignore。

## 5. 构建与运行（已验证）

| 操作 | 命令 | 目录 | 状态 |
|---|---|---|---|
| 安装依赖 | `python -m venv .venv` 后 `.\.venv\Scripts\python.exe -m pip install fastapi uvicorn python-multipart pytest httpx`（或 `pip install -e ".[dev]"`） | `ccteamtask/` | 已验证 |
| 初始化首个系统管理员 | `.\.venv\Scripts\python.exe -m app.cli init-admin --name <名字>` | `ccteamtask/` | 已验证（Token 仅打印一次；已有管理员拒绝） |
| 重置管理员 Token | `.\.venv\Scripts\python.exe -m app.cli reset-admin --name <名字>` | `ccteamtask/` | 已验证（旧 Token 立即失效） |
| 删除管理员（软删除，供重建） | `.\.venv\Scripts\python.exe -m app.cli delete-admin --name <名字>` 后再执行 `init-admin --name <名字>` | `ccteamtask/` | 已验证（旧 Token 失效，任务与审计保留，可重新初始化） |
| 启动后端 | `.\.venv\Scripts\python.exe -m app`（读取 `.env` 的 HOST/PORT 等）；或 `.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000` | `ccteamtask/` | 已验证（真实 `python -m app` 冒烟） |
| 健康检查 | `GET /health` → `{"status":"ok"}` | — | 已验证 |
| 运行全部测试 | `.\.venv\Scripts\python.exe -m pytest -q` | `ccteamtask/` | 已验证：128 passed |

## 6. 实际 API 速查

完整接口约定、错误码与示例见 [`api-design.md`](api-design.md)；本节仅作开发速查。请求字段 **snake_case**；响应任务/用户 DTO **驼峰**；错误统一为 `{"error":{"code": "...","message": "..."}}`（409 `rev_conflict` 额外附 `"task": <最新任务 DTO>`）。除 `/health` 外均需 `Authorization: Bearer <token>`。

| 方法与路径 | 权限 | 请求 | 响应 |
|---|---|---|---|
| `GET /health` | 无 | — | `{"status":"ok"}` |
| `GET /api/v1/me` | 已认证 | — | `{"id","name","role"}` |
| `GET /api/v1/users?assignable=true` | 已认证 | — | `{"users":[...]}`；`assignable=true` 只返回启用且非系统管理员用户；系统管理员可见 `tokenStatus`/`tokenPrefix` 等，其他角色不返回 Token 字段 |
| `POST /api/v1/admin/users` | system_admin | `{name, role}` | 201 `{"user": {...}, "token": "cct_..."}`（明文仅此一次） |
| `PATCH /api/v1/admin/users/{id}` | system_admin | `{name?, role?, status?}` | `{"user": {...}}`；最后一个管理员/拥有未归档任务改系统管理员 409 |
| `DELETE /api/v1/admin/users/{id}` | system_admin | — | 软删除 `{"user": {...}}`；仍负责未归档任务 409；最后管理员 409 |
| `POST /api/v1/admin/users/{id}/token/reset` | system_admin | — | `{"user": {...}, "token": "cct_..."}`（旧 Token 失效） |
| `POST /api/v1/admin/users/{id}/token/disable` / `enable` | system_admin | — | `{"user": {...}}`；无 Token 409 |
| `DELETE /api/v1/admin/users/{id}/token` | system_admin | — | `{"user": {...}}`（`tokenStatus=none`） |
| `GET /api/v1/admin/audit?entity_type=user&limit=200` | system_admin | — | `{"audit":[...]}`（`entity_type` 可 `user`/`task`，默认 `user`） |
| `GET /api/v1/tasks?since=0` | 已认证 | — | `{"rev": <meta.rev>, "tasks": [...]}`；`since=0` 返回未删除全量，`since>0` 返回 `rev > since`（含已删除墓碑） |
| `POST /api/v1/tasks` | 见权限矩阵 | `{code, name, parent_id?, owner_id?, task_type?, task_tag?, status?, planned_date?, actual_date?, workload?, co_owners?, progress?, risk_next?, deliverable?}` | 201 任务 DTO；`code` 由前端生成并提交，重复 409 `task_code_exists`；`status` 默认 `待启动` |
| `PATCH /api/v1/tasks/{id}` | canModify | `{base_rev, 白名单业务字段（含 code）}`；`extra="forbid"`，非白名单字段 422；`code` 唯一冲突 409 `task_code_exists` | 任务 DTO；只记录实际变化字段；无变化不增 `rev`/审计 |
| `POST /api/v1/tasks/{id}/assign` | canAssign(=canModify) | `{base_rev, owner_id}` | 任务 DTO；审计 `assign` `{"owner_id":[旧,新]}` |
| `POST /api/v1/tasks/{id}/move` | canMove（canModify 且对上级 canCreateChild；移到根需 canCreateRoot） | `{base_rev, parent_id}`（null 为根） | 任务 DTO；审计 `update` `{"parent_id":[旧,新]}`；新上级不存在 404、已归档 409 `parent_archived`、自身/后代 409 `invalid_parent` |
| `DELETE /api/v1/tasks/{id}` | 整树归档权限 | `{base_rev}` | 被归档任务 DTO（`deletedAt`/`deleteBatch`）；整树同一 `delete_batch`，审计一条含数量 |
| `POST /api/v1/tasks/{id}/restore` | 同删除 | `{base_rev}` | 恢复后 DTO（整批恢复）；父任务仍归档 409 `parent_deleted`；未归档 409 `task_not_deleted` |
| `GET /api/v1/tasks/{id}/history` | 已认证 | — | `{"taskId", "history":[审计条目倒序]}`；归档任务历史可查 |
| `GET /api/v1/task-types` | 已认证 | — | `{"taskTypes":[{id, code, name, createdBy, createdAt}]}`（按 id 升序） |
| `POST /api/v1/task-types` | `can_manage_task_types`（`system_admin`/`task_admin`） | `{code, name}` | 201 任务类型 DTO；编码 1–4 位字母规范化为大写；重复 409 `task_type_exists`；自增 rev 并写 `task_type.create` 审计 |
| `PATCH /api/v1/task-types/{code}` | `can_manage_task_types` | `{code?, name?}`（至少一个） | 200 更新后 DTO；不存在 404 `task_type_not_found`；改名为空/非法编码 422；仅改名称不受引用限制；改编码时目标重复 409 `task_type_exists`、旧类型仍被未归档任务引用 409 `task_type_in_use`（附 `count`）；有实际变化时自增 rev 并写 `task_type.update` 审计 |
| `DELETE /api/v1/task-types/{code}` | `can_manage_task_types` | — | 200 被删除类型 DTO；不存在 404 `task_type_not_found`；仍被未归档任务引用 409 `task_type_in_use`（附 `count`）；自增 rev 并写 `task_type.delete` 审计 |
| `GET /api/v1/archive` | 已认证 | — | `{"tasks":[...]}` 已删除任务，按当前用户恢复权限过滤 |
| `DELETE /api/v1/archive/{id}` | 同归档/恢复权限 | `{base_rev}` | `{"taskId","code","purgedCount"}`；仅删除目标及其已归档后代（父任务一并删除子任务，子任务不影响父/兄弟），写 `purge` 审计；未归档 409 `task_not_deleted`、无权限 403、冲突 409 `rev_conflict`、不存在 404 |
| `GET /api/v1/admin/backups` | system_admin | — | `{"backups":[...], "schedule":{"enabled","time","nextRunAt","retentionDays"}}` |
| `POST /api/v1/admin/backups` | system_admin | — | 201 `{"backup":{...}, "operation":{...}}`，同步创建手工备份 |
| `POST /api/v1/admin/backups/upload` | system_admin | `multipart/form-data` 文件字段 `file`（`.db`，≤512 MB） | 201 `{"backup":{...}, "operation":{...}}`，校验后保存为 `upload-*.db` 并记 `trigger=upload` 操作；非法 422/409、超限 413 |
| `POST /api/v1/admin/backups/restore` | system_admin | `{"backup_id":"YYYY-MM/文件名.db"}` | `{"operation","backup","safetyBackup"}`；同步整库恢复并自动生成恢复前安全备份 |
| `GET /api/v1/admin/backups/operations?limit=200` | system_admin | — | `{"operations":[...]}`，备份/恢复操作记录倒序 |
| `GET /api/v1/help` | 已认证 | — | `{"help": {...} \| null}` |
| `PATCH /api/v1/admin/help` | system_admin | `{title, content}` | 帮助 DTO；无变化不增 rev/审计 |
| `GET /api/v1/feedback` | 已认证 | 查询 `page`/`page_size`/`keyword`/`author`/`date_from`/`date_to`/`status` | `{items,total,page,pageSize,totalPages}` |
| `POST /api/v1/feedback` | 已认证 | `{title, content}` | 201 反馈 DTO |
| `PATCH /api/v1/feedback/{id}` | 作者本人 | `{title?, content?}` | 反馈 DTO；非作者 403 |
| `POST /api/v1/feedback/{id}/close` / `reopen` | system_admin | — | 反馈 DTO；重复状态无变化 |
| `DELETE /api/v1/feedback/{id}` | system_admin | — | 反馈 DTO（软删除） |

任务 DTO 字段：`id, code, parentId, ownerId, name, taskType, taskTag, status, plannedDate, actualDate, workload, coOwners, progress, riskNext, deliverable, rev, createdBy, createdAt, updatedBy, updatedAt, deletedAt, deletedBy, deleteBatch`。`id` 与 `parentId`（可空）均为字符串，格式 `T-YYYYMMDD-XXXXXXXX`；`parent_id` 请求字段同样为字符串。

审计条目字段：`id, at, actorId, actorName, action, entityType, entityId, entityLabel, changes, note`。动作：`create/update/assign/archive/restore/purge`（任务）与 `user.create/user.update/user.disable/user.enable/user.delete/user.reset_token/token.disable/token.enable/token.delete`（用户）。

权限实现（`app/permissions.py`）：`own(u,t) ≡ t.owner_id=u.id`；`under(u,t) ≡ t 祖先链存在 a 使 own(u,a)`；`isRoot(t) ≡ t.parent_id IS NULL`。

- 新建根任务：system_admin、task_admin。
- 新建子任务：system_admin 任意父；task_admin/task_owner 需 `own(u,p) ∨ under(u,p)`；父已归档 409。
- 修改/指派：system_admin 任意；task_admin 需 `isRoot(t) ∨ own ∨ under`；task_owner 需 `own ∨ under`。
- 移动：需可修改目标任务且满足 `can_create_child`（新上级）或 `can_create_root`（移到根，task_owner 不可移到根），禁止移入自身/后代与已归档任务。
- 整树归档/恢复：system_admin 任意；task_admin 对根目标整树允许；其余要求子树/批次内每个节点满足 canModify，任一不满足整体 403。
- 负责人：创建与指派均要求目标用户 `status='active' ∧ role != 'system_admin'`，否则 422 `invalid_owner`；system_admin 创建未指定 `owner_id` 同样 422。
- 已归档任务：除恢复、历史、归档列表外返回 404 `task_not_found`。

## 7. 开发与调试约定

- 开发顺序遵循设计方案第十五章：M0 → M1 → M2 → M3 → M4–M6（前端）→ M7。
- 路由使用同步 `def`，SQLite 使用同步 `sqlite3`，由 FastAPI 自动放入线程池；不改为 `async def` 或 `aiosqlite`。`db.connect` 使用 `check_same_thread=False`：同一连接按请求独占、顺序使用（认证依赖 → 路由 → 关闭），FastAPI 同步依赖进入/退出与路由可能落在不同 AnyIO 线程；不得让多个线程并发使用同一连接。
- 写操作在 `db.write_tx`（`BEGIN IMMEDIATE`）内完成权限校验、数据修改、`rev` 自增与审计写入；写事务内不夹网络请求。任何步骤异常整体回滚。
- 权限判断只在 `app/permissions.py` 实现，路由/服务层调用它。
- 迁移由 `app/migrations/NNN_*.sql` 按序执行并写 `PRAGMA user_version`；只追加，已发布不可修改；当前包含 `001_init.sql`（四表）、`002_task_types.sql`（`task_types` 表+11 个预置类型+重建 `audit_log` 扩展 `task_type` 实体）、`003_recode_tasks.sql`（存量任务 `code` 按个人台账任务ID规则一次性重排并推进变更行 `rev`）与 `004_unify_task_ids.sql`（重建 `tasks`/`audit_log`，将存量任务 `id`/`parent_id` 与任务审计引用迁移为统一 `T-YYYYMMDD-XXXXXXXX` 格式并推进全局 `rev`；迁移期间 `db.init_db` 临时关闭外键并在结束后执行 `PRAGMA foreign_key_check`）与 `005_help_feedback.sql`（新增 `help_document`/`feedback` 表并重建 `audit_log` 扩展 `help`/`feedback` 实体类型）。
- Token 生成 `cct_` + `secrets.token_urlsafe(32)`，存 SHA-256 十六进制与前 8 位前缀；明文只在创建/重置响应与 CLI 输出一次；日志/审计/错误不出现明文或哈希。
- 详细技术约束见 [`../../docs/ai/coding-standards.md`](../../docs/ai/coding-standards.md)，模块安全设计见 [`security.md`](security.md)，公共安全要求见 [`../../docs/ai/security-standards.md`](../../docs/ai/security-standards.md)。

## 8. 常见问题与设计约定

| 问题 | 说明 |
|---|---|
| Token 明文丢失怎么办？ | 明文只在创建/重置时返回一次；由系统管理员重置 Token，旧 Token 立即失效；服务器端可用 `reset-admin`。若需删除旧管理员重建，先服务器执行 `delete-admin --name <旧名>` 再 `init-admin --name <新名>`（软删除，保留任务与审计，旧 Token 失效） |
| 修改任务返回 409 是什么？ | 乐观锁 `base_rev` 与当前 `rev` 不一致；响应附 `task` 最新行，客户端刷新缓存并保留草稿重提 |
| 恢复任务返回 409 是什么？ | `parent_deleted` 父任务仍处于归档状态，需先恢复父任务批次；`rev_conflict` 为版本冲突 |
| 为什么不能直接在 `PATCH` 中改 `owner_id`？ | 负责人变更必须走 `POST /tasks/:id/assign`；`extra="forbid"` 直接拒绝非白名单字段（422） |
| 为什么不能直接在 `PATCH` 中改 `parent_id`？ | 上级变更必须走 `POST /tasks/:id/move`，统一做目标权限、新上级可建子任务/可建根、防环、已归档校验与审计（422 拒绝 `PATCH` 传入 `parent_id`） |
| 为什么不能物理删除数据或审计记录？ | v1 要求软删除归档、审计只追加；不提供修改/删除审计的 API |
| 任务业务字段与设计方案 6.1 示例的 `remark`？ | 实际个人版模型无 `remark`，按设计方案 18.1“以真实代码为准”映射实际字段，未引入 `remark` |

## 9. 参考资料

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)
- [`design-overview.md`](design-overview.md)
- [`functional-requirements.md`](functional-requirements.md)
- [`architecture.md`](architecture.md)
- [`api-design.md`](api-design.md)
- [`database-design.md`](database-design.md)
- [`security.md`](security.md)
- [`../../docs/ai/coding-standards.md`](../../docs/ai/coding-standards.md)
- [`../../docs/ai/testing-standards.md`](../../docs/ai/testing-standards.md)
- [`test-plan.md`](test-plan.md)
- [`deployment-guide.md`](deployment-guide.md)

## 10. 变更记录

| 日期 | 变更内容 |
|---|---|
| 2026-12-22 | 初始创建：按模块拆分自原通用开发指南，整理后端开发环境与规划命令（代码尚未实现） |
| 2026-12-22 | M0–M3 实现后同步：更新实际环境、结构、已验证命令、API 速查、权限与实现约定（67 项测试通过） |
| 2026-12-22 | 补充功能需求、架构、安全、API 设计、数据库设计文档，并同步参考资料与 API 设计链接 |
| 2026-12-24 | 新增离线备份上传接口 `POST /api/v1/admin/backups/upload`（同步 `def` 路由接收 `multipart/form-data` 的 `file` 字段，`python-multipart` 依赖，512 MB 上限，校验后落盘）；迁移恢复省略 `commit_id` 时操作 `trigger=upload`；100 passed |
| 2026-12-24 | 修复 GitLab 备份快照恢复校验和不匹配：校验和规范化整数值浮点数（兼容 `5.0`↔`5`）并兼容旧版浮点校验和；101 passed |
| 2026-12-24 | 文档同步：新增公共决策 `0003` 与前置决策 `dsh-ccteamtask-0007`，修订 `ccteamtask-0001/0002` 与公共 `0002`；开发/部署文档补充 `python-multipart` 依赖与离线 wheelhouse 验证记录 |
