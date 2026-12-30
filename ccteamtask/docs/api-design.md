# API 设计（ccteamtask）

## 1. 范围与当前状态

本文档说明后端 `ccteamtask` 对外 REST API 的认证、请求/响应约定、接口清单、错误码、权限要求与并发语义，依据 [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) 第十章及 [`app/routes/`](../app/routes/)、[`app/models.py`](../app/models.py)、[`app/services/`](../app/services/) 实际实现整理。

**当前状态（2026-12-29）**：全部接口（含任务移动 `/tasks/{id}/move`、数据库备份/恢复、离线备份上传、GitLab 数据迁移备份/恢复管理接口、归档任务彻底删除接口与帮助/反馈接口）已实现；后端 `pytest -q` 128 项通过（含真实 uvicorn HTTP/CORS 冒烟、统一任务 ID 迁移、任务移动、备份恢复与离线上传、迁移校验/恢复、彻底删除、帮助/反馈与 SQLite 连接跨线程使用回归测试）；前端通过 `openapi-typescript` 从 `/openapi.json` 生成请求类型。生产 HTTPS/反向代理与前端界面验收尚未执行。

## 2. 基本约定

| 项目 | 约定 |
|---|---|
| 基础路径 | `/api/v1`；健康检查为 `/health`（无前缀） |
| 认证 | 除 `/health` 外均需 `Authorization: Bearer <token>`；Token 前缀 `cct_` |
| 请求字段 | JSON 请求体字段使用 **snake_case**；Pydantic 模型 `extra="forbid"`，未知字段返回 422 |
| 响应字段 | 任务、用户、审计 DTO 使用 **camelCase**（如 `parentId`、`tokenStatus`、`actorName`） |
| 时间格式 | UTC ISO-8601 字符串，精确到秒，`Z` 结尾 |
| 日期字段 | `planned_date`、`actual_date` 格式 `YYYY-MM-DD` |
| 内容类型 | `Content-Type: application/json` |
| 错误体 | `{"error":{"code":"...","message":"..."}}`；`409 rev_conflict` 额外在顶层附 `"task": <最新任务 DTO>` |
| 文档 | FastAPI 默认提供 `/openapi.json`、`/docs`、`/redoc`（部署时应通过反向代理或网络策略限制访问） |
| CORS | `CORSMiddleware` 允许来源由 `CORS_ORIGINS` 控制（默认 `*`）；允许方法 `GET/POST/PATCH/DELETE/OPTIONS`，允许头 `Authorization`、`Content-Type`，`allow_credentials=False` |

### 2.1 认证流程

1. 管理员通过 `POST /api/v1/admin/users`、`POST /api/v1/admin/users/{id}/token/reset` 或 CLI `init-admin`/`reset-admin` 获取 Token 明文（仅返回/打印一次）。
2. 前端调用 `GET /api/v1/me` 校验 Token 与身份；成功后才保存凭据。
3. 后续请求携带 `Authorization: Bearer <token>`；服务端按 `token_hash = SHA-256(token)` 查找 `status='active'` 且 `token_status='active'` 的用户。
4. 缺少/格式错误 Token、Token 无效、用户被禁用/删除、Token 被禁用/删除/重置时统一返回 401 `unauthorized`。

### 2.2 响应 DTO

**任务 DTO**（`task_to_dto`）：

`id, code, parentId, ownerId, name, taskType, taskTag, status, plannedDate, actualDate, workload, coOwners, progress, riskNext, deliverable, rev, createdBy, createdAt, updatedBy, updatedAt, deletedAt, deletedBy, deleteBatch`

`id` 与 `parentId`（可空）为字符串，格式 `T-YYYYMMDD-XXXXXXXX`（首字母 + 7 位 Base32 随机码，团队任务由服务端生成且不可变）；`parent_id` 请求字段为同格式字符串。展示用 `code` 规则不变。

**用户 DTO**（`user_to_dto`）：

- 基础字段：`id, name, role, status, createdAt, updatedAt`。
- Token 字段：`tokenStatus, tokenPrefix, tokenResetAt, lastUsedAt`；**仅当请求者为 `system_admin` 时返回**（包括 `GET /users`、用户管理写接口）。非系统管理员查看用户列表时不返回 Token 字段。

**审计 DTO**（`audit_to_dto`）：

`id, at, actorId, actorName, action, entityType, entityId, entityLabel, changes, note`

`entityId` 统一为字符串：任务实体为统一格式任务 ID，用户/任务类型实体为原整数 ID 的十进制字符串。

其中 `changes` 为字段级 diff 对象（如 `{"owner_id":[旧,新]}`），无 diff 时为 `null`。

**帮助 DTO**：`{title, content, updatedBy, updatedByName, updatedAt}`。

**反馈 DTO**（`feedback_to_dto`）：`id, title, content, status, authorId, authorName, createdAt, updatedAt, closedAt, closedBy, deletedAt`；`status` 为 `open`/`closed`；`authorName` 为提交时姓名快照；`deletedAt` 非空表示已软删除。

## 3. 错误码与状态码

| HTTP | `error.code` | 触发场景 |
|---|---|---|
| 401 | `unauthorized` | 缺少 Bearer Token、Token 无效/被禁用/被重置、用户被禁用或删除 |
| 403 | `forbidden` | 已认证但无权限（非系统管理员访问管理接口、无任务创建/修改/指派/归档/恢复权限） |
| 404 | `task_not_found` | 任务不存在或已归档（普通任务接口、历史任务行不存在） |
| 404 | `parent_not_found` | 创建子任务时父任务不存在 |
| 404 | `user_not_found` | 用户不存在或已软删除（用户管理接口） |
| 404 | `not_found` | 未匹配路由 |
| 409 | `rev_conflict` | 乐观锁 `base_rev` 与当前任务 `rev` 不一致；响应顶层附 `task` 最新 DTO |
| 409 | `parent_archived` | 在已归档父任务下新建子任务 |
| 409 | `task_code_exists` | 创建或修改任务时提交的任务ID `code` 与其他任务（含已归档任务占用的编号）重复 |
| 409 | `task_not_deleted` | 恢复或彻底删除一个未归档任务 |
| 409 | `parent_deleted` | 恢复任务时其父任务仍处于归档状态 |
| 409 | `name_taken` | 创建/改名时非删除用户名重复 |
| 409 | `last_admin` | 降级、禁用或删除最后一个启用状态的系统管理员 |
| 409 | `user_owns_tasks` | 删除仍负责未归档任务的用户，或将仍负责未归档任务的用户设为系统管理员 |
| 409 | `no_token` | 对无 Token（`token_status='none'`）的用户启用/禁用 Token |
| 409 | `task_type_exists` | 新增任务类型时编码已存在 |
| 409 | `task_type_in_use` | 删除任务类型时仍被未归档任务引用；响应顶层附 `count`（引用任务数） |
| 404 | `task_type_not_found` | 删除的任务类型编码不存在 |
| 404 | `feedback_not_found` | 反馈留言不存在或已删除 |
| 404 | `backup_not_found` | 备份文件不存在或备份 ID 非法/越界 |
| 409 | `backup_incompatible` | 备份文件 `user_version` 高于当前服务支持版本，或当前数据库配置不支持在线恢复 |
| 422 | `invalid_backup` | 备份文件损坏、缺少核心数据表或版本信息无效 |
| 500 | `backup_failed` | 手工/自动备份执行失败（操作记录仍尽力写入） |
| 500 | `restore_failed` | 整库恢复失败（已验证文件校验错误使用 422/409） |
| 422 | `invalid_snapshot` | 迁移快照格式、校验和、引用、循环依赖或管理员约束校验失败；含 Token 凭据字段 |
| 409 | `migration_incompatible` | 迁移快照 `version` 或 `databaseVersion` 高于当前服务支持版本 |
| 422 | `invalid_restore_selection` | 迁移恢复模式非法，或选择覆盖未勾选任何数据域 |
| 422 | `missing_snapshot_users` | 选择覆盖仅恢复任务/类型时，快照引用的用户在本机不存在；响应顶层附 `missingUsers` |
| 500 | `migration_failed` | GitLab 业务数据恢复执行失败（自动回滚） |
| 422 | `validation_error` | 请求体/查询参数校验失败（字段缺失、未知字段、类型/长度/日期/枚举不合法等） |
| 422 | `invalid_owner` | 创建/指派时负责人不存在、未启用或为系统管理员 |
| 其他 | `http_error` | 其他 Starlette HTTP 异常（如 405） |

## 4. 接口清单

### 4.1 健康检查与身份

| 方法与路径 | 认证/权限 | 请求 | 成功响应 |
|---|---|---|---|
| `GET /health` | 无 | — | 200 `{"status":"ok"}` |
| `GET /api/v1/me` | 已认证 | — | 200 `{"id","name","role"}` |

### 4.2 用户与 Token 管理

| 方法与路径 | 认证/权限 | 请求 | 成功响应 |
|---|---|---|---|
| `GET /api/v1/users` | 已认证 | 查询 `assignable=true\|false`（默认 `false`） | 200 `{"users":[用户 DTO]}` |
| `POST /api/v1/admin/users` | `system_admin` | `{name, role}` | 201 `{"user": 用户 DTO（含 Token 字段）, "token": "cct_..."}` |
| `PATCH /api/v1/admin/users/{id}` | `system_admin` | `{name?, role?, status?}` | 200 `{"user": 用户 DTO}` |
| `DELETE /api/v1/admin/users/{id}` | `system_admin` | — | 200 `{"user": 用户 DTO}`（软删除） |
| `POST /api/v1/admin/users/{id}/token/reset` | `system_admin` | — | 200 `{"user": 用户 DTO, "token": "cct_..."}` |
| `POST /api/v1/admin/users/{id}/token/disable` | `system_admin` | — | 200 `{"user": 用户 DTO}` |
| `POST /api/v1/admin/users/{id}/token/enable` | `system_admin` | — | 200 `{"user": 用户 DTO}` |
| `DELETE /api/v1/admin/users/{id}/token` | `system_admin` | — | 200 `{"user": 用户 DTO}` |
| `GET /api/v1/admin/audit` | `system_admin` | 查询 `entity_type=user\|task\|task_type\|help\|feedback`（默认 `user`）、`limit=1..1000`（默认 200） | 200 `{"audit":[审计 DTO]}` |

要点：

- `GET /users`：默认返回所有用户（含 `disabled`/`deleted`）；`assignable=true` 仅返回 `status='active'` 且 `role<>'system_admin'` 的用户，用于指派候选。系统管理员请求时用户 DTO 含 Token 状态字段，其他角色不含。
- 创建用户：`name` 1–100 字符、去空白非空；`role` 为三级角色之一；立即生成 `active` Token；`name` 重复返回 409 `name_taken`。
- 修改用户：`name`/`role`/`status` 均可选，但显式传 `null` 返回 422；`status` 仅接受 `active`/`disabled`（删除走 DELETE）；无变化直接返回当前 DTO；改姓名/角色写 `user.update`，改状态写 `user.disable`/`user.enable`；两者同时变更时写两条审计，仅自增一次 `rev`。降级/禁用最后一个启用系统管理员返回 409 `last_admin`；把仍负责未归档任务的用户设为系统管理员返回 409 `user_owns_tasks`。
- 删除用户：软删除，需用户不负责未归档任务且不是最后一个启用系统管理员；删除时清空 Token（`token_hash`/`token_prefix` 置 NULL，`token_status='none'`）；返回用户 DTO（含 Token 字段）。
- Token 重置：为非删除用户生成新 Token，旧 Token 立即失效；响应明文仅此一次；审计 `user.reset_token`。
- Token 禁用/启用：用户无 Token（`none`）返回 409 `no_token`；状态已是目标值时直接返回，不增 `rev`、不写审计。
- Token 删除：清空 `token_hash`/`token_prefix` 并置 `token_status='none'`；已是 `none` 且无哈希时直接返回；否则写 `token.delete`。
- 审计列表：按 `id` 倒序，支持按实体类型过滤（`user`、`task` 或 `task_type`），默认返回最近 200 条、最多 1000 条。

### 4.3 全局任务类型元数据

任务类型以 `task_types` 表全局存储，初始预置 11 个类型（`DS/PO/PD/DT/PM/SP/OM/TM/CP/GA/IM`）；任务 DTO 的 `taskType` 仍保存类型编码字符串。DTO：`{id, code, name, createdBy, createdAt}`。

| 方法与路径 | 认证/权限 | 请求 | 成功响应 |
|---|---|---|---|
| `GET /api/v1/task-types` | 已认证 | — | 200 `{"taskTypes":[任务类型 DTO]}`（按 id 升序） |
| `POST /api/v1/task-types` | `can_manage_task_types`（`system_admin` / `task_admin`） | `{code, name}`；`code` 1–4 位字母（服务端去空白并转大写），`name` 1–100 字符去空白非空 | 201 任务类型 DTO；写 `task_type.create` 审计并自增全局 `rev` |
| `PATCH /api/v1/task-types/{code}` | `can_manage_task_types` | `{code?, name?}`（至少一个，禁止 null；`code` 1–4 位字母规范化大写，`name` 1–100 字符去空白非空） | 200 更新后任务类型 DTO；写 `task_type.update` 审计（仅变化字段）并自增全局 `rev`；无实际变化直接返回、不写审计 |
| `DELETE /api/v1/task-types/{code}` | `can_manage_task_types` | — | 200 被删除任务类型 DTO；写 `task_type.delete` 审计并自增全局 `rev` |

要点：

- 编码重复返回 409 `task_type_exists`；不存在返回 404 `task_type_not_found`。
- 修改编码时若目标编码已被其他类型占用返回 409 `task_type_exists`；若旧编码/旧名称仍被未归档任务引用返回 409 `task_type_in_use` 并附 `count`（仅改名称不受影响）；已归档任务不阻止修改编码。预置类型与个人台账 `TASK_TYPE_PRESETS` 一致：`DS/PO/PD/DT/PM/SP/OM/TM/CP/GA/IM`。
- 删除前检查未归档任务引用（精确匹配 `code`、类型 `name` 或旧格式 `名称(CODE)`）；仍被引用返回 409 `task_type_in_use` 且附 `count`，不修改数据；已归档任务不阻止删除。
- 任务的 `task_type` 字段保持自由字符串（不强制外键），以兼容历史任务与导入数据；前端新增/编辑下拉使用全局类型列表。

### 4.4 任务接口

| 方法与路径 | 认证/权限 | 请求 | 成功响应 |
|---|---|---|---|
| `GET /api/v1/tasks` | 已认证 | 查询 `since`（整数 ≥0，默认 0） | 200 `{"rev": <meta.rev>, "tasks":[任务 DTO]}` |
| `POST /api/v1/tasks` | 见权限矩阵 | `{code, name, parent_id?, owner_id?, task_type?, task_tag?, status?, planned_date?, actual_date?, workload?, co_owners?, progress?, risk_next?, deliverable?}` | 201 任务 DTO；`code` 由前端生成并提交，重复 409 `task_code_exists` |
| `PATCH /api/v1/tasks/{id}` | `canModify` | `{base_rev, name?, task_type?, task_tag?, status?, planned_date?, actual_date?, workload?, co_owners?, progress?, risk_next?, deliverable?}` | 200 任务 DTO |
| `POST /api/v1/tasks/{id}/assign` | `canAssign`（同 `canModify`） | `{base_rev, owner_id}` | 200 任务 DTO |
| `POST /api/v1/tasks/{id}/move` | `canMove`：`canModify` 且对新上级 `canCreateChild`（移到根需 `canCreateRoot`） | `{base_rev, parent_id}`（`parent_id=null` 为根） | 200 任务 DTO；审计 `update` `changes={"parent_id":[旧,新]}` |
| `DELETE /api/v1/tasks/{id}` | 整树归档权限 | `{base_rev}` | 200 被归档目标任务的 DTO（含 `deletedAt`/`deletedBy`/`deleteBatch`） |
| `POST /api/v1/tasks/{id}/restore` | 同归档权限 | `{base_rev}` | 200 恢复后目标任务 DTO |
| `GET /api/v1/tasks/{id}/history` | 已认证 | — | 200 `{"taskId": <id>, "history":[审计 DTO 倒序]}` |
| `GET /api/v1/archive` | 已认证 | — | 200 `{"tasks":[已归档任务 DTO]}`（按当前用户恢复权限过滤） |
| `DELETE /api/v1/archive/{id}` | 同归档/恢复权限 | `{base_rev}` | 200 `{"taskId": "...", "code": "...", "purgedCount": N}`；仅删除目标及其已归档后代（父任务含全部子任务，子任务不影响父/兄弟），写 `purge` 审计；未归档 409 `task_not_deleted`、不存在 404、无权限 403、冲突 409 `rev_conflict` |

#### 4.4.1 创建任务（`POST /tasks`）

- 请求字段约束：`code` 必填 1–100 字符去空白非空；`name` 1–200 字符去空白非空；`task_type` ≤64；`task_tag` ≤500；`status` 为 `待启动/进行中/已完成/暂停/取消`，默认 `待启动`；`planned_date`/`actual_date` 为 `YYYY-MM-DD`；`workload` ≥0；`co_owners` ≤500；`progress`/`risk_next`/`deliverable` ≤5000；未知字段 422。
- 父任务：`parent_id` 存在时，父任务不存在返回 404 `parent_not_found`，父任务已归档返回 409 `parent_archived`，并按 `can_create_child` 校验权限；根任务按 `can_create_root` 校验。
- 负责人：`owner_id` 未指定时默认当前操作者；必须是 `status='active'` 且非 `system_admin` 的用户，否则 422 `invalid_owner`（因此系统管理员新建任务时需显式指定负责人）。
- 编号与版本：`code`（任务ID）由前端按个人台账任务ID规则生成（根 `类型编码-两位序号`，子 `父任务ID-两位序号`）并随请求提交；服务端不生成编号，校验 `tasks.code` 全局唯一（含已归档任务），重复返回 409 `task_code_exists`；写操作自增全局 `rev` 并赋给新行 `rev`。
- 审计：写 `create`，`changes` 记录非空业务字段及 `owner_id` 的 `[null, 新值]`。
- 响应：201 任务 DTO。

#### 4.4.2 修改任务（`PATCH /tasks/{id}`）

- `base_rev` 必填；白名单业务字段可选（`code`、`name`、`task_type`、`task_tag`、`status`、`planned_date`、`actual_date`、`workload`、`co_owners`、`progress`、`risk_next`、`deliverable`）；`code` 为任务ID，去空白非空、≤100 字符，与任何其他任务（含已归档任务）重复返回 409 `task_code_exists`。
- 非白名单字段（如 `owner_id`、`id`、`parent_id`、`deleted_*`、`rev`）会被 `extra="forbid"` 拒绝（422 `validation_error`）；其中负责人变更走 `/assign`，上级变更走 `/move`；`code`/`name`/`status` 显式传 `null` 返回 422；其他可选字段可传 `null` 清空。
- 已归档/不存在任务返回 404 `task_not_found`；无权限 403；`base_rev` 不匹配返回 409 `rev_conflict` 并附最新 `task`；任务ID重复返回 409 `task_code_exists`（不附 `task`）。
- 只记录并更新实际变化字段；无字段变化直接返回当前 DTO，不自增 `rev`、不写审计。
- 更新 SQL 带 `WHERE id=? AND rev=?` 二次校验；受影响行数不为 1 时回滚并返回 409 `rev_conflict`（附最新任务）。
- 成功后写 `update` 审计，`changes` 仅含变化字段的 `[旧, 新]`。

#### 4.4.3 指派负责人（`POST /tasks/{id}/assign`）

- 权限同 `canModify`；任务已归档/不存在 404；负责人必须为启用状态非系统管理员，否则 422 `invalid_owner`。
- `base_rev` 不匹配 409 `rev_conflict`（附最新任务）。
- 新负责人与当前负责人相同：直接返回当前 DTO，不自增 `rev`、不写审计。
- 成功：更新 `owner_id`、自增 `rev`、写 `assign` 审计，`changes={"owner_id":[旧,新]}`；返回任务 DTO。

#### 4.4.4 移动任务（`POST /tasks/{id}/move`）

- 请求体 `{base_rev, parent_id}`；`parent_id=null` 表示移到根任务。
- 目标任务不存在或已归档返回 404 `task_not_found`。
- 新上级存在性校验：不存在 404 `parent_not_found`；已归档 409 `parent_archived`；为自身或后代 409 `invalid_parent`。
- 权限 `can_move`：`canModify` 目标任务，且对新上级满足 `can_create_child`（任务管理员/任务负责人对上级需 `own(父) ∨ under(父)`）；移到根任务需 `can_create_root`（`task_admin`/`system_admin`，`task_owner` 403）；系统管理员可移动任意未归档任务到任意未归档任务下或根。
- `base_rev` 不匹配返回 409 `rev_conflict` 并附最新 `task`；新上级与当前上级相同直接返回当前 DTO，不自增 `rev`、不写审计。
- 成功：仅更新目标任务 `parent_id`（子树随根节点整体移动），自增全局 `rev` 并赋给该任务 `rev`；写 `update` 审计 `changes={"parent_id":[旧,新]}`；不修改 `code`，不级联子任务 `code`。

#### 4.4.5 归档与恢复

- **归档** `DELETE /tasks/{id}`：请求体 `{base_rev}`。
  - 目标任务不存在或已归档返回 404 `task_not_found`。
  - 收集目标及其所有未归档后代，按 `can_archive_subtree` 检查整树权限（任一节点不满足整体 403，不产生部分归档）。
  - 目标 `rev` 与 `base_rev` 不一致返回 409 `rev_conflict`（附目标最新任务）。
  - 生成 UUID `delete_batch`；所有被归档节点写同一 `deleted_at`、`deleted_by`、`delete_batch`、新 `rev`、`updated_by`、`updated_at`；自增一次全局 `rev`。
  - 写一条 `archive` 审计（实体为目标任务，`note` 记录“归档子树，共 N 个任务”）；返回目标 DTO。
- **恢复** `POST /tasks/{id}/restore`：请求体 `{base_rev}`。
  - 任务不存在返回 404 `task_not_found`；任务未归档返回 409 `task_not_deleted`。
  - 若任务有 `delete_batch`，取该批次全部节点恢复；否则只恢复该任务。
  - 按 `can_restore_subtree` 校验权限（同归档规则：任一节点不满足整体 403）。
  - 若任务的父任务仍处于归档状态返回 409 `parent_deleted`。
  - 目标 `rev` 与 `base_rev` 不一致返回 409 `rev_conflict`（附目标最新任务）。
  - 整批清空 `deleted_at`/`deleted_by`/`delete_batch`，写同一新 `rev`、`updated_by`、`updated_at`；自增一次全局 `rev`。
  - 写一条 `restore` 审计（`note` 记录“恢复子树，共 N 个任务”）；返回目标任务 DTO。
- **归档列表** `GET /archive`：返回全部已归档任务，按 `deleted_at DESC, id DESC` 排序；系统管理员可见全部，其他用户按每条记录所属 `delete_batch` 的整批恢复权限过滤。
- **彻底删除** `DELETE /archive/{id}`：请求体 `{base_rev}`。
  - 任务不存在（含已彻底删除）返回 404 `task_not_found`；任务未归档返回 409 `task_not_deleted`。
  - 收集目标本身及其全部已归档后代（按 `id` 去重）；不按 `delete_batch` 扩大范围，删除子任务不影响父任务与兄弟子任务，删除父任务连同其下全部已归档子任务一并删除。
  - 复用 `can_restore_subtree` 校验权限（任一节点不满足整体 403 `forbidden`）；目标 `rev` 与 `base_rev` 不一致返回 409 `rev_conflict`（附目标最新任务）。
  - 自增一次全局 `rev`；按后代优先（叶→根）顺序物理删除节点，避免 `tasks.parent_id` 自引用外键阻塞；写一条 `purge` 审计（实体为目标任务，`note` 记录“彻底删除归档任务，共 N 个任务”）；返回 `{"taskId", "code", "purgedCount"}`。

#### 4.3.5 同步查询（`GET /tasks?since=`）

- 响应：`{"rev": <当前 meta.rev>, "tasks": [...]}`。
- `since=0`（或 `since<=0`）：返回所有未归档任务（`deleted_at IS NULL`），按 `id` 升序；不含归档墓碑。
- `since>0`：返回 `rev > since` 的任务，包含已归档任务（作为墓碑，客户端按 `deletedAt` 非空从本地缓存移除），按 `id` 升序。
- 任意已认证用户可拉取全量团队任务；响应包含全部团队任务，不做按用户过滤。
- 客户端应保存响应 `rev` 为 `lastRev`，下次以 `since=lastRev` 增量拉取。

#### 4.3.6 任务历史（`GET /tasks/{id}/history`）

- 任务行不存在返回 404 `task_not_found`；已归档任务仍可查询历史。
- 返回该任务 `audit_log`（`entity_type='task' AND entity_id=id`）按 `id` 倒序的全部条目，包含 `create/update/assign/archive/restore/purge`；`changes` 为字段级 diff；彻底删除后任务行不存在，接口返回 404（审计仍保留）。

### 4.5 数据库备份与恢复（仅 `system_admin`）

| 方法与路径 | 请求 | 成功响应 |
|---|---|---|
| `GET /api/v1/admin/backups` | — | 200 `{"backups":[备份 DTO], "schedule":{"enabled":bool,"time":"HH:MM","nextRunAt":string\|null,"retentionDays":int}}` |
| `POST /api/v1/admin/backups` | — | 201 `{"backup": 备份 DTO, "operation": 操作 DTO}`（同步完成手工备份） |
| `POST /api/v1/admin/backups/upload` | `multipart/form-data` 文件字段 `file`（`.db` 二进制，上限 512 MB） | 201 `{"backup": 备份 DTO, "operation": 操作 DTO}`（离线上传 `.db` 备份，校验后落盘并进入备份列表） |
| `POST /api/v1/admin/backups/restore` | `{"backup_id":"YYYY-MM/文件名.db"}` | 200 `{"operation": 操作 DTO, "backup": 备份 DTO, "safetyBackup": 备份 DTO}`（同步完成整库恢复） |
| `GET /api/v1/admin/backups/operations` | 查询 `limit=1..1000`（默认 200） | 200 `{"operations":[操作 DTO]}`（按操作 ID 倒序） |

**备份 DTO**（camelCase）：`id`（备份根目录下相对路径，如 `2026-12/ccteamtask-20261224-040000.db`）、`month`、`fileName`、`createdAt`、`sizeBytes`、`sha256`、`userVersion`、`trigger`（`manual`/`auto`/`pre_restore`/`upload`，外部放入文件可为 `null`）。

**操作 DTO**：`id`、`type`（`backup`/`restore`/`migration_restore`）、`trigger`（`manual`/`auto`/`pre_restore`/`gitlab`/`upload`）、`status`（`success`/`failed`）、`startedAt`、`finishedAt`、`durationMs`、`backupId`、`safetyBackupId`、`sizeBytes`、`sha256`、`userVersion`、`actorId`（自动备份为 `null`）、`actorName`（自动备份为 `system`）、`error`（失败安全摘要）、`removedBackups`（本次备份后清理删除的旧备份 ID 列表，无清理时为空数组）；`migration_restore` 额外包含 `mode`、`domains`、`gitlabCommitId`、`snapshotCreatedAt`、`snapshotChecksum`、`summary`（各域新增/更新/跳过/归档统计）、`actorActive`。

要点：

- 权限判断为 `permissions.can_manage_backups`，仅 `system_admin`；其余角色 403，未认证 401。
- 备份文件位于 `BACKUP_DIR`（默认数据库文件同级 `backup/`）下的 `YYYY-MM/` 子目录；仅允许恢复该目录内合法相对路径的 `.db` 文件，拒绝绝对路径、`..`、反斜杠、非 `.db` 与符号链接。
- 人工/自动/恢复前备份统一串行执行；备份通过 SQLite 在线备份 API 生成临时文件、完整性校验后原子重命名。
- 离线上传：接收 `multipart/form-data` 的 `file` 字段（FastAPI `UploadFile`），分块读取写入备份目录隐藏临时文件并限制不超过 512 MB；空文件、完整性/核心表/版本校验失败返回 422 `invalid_backup`，版本过高返回 409 `backup_incompatible`，超限返回 413 `backup_too_large`；校验通过后生成 `upload-YYYYMMDD-HHMMSS.db`、计算 SHA-256、写入 `0o600` 权限并记成功操作（`type=backup, trigger=upload`），失败清理临时文件并记失败操作。
- 恢复接口认证使用短连接并在认证后释放；处理时进入进程内独占维护门控，等待在途数据库访问结束，新普通请求短暂等待，完成后无需重启继续服务。恢复前自动生成 `pre_restore` 安全备份，先校验并在暂存文件上迁移旧版本，再原子替换数据库文件。
- 操作记录独立保存在备份根目录 `operations.jsonl`，不写业务数据库与 `audit_log`，不递增 `meta.rev`；整库恢复后仍可查询备份/恢复历史。
- 旧备份清理：`BACKUP_RETENTION_DAYS` 默认 30，设为 0 关闭；每次成功自动/手工备份后删除备份根目录 `YYYY-MM/*.db` 中超过保留天数且非最新保留项的文件，始终保留最新至少 1 份，并移除空的月份目录；清理结果记录在操作 DTO 的 `removedBackups`。`pre_restore` 恢复前安全备份不触发清理。
- 恢复会回滚整个数据库（含用户与 Token 哈希、任务、任务类型、审计与 `rev`）；恢复旧备份后当前 Token 可能失效。备份文件下载与手工删除接口暂不提供。

### 4.6 GitLab 数据迁移备份与恢复（仅 `system_admin`）

GitLab API 调用由管理员浏览器端执行；后端只负责快照生成、校验预览与恢复，不保存 GitLab Token。

| 方法与路径 | 请求 | 成功响应 |
|---|---|---|
| `GET /api/v1/admin/migrations/export` | — | 200 `{"snapshot": 迁移快照}` |
| `POST /api/v1/admin/migrations/preview` | `{"snapshot": 快照, "mode": "overwrite"\|"merge"\|"selective", "domains": ["users"\|"tasks"\|"audit"]}` | 200 `{"valid":true, "summary":..., "warnings":[...], "missingUsers":[], "actorActive":bool, "mode":..., "domains":[...]}` |
| `POST /api/v1/admin/migrations/restore` | 同上 + 可选 `commit_id`（缺省表示离线快照，操作 `trigger=upload`；带 `commit_id` 表示 GitLab 快照，`trigger=gitlab`） | 200 `{"operation": 操作 DTO, "safetyBackup": 备份 DTO, "result": {"mode","domains","summary","actorActive","warnings"}, "actorActive": bool}` |

**迁移快照格式**：`schema="ccteamtask-team-snapshot"`、`version=1`、`createdAt`、`createdBy`（仅 id/name）、`databaseVersion`、`counts`、`checksum`（对 `data` 规范 JSON 的 SHA-256）、`data` 包含 `meta`（rev/rootSeq）、`users`、`taskTypes`、`tasks`、`auditLogs`。`users` 仅含资料字段，严禁输出或接受 `token`/`tokenHash`/`tokenPrefix`/`tokenStatus`/`tokenResetAt`/`lastUsedAt` 等凭据字段；任务 ID 为字符串 `T-...`，`tasks`/`auditLogs` 包含归档任务与审计记录。

要点：

- 导出在单个只读事务内完成五张表一致快照，不写 `audit_log`、不递增 `meta.rev`；校验和由服务端重算，客户端仅传输文件内容。校验和计算对数值做规范化（`5.0` 与 `5` 等价），兼容浏览器 JSON 往返；校验同时接受旧版按原始浮点计算的校验和，修改数据仍会被拒绝。
- 恢复先校验快照（schema/version/checksum/counts、用户角色与唯一性、至少一名启用系统管理员、任务 ID/编码唯一与父子无环、用户引用、审计结构），校验失败不写库；通过后进入独占门控与操作互斥锁，先生成 `pre_restore` 安全备份，再在单事务内应用，提交前执行 `PRAGMA foreign_key_check`。
- 恢复模式：`overwrite` 完全覆盖用户资料、任务与类型、审计；`merge` 按用户名/类型编码/任务ID 跳过已存在、仅新增缺失，审计按事件指纹去重追加且不删除本机数据；`selective` 仅覆盖勾选数据域（`tasks` 含任务类型）。
- 用户按用户名匹配：本机同名用户保留 Token，仅更新资料；快照新增用户无 Token；覆盖模式快照外的本机用户软删除并清空 Token。选择覆盖任务域但未选用户域时，任务引用用户按用户名映射本机用户，缺失则返回 422 `missing_snapshot_users` 并列出 `missingUsers`。
- 任务按 `code` 映射本机任务 ID，父子关系重建；所有写入/更新/归档任务使用本次新的全局 `rev`，覆盖模式下快照外本机未归档任务写为归档墓碑（软删除），避免物理删除并让客户端增量同步感知删除；`meta.rev` 单调递增。
- 操作记录写入 `operations.jsonl` 的 `migration_restore` 条目，不写业务审计；`actorActive=false` 表示当前管理员恢复后不在快照中或非启用状态，Token 已失效，需重新登录或 CLI `reset-admin`。
- 离线快照：管理员可在前端读取本地导出的迁移快照 JSON（裸快照或 `{"snapshot": 快照}` 导出响应），复用上述 `preview`/`restore` 接口提交完整快照并恢复，不连接 GitLab；恢复时省略 `commit_id`，操作记录 `trigger=upload`、`gitlabCommitId=null`。

### 4.7 帮助与反馈

| 方法与路径 | 认证/权限 | 请求 | 成功响应 |
|---|---|---|---|
| `GET /api/v1/help` | 已认证 | — | 200 `{"help": 帮助 DTO \| null}` |
| `PATCH /api/v1/admin/help` | `system_admin` | `{title, content}`（标题 1–200、正文 1–200000，去空白非空） | 200 帮助 DTO；无变化直接返回，不增 `rev`/审计；更新写 `help.update` 审计并自增 `rev` |
| `GET /api/v1/feedback` | 已认证 | 查询 `page`（≥1，默认 1）、`page_size`（1–100，默认 10）、`keyword`（≤200，标题/正文模糊）、`author`（≤100，提出人姓名快照模糊）、`date_from`/`date_to`（`YYYY-MM-DD`，UTC 日期闭区间）、`status`（`open\|closed`） | 200 `{"items":[反馈 DTO], "total", "page", "pageSize", "totalPages"}`，按 `created_at DESC, id DESC` |
| `POST /api/v1/feedback` | 已认证 | `{title, content}`（标题 1–200、正文 1–5000，去空白非空） | 201 反馈 DTO；写 `feedback.create` 审计并自增 `rev` |
| `PATCH /api/v1/feedback/{id}` | 已认证且为作者 | `{title?, content?}`（至少一个，禁止 null） | 200 反馈 DTO；非作者 403；不存在/已删除 404；无变化不增 `rev`/审计；已关闭仍可编辑且状态不变 |
| `POST /api/v1/feedback/{id}/close` | `system_admin` | — | 200 反馈 DTO；已关闭直接返回；否则写 `feedback.close` 审计并自增 `rev` |
| `POST /api/v1/feedback/{id}/reopen` | `system_admin` | — | 200 反馈 DTO；已打开直接返回；否则写 `feedback.reopen` 审计并自增 `rev` |
| `DELETE /api/v1/feedback/{id}` | `system_admin` | — | 200 反馈 DTO（软删除，含 `deletedAt`）；写 `feedback.delete` 审计并自增 `rev`；不存在/已删除 404 |

要点：

- 反馈检索的 `keyword`/`author` 使用 LIKE 并转义 `%`/`_`/`\`，特殊字符按字面匹配；`date_from > date_to` 或日期格式非法返回 422 `validation_error`；`keyword`/`author` 去空白后为空按未提供处理。
- 帮助无文档时返回 `help: null`；保存为 upsert（`id=1`），审计 `changes` 记录标题变化与 `contentLength` 变化，不保存整篇 Markdown。
- 帮助编辑与反馈管理仅 `system_admin`；反馈编辑仅作者本人（`permissions.can_edit_feedback`），系统管理员也不能编辑他人留言，只能关闭/重开/删除。
- 帮助与反馈写操作同样自增全局 `meta.rev`，但 `GET /tasks?since=` 不会返回新任务；GitLab 迁移快照不包含帮助/反馈数据。

## 5. 权限矩阵（服务端唯一权威）

权限纯函数位于 [`app/permissions.py`](../app/permissions.py)：

- `own(u,t) ≡ t.owner_id = u.id`
- `under(u,t) ≡ t 的祖先链上存在节点 a 使 own(u,a)`
- `isRoot(t) ≡ t.parent_id IS NULL`

| 操作 | `system_admin` | `task_admin` | `task_owner` |
|---|---|---|---|
| 新建根任务 | 允许 | 允许 | 403 |
| 新建子任务 | 任意父任务 | `own(父) ∨ under(父)` | `own(父) ∨ under(父)` |
| 修改/指派任务 | 任意未归档任务 | 根任务本身，或 `own(t) ∨ under(t)` | `own(t) ∨ under(t)` |
| 移动任务 | 任意未归档任务到任意未归档上级/根 | 同修改且对新上级可建子任务；移到根需可建根任务 | 同左且不能移到根 |
| 整树归档/恢复/彻底删除 | 任意 | 根目标任务直接允许；否则子树/批次内每个节点均需 `can_modify` | 子树/批次内每个节点均需 `can_modify` |
| 查看任务、历史、归档列表 | 允许 | 允许 | 允许 |
| 用户管理、Token 管理、管理审计 | 允许 | 403 | 403 |
| 数据库备份、恢复与操作记录 | 允许 | 403 | 403 |
| GitLab 数据迁移快照导出、预览、恢复与操作记录 | 允许 | 403 | 403 |

补充约束：

- 负责人必须是 `status='active'` 且 `role<>'system_admin'` 的用户；创建与指派均校验（422 `invalid_owner`）。
- 权限校验始终读取服务端最新任务与祖先链；`PATCH` 不允许修改 `owner_id` 与 `parent_id`，负责人变更必须走 `/assign`，上级变更必须走 `/move`（禁止移入自身或后代，禁止移入已归档任务）。
- 归档/恢复整树权限任一节点不满足即整体 403，不产生部分成功。

## 6. 并发、事务与一致性语义

- 每个写请求在单个 SQLite `BEGIN IMMEDIATE` 事务内完成权限校验、业务校验、`base_rev` 校验、数据修改、全局 `rev` 自增与审计写入；任一步失败整体回滚。
- `base_rev` 是客户端读取到的任务 `rev`；不匹配返回 409 `rev_conflict` 并在顶层附 `task` 最新 DTO，客户端刷新缓存并保留草稿重提。
- 任务修改/指派/移动使用 `WHERE id=? AND rev=?` 更新并校验 `rowcount=1`，防止校验后并发覆盖。
- 归档/恢复整批节点共享同一新 `rev`；目标节点 `base_rev` 用于冲突判断。
- 无变化写操作（`PATCH` 无字段变化、`/assign` 同负责人、`/move` 同上级、Token 状态重复设置）不增 `rev`、不写审计。
- 用户管理写操作也自增全局 `meta.rev`；`GET /tasks?since=` 只返回任务变化，用户目录需单独调用 `GET /users` 刷新。

## 7. 请求/响应示例

```json
// GET /api/v1/me
{"id": 1, "name": "管理员", "role": "system_admin"}
```

```json
// PATCH /api/v1/tasks/T-20261224-7K3M9QX2 请求
{"base_rev": 7, "status": "进行中", "progress": "已完成接口联调"}
```

```json
// 409 rev_conflict 响应
{
  "error": {"code": "rev_conflict", "message": "任务已被他人修改"},
  "task": {
    "id": "T-20261224-7K3M9QX2", "code": "3.1", "parentId": "T-20261223-9M2QX7KP", "ownerId": 5,
    "name": "实现任务台账", "status": "进行中",
    "rev": 9, "createdBy": 1, "createdAt": "2026-12-22T08:00:00Z",
    "updatedBy": 2, "updatedAt": "2026-12-22T09:00:00Z",
    "deletedAt": null, "deletedBy": null, "deleteBatch": null
  }
}
```

```json
// GET /api/v1/tasks?since=7 响应（节选）
{
  "rev": 9,
  "tasks": [
    {"id": "T-20261224-7K3M9QX2", "code": "3.1", "rev": 9, "deletedAt": null, "deletedBy": null, "deleteBatch": null}
  ]
}
```

## 8. 兼容性与演进约定

- 路径版本前缀 `/api/v1`；不破坏既有字段语义的前提下可新增可选字段；删除/重命名字段或改变错误码需同步更新本文件、前端类型与测试。
- 请求字段保持 snake_case、响应 DTO 保持 camelCase；新增任务业务字段需同时更新 Pydantic 模型、SQL 迁移、白名单 `BUSINESS_FIELDS`、DTO、审计 diff、前端类型与文档。
- 错误响应统一 `{error:{code,message}}`；新增错误码需登记到第 3 节并补充测试。
- `GET /tasks` 的增量语义依赖全局 `meta.rev` 与 `tasks.rev`；新增写接口必须遵守同一事务内自增 `rev` 与审计规则。

## 9. 相关文档

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) — 权威设计方案（第十章 API、第八章权限）
- [`database-design.md`](database-design.md) — 数据库设计
- [`architecture.md`](architecture.md) — 后端模块架构
- [`security.md`](security.md) — 后端安全设计
- [`functional-requirements.md`](functional-requirements.md) — 后端功能需求
- [`development-guide.md`](development-guide.md) — 后端开发指南
- [`test-plan.md`](test-plan.md) — 后端测试计划
- [`deployment-guide.md`](deployment-guide.md) — 后端部署指南
- [`../README.md`](../README.md) — 后端模块说明
