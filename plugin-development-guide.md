# 插件开发指南（基于 ccteamtask 后端）

> 本文档是自定义前端插件（例如 DSH 前端插件）开发时的**初始投喂材料**，面向开发者与 AI 编程助手，集中说明 `ccteamtask` 后端的业务字段、数据模型、接口规范、权限、同步与并发约定。后续各用户的插件可以自行开发定制，但团队数据必须遵循本文档描述的服务端契约。
>
> **状态（2026-12-29）**：后端 M0–M3 功能、任务移动、全局任务类型、备份/恢复与数据迁移接口已实现，`ccteamtask/` 下 `pytest -q` 119 项通过；生产 HTTPS/反向代理、生产环境定时自动备份、真实 GitLab 仓库联调尚未验证；前端界面手工验收尚未执行。本文档依据后端实际代码与模块文档整理；若本文档与后端代码、[`ccteamtask设计方案V1.5.md`](docs/ccteamtask设计方案V1.5.md) 冲突，以后端代码与权威设计方案为准。

## 0. 给 AI 编程助手的使用说明

开始编写插件前，先建立以下认知：

1. **服务端是团队数据的唯一权威**：团队任务、用户、任务类型、审计只能通过 `ccteamtask` 的 `/api/v1` REST API 读写；插件不得直接打开/复制/修改服务端 SQLite 文件，也不得在本地伪造团队数据后假装写入成功。
2. **权限判断只在服务端**：真实授权由 `ccteamtask/app/permissions.py` 决定；插件可以做按钮显隐提示，但不能把前端提示当作安全边界。
3. **先查契约再写代码**：字段名、约束、错误码、接口路径以本文档与后端实际代码/OpenAPI 为准，不得自行编造字段、接口或状态值。后端启动后可访问 `/openapi.json` 获取请求模型类型（前端可用 `openapi-typescript` 生成请求类型）。
4. **写操作必须携带 `base_rev`**（按接口要求）：遇到 `409 rev_conflict` 时用响应顶层附带的最新 `task` 刷新本地缓存与 `base_rev`，保留用户草稿并提示重试，不自动合并。
5. **Token 安全**：Token 明文只在创建/重置用户时返回一次；插件只能通过 `Authorization: Bearer <token>` 发送，不得写入 URL、`console.log`、错误上报、导出内容或文档。
6. **个人数据与 `taskExt` 永不上传**：如果插件实现个人台账，个人任务、偏好、日志、聊天缓存等只保存在本地并按 `userId` 隔离；服务端不接触个人数据。
7. **不做已排除能力**：不实现待签收/签收/拒绝、团队任务下的个人子任务、离线团队写队列、实时推送（WebSocket/SSE）、多租户、自定义角色等；不引入后端已排除的技术架构。
8. **不把未验证内容写成已通过**：交付时区分已实现/已验证与未验证/未执行；不能声称跑过实际没跑的命令或测试。

## 1. 系统概览与接入准备

| 项目 | 值 |
|---|---|
| 服务名称 | `ccteamtask`（FastAPI title：`CCTeamTask API`，version `0.1.0`） |
| 服务端技术栈 | Python >= 3.12、FastAPI、Pydantic v2、标准库 `sqlite3`（同步）、uvicorn、`python-multipart`（备份上传表单） |
| API 前缀 | `/api/v1`；健康检查 `/health`（无前缀、无需认证） |
| 数据存储 | 服务端 SQLite 单文件（默认 `ccteamtask/data/ccteamtask.db`，WAL 模式），仅服务端访问 |
| 认证方式 | `Authorization: Bearer <token>`，Token 前缀 `cct_` |
| 响应数据命名 | 请求体字段 `snake_case`；响应 DTO 字段 `camelCase` |
| 默认本地地址 | `http://127.0.0.1:8000`（后端 `.env` 的 `HOST`/`PORT` 可改） |
| OpenAPI | `/openapi.json`、`/docs`、`/redoc`（生产部署应通过反向代理或网络策略限制访问） |

### 1.1 后端配置与启动（开发联调用）

后端配置位于 `ccteamtask/.env`（模板 `ccteamtask/.env.example`），进程环境变量优先：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `HOST` | `127.0.0.1` | `python -m app` 监听地址 |
| `PORT` | `8000` | `python -m app` 监听端口 |
| `DB_PATH` | `ccteamtask/data/ccteamtask.db` | SQLite 文件路径（相对代码目录，启动自动创建 `data/`） |
| `CORS_ORIGINS` | `*` | 允许来源；默认 `*` 便于本地联调，公网部署应收紧为逗号分隔白名单 |
| `BACKUP_ENABLED` | `true` | 每日自动备份开关 |
| `BACKUP_TIME` | `04:00` | 每日自动备份时间（服务器本地时间，`HH:MM`） |
| `BACKUP_DIR` | 数据库文件同级 `backup/` | 备份根目录（按月 `YYYY-MM/` 子目录） |
| `BACKUP_RETENTION_DAYS` | `30` | 旧备份保留天数；成功自动/手工备份后清理超期备份并至少保留最新 1 份；`0` 关闭清理 |

本地启动与初始化（在 `ccteamtask/` 目录，命令已由后端文档验证）：

```powershell
# 安装依赖（已有 .venv 时直接使用）
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install fastapi uvicorn python-multipart pytest httpx
# 初始化首个系统管理员，Token 仅打印一次，请立即保存
.\.venv\Scripts\python.exe -m app.cli init-admin --name admin
# 启动后端（读取 .env）
.\.venv\Scripts\python.exe -m app
# 健康检查：GET http://127.0.0.1:8000/health -> 200 {"status":"ok"}
```

### 1.2 跨域（CORS）与请求约定

- 后端使用 `CORSMiddleware`：允许方法 `GET/POST/PATCH/DELETE/OPTIONS`，允许头 `Authorization`、`Content-Type`，`allow_credentials=False`。
- 插件请求使用 Bearer Token 鉴权，不要依赖 Cookie；现有 `dsh-ccteamtask` 的 fetch 统一使用 `credentials: 'omit'`。
- 除 `/health` 外所有 `/api/v1` 接口都需要 `Authorization: Bearer <token>`。
- 请求体默认 `Content-Type: application/json`；仅备份上传接口使用 `multipart/form-data` 的 `file` 字段。
- 所有请求模型均为 `extra="forbid"`：提交未声明字段会返回 `422 validation_error`。
- 时间字段统一为 UTC ISO-8601，精确到秒、`Z` 结尾（如 `2026-12-22T08:00:00Z`）；日期字段（`planned_date`/`actual_date`）格式为 `YYYY-MM-DD`。
- 错误响应统一为 `{"error":{"code":"...","message":"..."}}`；`409 rev_conflict` 额外在顶层附 `"task": <最新任务 DTO>`；`409 task_type_in_use` 额外附 `"count": <引用任务数>`；`422 missing_snapshot_users` 额外附 `"missingUsers": [...]`。

## 2. 认证、身份与 Token

### 2.1 Token 生命周期

- Token 格式：`cct_` + 32 字节密码学安全随机数 base64url（无 padding）。
- 服务端只保存 `token_hash = SHA-256(token)` 与前 8 位前缀 `token_prefix`，明文永不入库。
- 明文只在以下位置出现一次：
  - `POST /api/v1/admin/users` 响应中的 `token`
  - `POST /api/v1/admin/users/{id}/token/reset` 响应中的 `token`
  - CLI `init-admin` / `reset-admin` 输出
- 认证通过条件：`Authorization: Bearer <token>` 存在，且按 `token_hash` 查到用户满足 `status='active'` 且 `token_status='active'`。
- 用户被禁用/删除、Token 被禁用/删除/重置后，旧 Token 立即失效（401）。
- Token 管理（重置/禁用/启用/删除）仅 `system_admin` 可操作；无 Token 用户启用/禁用返回 `409 no_token`；重复设置同一状态不增 `rev`、不写审计。

### 2.2 登录与身份校验流程（推荐实现）

1. 用户在插件界面输入**服务地址**与 **Access Token**（Token 输入框使用 `type=password`，提供显示/隐藏与清除）。
2. 使用显式输入的服务地址与 Token 调用 `GET /api/v1/me` 校验身份；验证成功前不要把凭据写入持久化存储。
3. 成功后保存 `{baseUrl, token}` 与身份快照 `{userId, name, role, baseUrl}` 到本地存储（按插件约定集中管理，见 §11.4）。
4. 插件启动时若已有凭据：先打开本地缓存渲染界面，再异步调用 `GET /me` 校验；401 时清理凭据并回到未登录状态；网络失败时保留个人台账可用、团队台账只读并提示服务不可用/数据可能过期。
5. 后续请求统一由 API 封装附加 `Authorization: Bearer <token>` 与 `credentials: 'omit'`；401 统一触发清理与重新登录流程。

`GET /api/v1/me` 成功响应（仅含身份基础信息）：

```json
{"id": 1, "name": "管理员", "role": "system_admin"}
```

### 2.3 用户 DTO

`GET /api/v1/users` 与用户管理写接口返回用户 DTO：

- 基础字段：`id`（整数）、`name`、`role`、`status`、`createdAt`、`updatedAt`。
- Token 字段：`tokenStatus`、`tokenPrefix`、`tokenResetAt`、`lastUsedAt`——**仅当请求者为 `system_admin` 时返回**；其他角色调用 `GET /users` 不返回这些字段。
- `status` 取值：`active`、`disabled`、`deleted`（`deleted` 为软删除）。
- `role` 取值：`system_admin`、`task_admin`、`task_owner`。

```json
// system_admin 请求 GET /api/v1/users 时的用户 DTO 示例
{
  "id": 5,
  "name": "张三",
  "role": "task_owner",
  "status": "active",
  "createdAt": "2026-12-22T08:00:00Z",
  "updatedAt": "2026-12-22T08:00:00Z",
  "tokenStatus": "active",
  "tokenPrefix": "cct_ab12",
  "tokenResetAt": "2026-12-22T08:00:00Z",
  "lastUsedAt": null
}
```

### 2.4 Token 安全红线

- Token 不进入 URL query、`console.log`、错误上报、导出文件或文档。
- 不要把 Token 交给无关模块；建议像现有 `dsh-ccteamtask` 一样由单独的 `tokenStore` 模块集中读写。
- 日志、错误信息、界面提示不得展示 Token 明文或哈希。
- 生产环境必须通过 HTTPS 访问后端（生产反向代理/HTTPS 尚未实操验证，但属于部署要求）。

## 3. 角色与权限模型

### 3.1 三级固定角色

| 角色 | 中文名 | 职责 |
|---|---|---|
| `system_admin` | 系统管理员 | 管理用户与 Token、管理任意任务、查看与执行数据库备份/恢复、管理任务类型、查看管理审计 |
| `task_admin` | 任务管理员 | 新建根任务；管理根任务本身及责任范围内的任务；管理全局任务类型；可移动任务到根或允许的上级 |
| `task_owner` | 任务负责人 | 在责任范围内创建子任务、修改/指派/移动任务；不能新建根任务；不能管理用户/备份；不能管理任务类型 |

补充规则：

- 角色固定三级，不可自定义、不可增删。
- 系统管理员不得被指派为任务负责人；负责人必须是 `status='active'` 且 `role != 'system_admin'` 的用户，否则创建/指派返回 `422 invalid_owner`。
- 系统管理员创建任务时若未显式指定 `owner_id`，默认取当前操作者会触发 `invalid_owner`，因此必须显式指定负责人。
- 所有已认证用户均可查看全部团队任务、任务历史与归档列表（归档列表按当前用户恢复权限过滤）。
- 操作者身份只来自 Token；请求体中的 `created_by`、`actor_id` 等字段不会被接受（且会被 `extra="forbid"` 拒绝）。

### 3.2 权限定义（服务端纯函数）

权限实现唯一位置：[`ccteamtask/app/permissions.py`](ccteamtask/app/permissions.py)。

- `own(u, t) ≡ t.owner_id = u.id`
- `under(u, t) ≡ t` 的祖先链上存在节点 `a` 使 `own(u, a)`
- `isRoot(t) ≡ t.parent_id IS NULL`

### 3.3 权限矩阵

| 操作 | `system_admin` | `task_admin` | `task_owner` |
|---|---|---|---|
| 新建根任务 | 允许 | 允许 | 403 |
| 新建子任务 | 任意未归档父任务 | `own(父) ∨ under(父)` | `own(父) ∨ under(父)` |
| 修改/指派任务 | 任意未归档任务 | 根任务本身，或 `own(t) ∨ under(t)` | `own(t) ∨ under(t)` |
| 移动任务 | 任意未归档任务到任意未归档上级/根 | 需 `canModify` 且对新上级满足 `can_create_child`；移到根需 `can_create_root` | 需 `canModify` 且对新上级满足 `can_create_child`；不能移到根 |
| 整树归档/恢复/彻底删除 | 任意 | 根目标任务直接允许；否则子树/批次内每个节点均需 `can_modify` | 子树/批次内每个节点均需 `can_modify` |
| 查看任务、历史、归档列表 | 允许 | 允许 | 允许 |
| 用户管理、Token 管理、管理审计 | 允许 | 403 | 403 |
| 数据库备份、恢复、操作记录、迁移快照 | 允许 | 403 | 403 |
| 任务类型查询 | 允许 | 允许 | 允许 |
| 任务类型新增/修改/删除 | 允许 | 允许 | 403 |

补充：

- 权限校验始终读取服务端最新任务与祖先链；`PATCH` 不允许修改 `owner_id`、`parent_id`（422），负责人必须走 `/assign`，上级必须走 `/move`。
- 归档/恢复整树权限任一节点不满足即整体 403，不产生部分成功。
- 前端按钮权限提示可按同一口径基于本地缓存计算（参考 `dsh-ccteamtask/src/client/team/perm.ts`），但必须注明“非安全边界”；不要在前端另写一套授权逻辑。

## 4. 数据模型

### 4.1 服务端表结构总览

服务端 SQLite 五张表：`meta`、`users`、`tasks`、`audit_log`、`task_types`。

```mermaid
erDiagram
  USERS ||--o{ TASKS : "owner_id"
  TASKS ||--o{ TASKS : "parent_id"
  USERS ||--o{ AUDIT_LOG : "actor_id（逻辑关联，无外键）"
  TASKS ||--o{ AUDIT_LOG : "entity_id（逻辑关联，无外键）"

  USERS {
    INTEGER id PK
    TEXT name
    TEXT role
    TEXT status
    TEXT token_hash UK
    TEXT token_prefix
    TEXT token_status
    TEXT token_reset_at
    TEXT last_used_at
    TEXT created_at
    TEXT updated_at
  }

  TASKS {
    TEXT id PK
    TEXT code UK
    TEXT parent_id FK
    INTEGER child_seq
    TEXT name
    TEXT task_type
    TEXT task_tag
    TEXT status
    TEXT planned_date
    TEXT actual_date
    REAL workload
    TEXT co_owners
    TEXT progress
    TEXT risk_next
    TEXT deliverable
    INTEGER owner_id FK
    INTEGER rev
    INTEGER created_by
    TEXT created_at
    INTEGER updated_by
    TEXT updated_at
    TEXT deleted_at
    INTEGER deleted_by
    TEXT delete_batch
  }

  AUDIT_LOG {
    INTEGER id PK
    TEXT at
    INTEGER actor_id
    TEXT actor_name
    TEXT action
    TEXT entity_type
    TEXT entity_id
    TEXT entity_label
    TEXT changes
    TEXT note
  }

  TASK_TYPES {
    INTEGER id PK
    TEXT code UK
    TEXT name
    INTEGER created_by
    TEXT created_at
  }
```

说明：

- `meta` 保存 `rev`（全局写版本号）与 `root_seq`（历史兼容保留，新任务不再使用）。
- `tasks.id` / `tasks.parent_id` 为字符串统一任务 ID；`tasks.code` 为展示用任务ID（唯一）。
- `audit_log` 只追加；`entity_type` 取值 `task`、`user`、`task_type`；`entity_id` 统一存字符串（任务为内部 ID，用户/任务类型为整数 ID 的十进制字符串）。
- `task_types` 为全局任务类型元数据，预置 11 类；`tasks.task_type` 保持自由字符串，不设外键。
- `child_seq` 与 `root_seq` 为存量兼容字段，新任务不再读写。
- 服务端字段定义与索引权威文档：[`ccteamtask/docs/database-design.md`](ccteamtask/docs/database-design.md)。

### 4.2 任务 DTO（响应）

`task_to_dto` 返回字段（camelCase）：

`id, code, parentId, ownerId, name, taskType, taskTag, status, plannedDate, actualDate, workload, coOwners, progress, riskNext, deliverable, rev, createdBy, createdAt, updatedBy, updatedAt, deletedAt, deletedBy, deleteBatch`

```json
// 任务 DTO 示例
{
  "id": "T-20261224-7K3M9QX2",
  "code": "SP-01",
  "parentId": null,
  "ownerId": 5,
  "name": "实现任务台账",
  "taskType": "SP",
  "taskTag": "OKR任务,领导交办",
  "status": "进行中",
  "plannedDate": "2026-12-31",
  "actualDate": null,
  "workload": 8.5,
  "coOwners": "李四,王五",
  "progress": "已完成接口联调",
  "riskNext": "等待测试环境",
  "deliverable": "接口文档",
  "rev": 9,
  "createdBy": 1,
  "createdAt": "2026-12-22T08:00:00Z",
  "updatedBy": 2,
  "updatedAt": "2026-12-22T09:00:00Z",
  "deletedAt": null,
  "deletedBy": null,
  "deleteBatch": null
}
```

### 4.3 任务类型 DTO（响应）

`{id, code, name, createdBy, createdAt}`。预置类型的 `createdBy` 为 `0`（系统种子数据）。

```json
{
  "id": 1,
  "code": "DS",
  "name": "数据安全",
  "createdBy": 0,
  "createdAt": "2026-12-22T08:00:00Z"
}
```

### 4.4 审计 DTO（响应）

`id, at, actorId, actorName, action, entityType, entityId, entityLabel, changes, note`

- `actorName` 为操作时用户名快照，用户改名/删除后仍保留。
- `entityLabel` 为实体标签快照：任务为 `code`，用户为用户名，任务类型为类型编码。
- `changes` 为字段级 diff 对象，键为请求字段名（snake_case），值为 `[旧值, 新值]`；无 diff 时为 `null`。
- `entityId`：任务为统一任务 ID 字符串；用户/任务类型为整数 ID 的十进制字符串。

```json
{
  "id": 42,
  "at": "2026-12-22T09:00:00Z",
  "actorId": 2,
  "actorName": "李四",
  "action": "update",
  "entityType": "task",
  "entityId": "T-20261224-7K3M9QX2",
  "entityLabel": "SP-01",
  "changes": {"status": ["待启动", "进行中"], "progress": [null, "已完成接口联调"]},
  "note": null
}
```

### 4.5 ID 体系（必须区分）

| 名称 | 字段 | 格式/规则 | 用途 |
|---|---|---|---|
| 内部任务 ID | `id` / `parentId`（请求 `parent_id`） | 服务端生成 `T-YYYYMMDD-XXXXXXXX`（首字符 `A-Z`，后 7 位 `A-Z2-7` 随机码；日期取 UTC）；创建后不可变 | API 路径、父子关系、审计引用；**不是**展示任务ID |
| 展示任务ID | `code`（请求/响应同名） | 客户端按规则生成并随创建请求提交，如 `SP-01`、`SP-01-01`；1–100 字符去空白非空；全局唯一（含已归档任务）；创建后可经 `PATCH /tasks/{id}` 修改 | 台账展示、审计 `entityLabel`、导入导出 |
| 用户 ID | `id` / `ownerId` | 自增整数 | 负责人、操作者、审计 `actorId` |
| 任务类型 ID | `id` | 自增整数 | 任务类型元数据内部标识；任务引用使用类型编码 `code` |

> 注意：`parentId` 引用的是内部任务 ID，不是 `code`；修改 `code` 不会级联修改子任务 `code`，也不会改变父子关系。

## 5. 台账业务字段需求说明

本节是自定义插件实现台账页面与表单的核心依据。先明确“团队台账”和“个人台账”的边界：

- **团队台账**：数据存储在后端，由本节 5.1–5.5 的字段与规则定义；所有写操作走 API。
- **个人台账**：现有 `dsh-ccteamtask` 的个人台账完全存储在插件本地，服务端不接收个人数据；本节 5.6 给出参考字段模型与现有实现口径，供自定义插件参考，不是后端契约。

### 5.1 团队任务业务字段（可写字段）

请求字段使用 `snake_case`，响应字段使用 `camelCase`；`创建` 指 `POST /api/v1/tasks`，`修改` 指 `PATCH /api/v1/tasks/{id}` 白名单。

| 请求字段 | 响应字段 | 类型 | 约束/默认 | 可写接口 | 需求说明 |
|---|---|---|---|---|---|
| `code` | `code` | string | 创建必填；去首尾空白后非空；1–100 字符；全局唯一（含已归档任务） | 创建、修改 | 展示用“任务ID”。创建时由前端按 §5.4 规则生成并提交；服务端不生成编号，只校验非空、长度与唯一。重复返回 `409 task_code_exists`；修改 `code` 不级联子任务 `code`。 |
| `name` | `name` | string | 创建必填；去首尾空白后非空；1–200 字符 | 创建、修改 | 任务名称。修改时不能传 `null`（422）。用于列表展示、搜索、筛选。 |
| `parent_id` | `parentId` | string \| null | 可为 `null`（根任务）；非空时必须为存在的任务内部 ID | 创建（指定父任务）；修改只能走 `POST /tasks/{id}/move` | 上级任务内部 ID。创建时父任务不存在返回 `404 parent_not_found`，父任务已归档返回 `409 parent_archived`，并按 `can_create_child` 校验权限；根任务按 `can_create_root` 校验。`PATCH` 传入 `parent_id` 会因白名单拒绝（422）。 |
| `owner_id` | `ownerId` | integer | 创建可选；未指定默认当前操作者；目标用户必须 `status='active'` 且 `role != 'system_admin'` | 创建（指定负责人）；修改只能走 `POST /tasks/{id}/assign` | 负责人用户 ID。无效负责人返回 `422 invalid_owner`；系统管理员创建任务必须显式指定负责人。`PATCH` 传入 `owner_id` 返回 422。 |
| `task_type` | `taskType` | string \| null | ≤64 字符；可为 `null` | 创建、修改 | 任务类型。服务端保持自由字符串（不加外键），推荐存全局任务类型编码（1–4 位大写字母，来自 `GET /task-types`）；兼容历史 `名称(CODE)` 格式；未知值展示时回退原值。类型改名/删除不会自动改写任务上的旧值。 |
| `task_tag` | `taskTag` | string \| null | ≤500 字符；可为 `null` | 创建、修改 | 任务标签，服务端按字符串存储。现有插件约定用英文逗号连接多个标签（兼容中英文逗号/分号/顿号解析，去重），预置示例标签如 `OKR任务`、`领导交办`；服务端只校验长度。 |
| `status` | `status` | enum | 取值仅限 `待启动`、`进行中`、`已完成`、`暂停`、`取消`；创建默认 `待启动` | 创建、修改 | 任务状态。修改时不能传 `null`（422）。状态驱动延期判定、状态徽标、待办提醒与完成补填交互（见 §5.2、§5.3）。 |
| `planned_date` | `plannedDate` | string \| null | `YYYY-MM-DD` 或 `null` | 创建、修改 | 计划完成日期。用于延期计算、待办提醒周期、筛选与排序；格式非法 422。 |
| `actual_date` | `actualDate` | string \| null | `YYYY-MM-DD` 或 `null` | 创建、修改 | 实际完成日期。用于已完成任务的延期判定、完成统计与排序；格式非法 422。 |
| `workload` | `workload` | number \| null | ≥0；可为 `null`（修改时传 `null` 清空） | 创建、修改 | 工时/工作量（小时）。团队台账直接展示服务端存储值，**不自动汇总父节点工时**；负数 422。现有前端在状态改为“已完成”时对叶子任务要求补填工时。 |
| `co_owners` | `coOwners` | string \| null | ≤500 字符；可为 `null` | 创建、修改 | 协作人文本。服务端不校验用户引用；现有插件用逗号分隔用户名，候选来自启用且非系统管理员用户，并保留历史非候选名称以便移除。 |
| `progress` | `progress` | string \| null | ≤5000 字符；可为 `null` | 创建、修改 | 进展说明。长文本字段，修改时传 `null` 可清空。 |
| `risk_next` | `riskNext` | string \| null | ≤5000 字符；可为 `null` | 创建、修改 | 风险与下一步。长文本字段，修改时传 `null` 可清空。 |
| `deliverable` | `deliverable` | string \| null | ≤5000 字符；可为 `null` | 创建、修改 | 交付物。长文本字段，修改时传 `null` 可清空。 |

### 5.2 任务状态语义

| 状态 | 语义 | 延期计算中的处理 | UI 建议 |
|---|---|---|---|
| `待启动` | 尚未开始 | 按计划完成日期与今天比较 | 中性色徽标 |
| `进行中` | 正在推进 | 按计划完成日期与今天比较 | 品牌色徽标 |
| `已完成` | 已完成 | 比较实际完成日期与计划完成日期 | 完成色徽标；前端建议要求补填实际完成日期与叶子任务工时 |
| `暂停` | 暂停推进 | 一律判定为“否”，不计延期 | 警示色徽标 |
| `取消` | 已取消 | 一律判定为“否”，不计延期 | 取消色徽标 |

### 5.3 延期、完成与派生口径

以下口径来自现有 `dsh-ccteamtask` 的 `compute.ts`（个人台账与团队台账共用），自定义插件应保持一致，避免同一任务在不同插件显示不同延期结果：

**延期判定**（显式传入“今天” `today`，格式 `YYYY-MM-DD`）：

1. `status` 为 `暂停` 或 `取消` → `isDelayed = '否'`，`delayDays = 0`。
2. `status` 为 `已完成`：
   - `actualDate` 或 `plannedDate` 缺失 → `isDelayed = '待补'`，`delayDays = 0`；
   - 否则计算 `actualDate - plannedDate` 的整天数：`> 0` → `isDelayed = '是'`，`delayDays = 差值`；否则 `isDelayed = '否'`，`delayDays = 0`。
3. 其他状态：
   - `plannedDate` 缺失 → `isDelayed = '待补'`，`delayDays = 0`；
   - 否则计算 `today - plannedDate` 的整天数：`> 0` → `isDelayed = '是'`，`delayDays = 差值`；否则 `isDelayed = '否'`，`delayDays = 0`。

**完成补填口径**（前端交互规则，服务端不强制）：

- 现有前端在状态改为 `已完成` 时弹出补填对话框，要求填写实际完成日期（`actual_date`）和工时（`workload`，仅叶子任务）；父节点工时不要求填写。
- 服务端只校验 `status` 枚举、日期格式与 `workload >= 0`，不强制“已完成必须有实际完成日期/工时”；自定义插件应在表单层校验以保持业务一致。

**叶子任务判定**：

- 在当前任务集合中，若不存在任何任务的 `parentId === 该任务 id`，则该任务为叶子任务（`isLeaf = true`）。
- 待办提醒、看板与顶部统计只统计叶子任务，避免父子重复计算。

**工时展示**：

- 团队台账：`workload` 直接使用服务端返回值，父节点不自动汇总（现有团队台账页明确“团队工时为服务端存储值”）。
- 个人台账（现有参考实现）：父节点展示值为全部后代叶子节点工时之和（只读），叶子节点可编辑。

**最后更新日期**：

- 服务端返回 `updatedAt`（UTC ISO 字符串）；现有前端映射为 `lastUpdated = updatedAt.slice(0, 10)`，仅展示日期部分。注意这是 UTC 日期，不按本地时区换算。

### 5.4 展示任务ID（`code`）生成规则

规则与个人台账任务ID一致，由前端生成后随 `POST /tasks` 提交（服务端不自动生成）：

- **根任务**：`<任务类型编码>-<两位序号>`，如 `SP-01`、`SP-02`。
  - 任务类型编码从 `taskType` 提取：若为 1–4 位大写字母直接使用；若为历史 `名称(CODE)` 格式则提取括号内编码；无有效编码时无法生成，需要用户先选择任务类型或手动填写。
  - 在现有任务集合中，取同类型（同编码）根任务已使用的 `code`，从 `01` 开始找最小未占用序号。
- **子任务**：`<父任务ID>-<两位序号>`，如 `SP-01-01`、`SP-01-02`。
  - 取同一父任务下已使用的 `code`，从 `01` 开始找最小未占用序号；父任务没有 `code` 时无法生成。
- **编辑场景**：`code` 可在行内或编辑抽屉修改；修改时不级联修改子任务 `code`。编辑抽屉切换上级/类型后可按新规则重算建议值（现有插件会同步上级的类型并重算建议值，仍允许用户手动修改）。
- **唯一性**：`code` 在全部任务（包括已归档任务）中全局唯一；重复时返回 `409 task_code_exists`。创建接口返回 `409` 时不附最新 `task`。
- **长度**：服务端要求去空白后 1–100 字符；两位序号是业务约定，不是服务端格式校验。

### 5.5 团队台账 18 列展示映射（参考现有实现）

现有团队台账页面将团队任务 DTO 映射为 18 列（列 id 与个人台账共用）：

| 列 id | 展示名（中文） | 来源 | 可编辑性（在线且有权限） | 说明 |
|---|---|---|---|---|
| `id` | 主键 ID | `task.id` | 只读 | 内部任务 ID（`T-...`），不是展示任务ID |
| `parentId` | 上级任务 | `task.parentId` | 编辑抽屉可改（走 `/move`） | 内部 ID；列表展示可显示为上级任务或名称 |
| `taskType` | 任务类型 | `task.taskType` | 行内/抽屉可编辑 | 按全局任务类型列表解析名称；未知值回退原值 |
| `taskId` | 任务ID | `task.code` | 行内/抽屉可编辑 | 展示任务ID，重复 409 提示 |
| `name` | 任务名称 | `task.name` | 行内/抽屉可编辑 | 必填，≤200 |
| `owner` | 负责人 | `task.ownerId` + 用户目录解析 | 只读（通过“指派”弹窗变更） | 已删除用户显示“用户名（已删除）”；查不到显示 `用户#<id>` |
| `coOwner` | 协办人 | `task.coOwners` | 行内/抽屉可编辑 | 逗号分隔用户名文本 |
| `status` | 状态 | `task.status` | 行内/抽屉可编辑 | 枚举五值；状态徽标色调见 §5.2 |
| `plannedDate` | 计划完成 | `task.plannedDate` | 行内/抽屉可编辑 | `YYYY-MM-DD` |
| `actualDate` | 实际完成 | `task.actualDate` | 行内/抽屉可编辑 | `YYYY-MM-DD` |
| `delayDays` | 延期 | 前端派生（§5.3） | 只读 | 展示“是/否/待补”与延期天数 |
| `workload` | 工时 | `task.workload` | 行内/抽屉可编辑（叶子任务） | 团队台账直接展示服务端值 |
| `progress` | 进展 | `task.progress` | 行内/抽屉可编辑 | 长文本 |
| `riskNext` | 风险/下一步 | `task.riskNext` | 行内/抽屉可编辑 | 长文本 |
| `deliverable` | 交付物 | `task.deliverable` | 行内/抽屉可编辑 | 长文本 |
| `taskTag` | 任务标签 | `task.taskTag` | 行内/抽屉可编辑 | 逗号分隔字符串 |
| `isLeaf` | 是否叶子 | 前端派生（§5.3） | 只读 | 叶子任务可统计/提醒 |
| `lastUpdated` | 最后更新 | `task.updatedAt.slice(0, 10)` | 只读 | 服务端维护的 UTC 日期 |

行内可编辑字段（现有实现）：`taskType`、`taskId`、`name`、`coOwner`、`status`、`plannedDate`、`actualDate`、`workload`、`progress`、`riskNext`、`deliverable`、`taskTag`。`id`、`parentId`、`owner`、`lastUpdated` 行内只读；`parentId` 只能通过编辑抽屉的移动流程变更，`owner` 只能通过指派弹窗变更。

### 5.6 团队任务系统字段（只读）

以下字段由服务端维护，创建/修改请求不得提交（`extra="forbid"` 会返回 422）：

| 响应字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | 统一内部任务 ID，`T-YYYYMMDD-XXXXXXXX`，服务端生成且不可变 |
| `rev` | integer | 行版本号；每次写操作取全局 `meta.rev` 新值；客户端写操作作为 `base_rev` 提交 |
| `createdBy` / `createdAt` | integer / string | 创建人用户 ID / 创建时间（UTC ISO） |
| `updatedBy` / `updatedAt` | integer / string | 最近更新人用户 ID / 最近更新时间（UTC ISO） |
| `deletedAt` / `deletedBy` / `deleteBatch` | string \| null / integer \| null / string \| null | 归档时间 / 归档操作人 / 归档批次 UUID；非 `deletedAt` 表示已归档墓碑；同一整树归档共享 `deleteBatch` |

### 5.7 归档、恢复与彻底删除的字段语义

- **归档**（`DELETE /api/v1/tasks/{id}`，请求体 `{base_rev}`）：
  - 软删除，不物理删除；收集目标及其全部未归档后代，整树共享新的 `deletedAt`、`deletedBy`、`deleteBatch`（UUID）与同一个新 `rev`。
  - 权限：`system_admin` 任意；`task_admin` 对根目标任务直接允许，否则整树每个节点需 `can_modify`；`task_owner` 整树每个节点需 `can_modify`；任一节点不满足整体 403。
  - 审计：一条 `archive`，`note` 记录“归档子树，共 N 个任务”。
- **恢复**（`POST /api/v1/tasks/{id}/restore`，请求体 `{base_rev}`）：
  - 任务未归档返回 `409 task_not_deleted`；按 `deleteBatch` 整批恢复；若父任务仍归档返回 `409 parent_deleted`；权限同归档；整批清空 `deletedAt/deletedBy/deleteBatch` 并写同一新 `rev`；审计 `restore`（note 记录数量）。
- **归档列表**（`GET /api/v1/archive`）：
  - 返回所有已归档任务，按 `deleted_at DESC, id DESC` 排序；`system_admin` 可见全部，其他用户按所属 `deleteBatch` 的整批恢复权限过滤。
- **彻底删除**（`DELETE /api/v1/archive/{id}`，请求体 `{base_rev}`）：
  - 仅允许已归档任务；未归档返回 `409 task_not_deleted`；任务行不存在返回 `404 task_not_found`。
  - 按 `deleteBatch` 整批并递归包含全部已归档后代物理删除（后代优先删除）；权限复用恢复权限；成功返回 `{"taskId","code","purgedCount"}`；写 `purge` 审计（审计保留，任务行删除后历史接口返回 404）。
  - 彻底删除后释放该任务 `code` 的唯一占用。

### 5.8 个人台账参考字段模型（仅本地，非后端契约）

现有 `dsh-ccteamtask` 个人台账任务记录 `TaskRecord` 持久化字段（存于插件本地，永不上传）：

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | 本地任务内部 ID；新建由前端生成统一格式 `T-YYYYMMDD-XXXXXXXX`；兼容历史 `T-YYYYMMDD-NNN`，不重编码 |
| `parentId` | string \| null | 父任务本地 ID |
| `taskType` | string | 任务类型编码（1–4 位大写字母，或历史 `名称(CODE)`） |
| `taskId` | string | 展示任务ID（规则同 §5.4） |
| `name` | string | 任务名称；个人台账校验上限 30 个字符（按 Unicode 码点） |
| `owner` | string | 负责人姓名文本 |
| `coOwner` | string | 协办人文本 |
| `status` | enum | 五状态之一 |
| `plannedDate` | string \| null | 计划完成日期；个人台账校验中为必填 |
| `actualDate` | string \| null | 实际完成日期 |
| `workload` | number \| null | 工时；父节点展示后代叶子工时汇总（只读） |
| `progress` | string | 进展 |
| `riskNext` | string | 风险与下一步 |
| `deliverable` | string | 交付物 |
| `taskTag` | string | 任务标签 |
| `lastUpdated` | string \| null | 最后更新日期；个人台账校验中为必填 |
| `history` | string | 个人任务修改历史（多行文本，`YYYY-MM-DD HH:mm 修改 字段：旧→新`）；团队映射记录固定为空串 |

个人台账本地存储参考：

- 个人库文件：`$DSH_HOME/storages/dsh-ccteamtask/users/u<userId>/personal.json`，含 `tasks`、`sync`、`archive` 三张表。
- 本地归档：`archive` 表项为 `ArchivedPersonalTask { task, archivedAt, archiveBatch }`；个人任务删除移入该表，可按批次恢复或递归彻底删除；不参与 GitLab 同步。
- 个人偏好键按 `userId` 隔离（追加 `:u<userId>` 后缀）；未登录使用保留命名空间 `u0`；不读写浏览器 IndexedDB/localStorage 旧数据。
- `taskExt` 表仅保留历史本地数据，界面不再展示、不迁移、不删除、永不上传。
- 自定义插件如果不需要个人台账，可以只实现团队台账；如果实现个人台账，必须遵守“个人数据仅本地、按用户隔离、不上传”的边界。

## 6. 任务类型（全局元数据）

### 6.1 数据模型与预置类型

任务类型存储在后端 `task_types` 表（全局共享，不是按用户隔离），DTO：`{id, code, name, createdBy, createdAt}`。初始预置 11 个类型（与个人台账预置一致）：

| `code` | `name` |
|---|---|
| `DS` | 数据安全 |
| `PO` | 平台运维 |
| `PD` | 平台研发 |
| `DT` | 传输通道 |
| `PM` | 项目管理 |
| `SP` | 专项任务 |
| `OM` | 运营管理 |
| `TM` | 团队管理 |
| `CP` | 党建纪检 |
| `GA` | 综合事务 |
| `IM` | 个人事务 |

### 6.2 字段与校验需求

| 字段 | 约束 | 说明 |
|---|---|---|
| `code` | 创建/修改时提交；去首尾空白并转大写后必须匹配 `^[A-Z]{1,4}$`（1–4 位字母）；全局唯一 | 任务类型编码；路径参数 `{code}` 也按去空白转大写匹配 |
| `name` | 去首尾空白后非空；1–100 字符 | 任务类型展示名称 |
| `createdBy` | 服务端写入 | 创建人用户 ID；预置种子为 `0` |
| `createdAt` | 服务端写入 | UTC ISO 时间 |
| `id` | 服务端写入 | 自增整数，仅用于内部标识与审计 `entityId` |

### 6.3 管理与引用保护规则

- **读取**：所有已认证用户可 `GET /api/v1/task-types`，按 `id` 升序返回 `{"taskTypes":[...]}`。
- **新增**：`POST /api/v1/task-types`，请求 `{code, name}`；仅 `system_admin`/`task_admin`（`can_manage_task_types`）。编码重复返回 `409 task_type_exists`；成功返回 201 任务类型 DTO，自增全局 `rev`，写 `task_type.create` 审计（`changes={"code":[null,code],"name":[null,name]}`）。
- **修改**：`PATCH /api/v1/task-types/{code}`，请求 `{code?, name?}`，至少提供一个字段；禁止显式 `null`（422）；无实际变化直接返回当前 DTO，不自增 `rev`、不写审计。
  - 修改名称：允许，即使仍被未归档任务引用；已存任务上的 `task_type` 编码不变，展示名称随全局列表变化。
  - 修改编码：若目标编码已被其他类型占用返回 `409 task_type_exists`；若旧编码或旧名称仍被未归档任务引用返回 `409 task_type_in_use`，响应顶层附 `count`（引用任务数），不修改数据；已归档任务不阻止修改编码。
  - 引用判定：未归档任务的 `task_type` 精确等于旧编码、等于旧名称，或旧格式 `名称(CODE)` 提取编码等于旧编码。
  - 成功写 `task_type.update` 审计（`changes` 仅含实际变化字段）并自增全局 `rev`。
- **删除**：`DELETE /api/v1/task-types/{code}`；不存在返回 `404 task_type_not_found`；仍被未归档任务引用返回 `409 task_type_in_use` 且附 `count`；已归档任务不阻止删除；成功返回被删除 DTO，写 `task_type.delete` 审计（`changes` 记录删除前 `code`/`name`）并自增全局 `rev`。
- **任务字段关系**：`tasks.task_type` 保持自由字符串（无外键），兼容历史任务与导入数据；任务类型改名/删除不会批量修改任务行。现有前端在显示时按全局列表解析名称，未知编码回退显示原值。
- **前端使用建议**：登录后与每次全量/增量同步时刷新任务类型列表并缓存；任务新增/编辑下拉只从全局列表选择；任务类型管理入口放在页面设置中，按角色（`system_admin`/`task_admin`）提示可用，`task_owner` 只读；遇到 `409 task_type_in_use` 显示服务端引用数量提示。

```json
// GET /api/v1/task-types 响应
{
  "taskTypes": [
    {"id": 1, "code": "DS", "name": "数据安全", "createdBy": 0, "createdAt": "2026-12-22T08:00:00Z"},
    {"id": 2, "code": "PO", "name": "平台运维", "createdBy": 0, "createdAt": "2026-12-22T08:00:00Z"}
  ]
}
```

## 7. API 规范

### 7.1 通用约定

| 项目 | 约定 |
|---|---|
| 基础路径 | `/api/v1`；健康检查 `/health`（无前缀） |
| 认证 | 除 `/health` 外均需 `Authorization: Bearer <token>` |
| 请求字段 | JSON 请求体使用 `snake_case`；Pydantic `extra="forbid"`，未知字段 422 |
| 响应字段 | 任务、用户、审计 DTO 使用 `camelCase`；列表接口使用对象包装（如 `{rev, tasks}`、`{users}`、`{taskTypes}`、`{audit}`、`{tasks}`） |
| 时间/日期 | 时间 UTC ISO-8601 `YYYY-MM-DDTHH:MM:SSZ`；日期 `YYYY-MM-DD` |
| 错误体 | `{"error":{"code":"...","message":"..."}}`；`409 rev_conflict` 顶层附 `task`；`409 task_type_in_use` 顶层附 `count` |
| 请求校验失败 | 统一 `422 {"error":{"code":"validation_error","message":"请求参数校验失败"}}`，不返回字段级明细（前端需自行做字段校验与提示） |
| `DELETE` 带请求体 | 归档、恢复、彻底删除、删除用户等 `DELETE` 接口需要 JSON 请求体（如 `{base_rev}`），调用时需设置 `Content-Type: application/json` 并传 body |
| CORS | 允许 `Authorization`、`Content-Type` 头；`allow_credentials=False`，使用 Bearer 而非 Cookie |
| 幂等/无变化 | 无实际变化的写操作直接返回当前 DTO，不自增 `rev`、不写审计 |

### 7.2 接口清单

#### 7.2.1 健康检查、身份与用户目录

| 方法与路径 | 权限 | 请求 | 成功响应 |
|---|---|---|---|
| `GET /health` | 无 | — | 200 `{"status":"ok"}` |
| `GET /api/v1/me` | 已认证 | — | 200 `{"id","name","role"}` |
| `GET /api/v1/users` | 已认证 | 查询 `assignable=true\|false`（默认 `false`） | 200 `{"users":[用户 DTO]}`；`assignable=true` 仅返回 `status='active'` 且非 `system_admin` 用户；默认返回全部用户（含禁用/软删除） |

#### 7.2.2 任务与归档

| 方法与路径 | 权限 | 请求 | 成功响应 |
|---|---|---|---|
| `GET /api/v1/tasks?since=<int>` | 已认证 | `since` 整数 ≥0，默认 0 | 200 `{"rev": <meta.rev>, "tasks":[任务 DTO]}` |
| `POST /api/v1/tasks` | 见 §3.3 | 任务创建字段（见 §5.1） | 201 任务 DTO |
| `PATCH /api/v1/tasks/{id}` | `canModify` | `{base_rev, 白名单字段...}`（含 `code`；不含 `owner_id`/`parent_id`） | 200 任务 DTO |
| `POST /api/v1/tasks/{id}/assign` | `canModify`（`canAssign`） | `{base_rev, owner_id}` | 200 任务 DTO |
| `POST /api/v1/tasks/{id}/move` | `canMove` | `{base_rev, parent_id}`（`parent_id=null` 为根） | 200 任务 DTO |
| `DELETE /api/v1/tasks/{id}` | 整树归档权限 | `{base_rev}` | 200 被归档目标任务 DTO（含删除字段） |
| `POST /api/v1/tasks/{id}/restore` | 同归档权限 | `{base_rev}` | 200 恢复后目标任务 DTO |
| `GET /api/v1/tasks/{id}/history` | 已认证 | — | 200 `{"taskId": "...", "history":[审计 DTO 倒序]}` |
| `GET /api/v1/archive` | 已认证 | — | 200 `{"tasks":[已归档任务 DTO]}`（按当前用户恢复权限过滤） |
| `DELETE /api/v1/archive/{id}` | 同归档/恢复权限 | `{base_rev}` | 200 `{"taskId","code","purgedCount"}` |

#### 7.2.3 任务类型

| 方法与路径 | 权限 | 请求 | 成功响应 |
|---|---|---|---|
| `GET /api/v1/task-types` | 已认证 | — | 200 `{"taskTypes":[任务类型 DTO]}`（按 `id` 升序） |
| `POST /api/v1/task-types` | `system_admin`/`task_admin` | `{code, name}` | 201 任务类型 DTO |
| `PATCH /api/v1/task-types/{code}` | `system_admin`/`task_admin` | `{code?, name?}`（至少一个） | 200 更新后任务类型 DTO |
| `DELETE /api/v1/task-types/{code}` | `system_admin`/`task_admin` | — | 200 被删除任务类型 DTO |

#### 7.2.4 管理接口（仅 `system_admin`）

| 方法与路径 | 请求 | 成功响应 |
|---|---|---|
| `POST /api/v1/admin/users` | `{name, role}` | 201 `{"user": 用户 DTO（含 Token 字段）, "token": "cct_..."}` |
| `PATCH /api/v1/admin/users/{id}` | `{name?, role?, status?}` | 200 `{"user": 用户 DTO}` |
| `DELETE /api/v1/admin/users/{id}` | — | 200 `{"user": 用户 DTO}`（软删除） |
| `POST /api/v1/admin/users/{id}/token/reset` | — | 200 `{"user": 用户 DTO, "token": "cct_..."}` |
| `POST /api/v1/admin/users/{id}/token/disable` | — | 200 `{"user": 用户 DTO}` |
| `POST /api/v1/admin/users/{id}/token/enable` | — | 200 `{"user": 用户 DTO}` |
| `DELETE /api/v1/admin/users/{id}/token` | — | 200 `{"user": 用户 DTO}` |
| `GET /api/v1/admin/audit` | 查询 `entity_type=user\|task\|task_type`（默认 `user`）、`limit=1..1000`（默认 200） | 200 `{"audit":[审计 DTO]}` |
| `GET /api/v1/admin/backups` | — | 200 `{"backups":[备份 DTO], "schedule":{...}}` |
| `POST /api/v1/admin/backups` | — | 201 `{"backup": 备份 DTO, "operation": 操作 DTO}` |
| `POST /api/v1/admin/backups/upload` | `multipart/form-data` 文件字段 `file`（`.db`，≤512 MB） | 201 `{"backup": 备份 DTO, "operation": 操作 DTO}` |
| `POST /api/v1/admin/backups/restore` | `{"backup_id":"YYYY-MM/文件名.db"}` | 200 `{"operation": 操作 DTO, "backup": 备份 DTO, "safetyBackup": 备份 DTO}` |
| `GET /api/v1/admin/backups/operations` | 查询 `limit=1..1000`（默认 200） | 200 `{"operations":[操作 DTO]}` |
| `GET /api/v1/admin/migrations/export` | — | 200 `{"snapshot": 迁移快照}` |
| `POST /api/v1/admin/migrations/preview` | `{"snapshot": 快照, "mode": "overwrite"\|"merge"\|"selective", "domains": ["users"\|"tasks"\|"audit"]}` | 200 `{"valid":true,"summary":...,"warnings":[...],"missingUsers":[],"actorActive":bool,"mode":...,"domains":[...]}` |
| `POST /api/v1/admin/migrations/restore` | 同上 + 可选 `commit_id` | 200 `{"operation": 操作 DTO, "safetyBackup": 备份 DTO, "result": {...}, "actorActive": bool}` |

### 7.3 核心接口详细约定

#### 7.3.1 `GET /api/v1/tasks?since=`

- `since=0`：返回所有**未归档**任务（`deleted_at IS NULL`），按内部 `id` 升序；不含归档墓碑。`since` 为负值会被查询参数校验拒绝（422）。
- `since>0`：返回 `rev > since` 的任务，**包含已归档任务**（作为墓碑，客户端按 `deletedAt` 非空从本地缓存移除），按内部 `id` 升序。
- 响应 `rev` 为当前全局 `meta.rev`；客户端应保存为 `lastRev`，下次以 `since=lastRev` 增量拉取。
- 任意已认证用户可拉取全部团队任务，不做按用户过滤；不提供实时推送。
- 用户目录与任务类型列表不在 `since` 响应中，需单独调用 `GET /users`、`GET /task-types` 刷新。

#### 7.3.2 `POST /api/v1/tasks`

请求字段（全部字段与约束见 §5.1）：

```json
{
  "code": "SP-01",
  "name": "实现任务台账",
  "parent_id": null,
  "owner_id": 5,
  "task_type": "SP",
  "task_tag": "OKR任务",
  "status": "待启动",
  "planned_date": "2026-12-31",
  "actual_date": null,
  "workload": 8,
  "co_owners": "李四,王五",
  "progress": "",
  "risk_next": "",
  "deliverable": ""
}
```

要点：

- 根任务需 `can_create_root`（`system_admin`/`task_admin`）；子任务需对父任务满足 `can_create_child`；父任务不存在 `404 parent_not_found`；父任务已归档 `409 parent_archived`。
- `owner_id` 未指定时默认当前操作者；目标负责人必须有效，否则 `422 invalid_owner`（系统管理员创建任务必须显式指定负责人）。
- `code` 由前端按 §5.4 生成并提交；重复返回 `409 task_code_exists`；服务端生成内部 `id` 与 `createdBy/createdAt/updatedBy/updatedAt/rev`。
- 成功返回 201 任务 DTO，自增全局 `rev`，写 `create` 审计（`changes` 记录非空业务字段与 `owner_id`，`entityLabel` 为 `code`）。

#### 7.3.3 `PATCH /api/v1/tasks/{id}`

- 请求体必须包含 `base_rev`；可修改白名单字段：`code`、`name`、`task_type`、`task_tag`、`status`、`planned_date`、`actual_date`、`workload`、`co_owners`、`progress`、`risk_next`、`deliverable`。
- `code`、`name`、`status` 显式传 `null` 返回 422；其他可选字段可传 `null` 清空。
- 未知字段（含 `owner_id`、`id`、`parent_id`、`deleted_*`、`rev`）返回 422。
- 已归档/不存在任务返回 `404 task_not_found`；无权限 403；`base_rev` 不匹配 `409 rev_conflict`（附最新 `task`）；`code` 重复 `409 task_code_exists`（不附 `task`）。
- 只更新并审计实际变化字段；无字段变化直接返回当前 DTO，不自增 `rev`、不写审计。
- 更新 SQL 带 `WHERE id=? AND rev=?` 二次校验，受影响行数不为 1 时回滚并返回 `409 rev_conflict`（附最新任务）。
- 成功写 `update` 审计，`changes` 仅含变化字段 `[旧, 新]`。

```json
// 请求
{"base_rev": 7, "status": "进行中", "progress": "已完成接口联调"}

// 409 rev_conflict 响应
{
  "error": {"code": "rev_conflict", "message": "任务已被他人修改"},
  "task": {
    "id": "T-20261224-7K3M9QX2", "code": "SP-01", "parentId": null, "ownerId": 5,
    "name": "实现任务台账", "taskType": "SP", "taskTag": "OKR任务", "status": "进行中",
    "plannedDate": "2026-12-31", "actualDate": null, "workload": 8, "coOwners": "李四,王五",
    "progress": "已完成接口联调", "riskNext": "", "deliverable": "",
    "rev": 9, "createdBy": 1, "createdAt": "2026-12-22T08:00:00Z",
    "updatedBy": 2, "updatedAt": "2026-12-22T09:00:00Z",
    "deletedAt": null, "deletedBy": null, "deleteBatch": null
  }
}
```

#### 7.3.4 `POST /api/v1/tasks/{id}/assign`

- 请求体：`{"base_rev": <int>, "owner_id": <int>}`。
- 权限同 `canModify`；任务不存在/已归档 404；负责人无效 `422 invalid_owner`；`base_rev` 不匹配 `409 rev_conflict`（附最新 `task`）。
- 新负责人与当前负责人相同：直接返回当前 DTO，不自增 `rev`、不写审计。
- 成功：更新 `owner_id`、自增 `rev`、写 `assign` 审计，`changes={"owner_id":[旧,新]}`，返回任务 DTO。

#### 7.3.5 `POST /api/v1/tasks/{id}/move`

- 请求体：`{"base_rev": <int>, "parent_id": <string|null>}`；`parent_id=null` 表示移到根任务。
- 校验顺序与错误：目标任务不存在/已归档 `404 task_not_found`；新上级不存在 `404 parent_not_found`；新上级已归档 `409 parent_archived`；新上级为自身或后代 `409 invalid_parent`；无权限 403；`base_rev` 不匹配 `409 rev_conflict`（附最新 `task`）。
- 权限：`canModify` 目标任务，且对新上级满足 `can_create_child`；移到根需 `can_create_root`（`task_owner` 不可移到根，403）；`system_admin` 可移动任意未归档任务到任意未归档任务下或根。
- 新上级与当前上级相同：直接返回当前 DTO，不自增 `rev`、不写审计。
- 成功：仅更新目标任务 `parent_id`（整棵子树随根节点整体移动），自增全局 `rev`，写 `update` 审计 `changes={"parent_id":[旧,新]}`；不修改 `code`、不级联子任务 `code`。

#### 7.3.6 归档、恢复、归档列表与彻底删除

见 §5.7 的字段语义，接口格式如下：

```json
// 归档 DELETE /api/v1/tasks/{id}
{"base_rev": 9}

// 恢复 POST /api/v1/tasks/{id}/restore
{"base_rev": 10}

// 彻底删除 DELETE /api/v1/archive/{id}
{"base_rev": 11}

// 彻底删除成功响应
{"taskId": "T-20261224-7K3M9QX2", "code": "SP-01", "purgedCount": 3}
```

要点补充：

- 归档/恢复请求体 `base_rev` 是**目标任务**当前 `rev`；整批节点共享新 `rev`，因此后续用 `since=lastRev` 增量同步可一次拉到整批变化。
- 归档响应是目标任务 DTO（带 `deletedAt`/`deletedBy`/`deleteBatch`）；客户端应将整批相关任务从活跃缓存移除或按同步墓碑处理。
- 恢复失败常见错误：`409 parent_deleted`（父任务仍归档，需先恢复父任务批次）、`409 rev_conflict`、`409 task_not_deleted`（任务未归档）、`404 task_not_found`。
- `GET /archive` 的过滤口径：`system_admin` 返回全部已归档任务；其他用户按每条记录所属 `deleteBatch` 的整批恢复权限过滤，无 `deleteBatch` 的历史数据按单任务恢复权限判断。
- 彻底删除后该 `code` 可重新使用；任务历史接口返回 404，但审计记录保留在 `audit_log`。

#### 7.3.7 `GET /api/v1/tasks/{id}/history`

- 任务行不存在返回 `404 task_not_found`；已归档任务仍可查询历史；彻底删除后返回 404（审计保留）。
- 返回该任务 `audit_log`（`entity_type='task' AND entity_id=id`）按 `id` 倒序的全部条目，包含 `create/update/assign/archive/restore/purge`；`changes` 为字段级 diff，无 diff 时 `null`。
- 历史展示建议：
  - 字段名映射：`code`→任务ID、`name`→名称、`task_type`→任务类型、`task_tag`→任务标签、`status`→状态、`planned_date`→计划完成、`actual_date`→实际完成、`workload`→工时、`co_owners`→协办人、`progress`→进展、`risk_next`→风险/下一步、`deliverable`→交付物、`owner_id`→负责人、`parent_id`→上级任务。
  - `owner_id` 的旧/新值为用户 ID，用用户目录解析用户名（查不到用 `用户#<id>`；`actorName` 可直接用于操作人显示）；`parent_id` 为内部任务 ID，可展示为对应任务或 ID。
  - `archive/restore/purge` 通常无 `changes`，展示 `note`（如“归档子树，共 N 个任务”）。

#### 7.3.8 任务类型接口

详见 §6。请求/响应示例：

```json
// POST /api/v1/task-types 请求
{"code": "okr", "name": "OKR 任务"}

// 响应（code 已规范化大写）
{"id": 12, "code": "OKR", "name": "OKR 任务", "createdBy": 1, "createdAt": "2026-12-28T08:00:00Z"}

// PATCH /api/v1/task-types/OKR 请求
{"name": "OKR专项"}

// DELETE /api/v1/task-types/OKR 响应
{"id": 12, "code": "OKR", "name": "OKR专项", "createdBy": 1, "createdAt": "2026-12-28T08:00:00Z"}

// 409 task_type_in_use 响应
{
  "error": {"code": "task_type_in_use", "message": "该任务类型仍被 2 个未归档任务使用，无法删除"},
  "count": 2
}
```

### 7.4 错误码与状态码

| HTTP | `error.code` | 触发场景 |
|---|---|---|
| 401 | `unauthorized` | 缺少/格式错误 Bearer Token、Token 无效/被禁用/被重置、用户被禁用或删除 |
| 403 | `forbidden` | 已认证但无权限（非系统管理员访问管理接口、无任务创建/修改/指派/移动/归档/恢复权限、无任务类型管理权限） |
| 404 | `task_not_found` | 任务不存在或已归档（普通任务接口、历史任务行不存在） |
| 404 | `parent_not_found` | 创建子任务或移动时新上级不存在 |
| 404 | `user_not_found` | 用户不存在或已软删除（用户管理接口） |
| 404 | `not_found` | 未匹配路由 |
| 409 | `rev_conflict` | 乐观锁 `base_rev` 与当前任务 `rev` 不一致；响应顶层附最新 `task` DTO |
| 409 | `parent_archived` | 在已归档父任务下新建子任务，或移动到已归档父任务 |
| 409 | `invalid_parent` | 移动任务到自身或后代 |
| 409 | `task_code_exists` | 创建/修改任务时提交的任务ID `code` 与其他任务（含已归档任务占用的编号）重复 |
| 409 | `task_not_deleted` | 恢复或彻底删除一个未归档任务 |
| 409 | `parent_deleted` | 恢复任务时其父任务仍处于归档状态 |
| 409 | `name_taken` | 创建/改名时非删除用户名重复 |
| 409 | `last_admin` | 降级、禁用或删除最后一个启用状态的系统管理员 |
| 409 | `user_owns_tasks` | 删除仍负责未归档任务的用户，或将仍负责未归档任务的用户设为系统管理员 |
| 409 | `no_token` | 对无 Token（`token_status='none'`）的用户启用/禁用 Token |
| 409 | `task_type_exists` | 新增任务类型时编码已存在，或修改编码时目标编码已被占用 |
| 409 | `task_type_in_use` | 删除任务类型或修改其编码时仍被未归档任务引用；响应顶层附 `count` |
| 404 | `task_type_not_found` | 修改/删除的任务类型编码不存在 |
| 404 | `backup_not_found` | 备份文件不存在或备份 ID 非法/越界 |
| 409 | `backup_incompatible` | 备份文件 `user_version` 高于当前服务支持版本，或当前数据库配置不支持在线恢复 |
| 413 | `backup_too_large` | 上传备份文件超过 512 MB |
| 422 | `invalid_backup` | 备份文件损坏、缺少核心数据表或版本信息无效 |
| 500 | `backup_failed` | 手工/自动备份执行失败 |
| 500 | `restore_failed` | 整库恢复失败（已验证文件校验错误使用 422/409） |
| 422 | `invalid_snapshot` | 迁移快照格式、校验和、引用、循环依赖或管理员约束校验失败；含 Token 凭据字段 |
| 409 | `migration_incompatible` | 迁移快照 `version` 或 `databaseVersion` 高于当前服务支持版本 |
| 422 | `invalid_restore_selection` | 迁移恢复模式非法，或选择覆盖未勾选任何数据域 |
| 422 | `missing_snapshot_users` | 选择覆盖仅恢复任务/类型时，快照引用的用户在本机不存在；响应顶层附 `missingUsers` |
| 500 | `migration_failed` | GitLab 业务数据恢复执行失败（自动回滚） |
| 422 | `validation_error` | 请求体/查询参数校验失败（字段缺失、未知字段、类型/长度/日期/枚举不合法等） |
| 422 | `invalid_owner` | 创建/指派时负责人不存在、未启用或为系统管理员 |
| 其他 | `http_error` | 其他 Starlette HTTP 异常（如 405） |

> 前端错误处理建议：优先读取 `payload.error.code` 做分支（如 `rev_conflict`、`task_code_exists`、`task_type_in_use`、`invalid_owner`），展示 `payload.error.message`；401 统一清理凭据；网络失败单独归类（如 `status=0`、`code='network_error'`）。

## 8. 同步、缓存与并发协议

### 8.1 全局 `rev` 与增量模型

- 服务端 `meta.rev` 是全局写版本号：每次成功的写操作（任务创建/修改/指派/移动/归档/恢复/彻底删除、用户管理写操作、任务类型增删改）在同一事务内自增一次，并把新值写入被修改任务行的 `rev`。
- 归档/恢复整批节点共享同一新 `rev`；无实际变化的写操作不自增 `rev`、不写审计。
- `GET /tasks?since=` 只返回任务表变化；用户目录与任务类型需单独拉取。

### 8.2 推荐同步流程

1. **首次/全量同步**：`GET /api/v1/tasks?since=0` → 用返回的未归档任务替换本地活跃团队缓存；`lastRev = max(本地 lastRev, 响应 rev)`（首次直接取响应 `rev`）；随后刷新 `GET /api/v1/users` 与 `GET /api/v1/task-types`。
2. **增量同步**：`GET /api/v1/tasks?since=lastRev` → 对每条任务 DTO：`deletedAt` 非空则从活跃缓存移除（墓碑），否则新增/更新缓存；将 `lastRev` 推进为响应 `rev`。
3. **写操作后**：使用写接口返回的任务 DTO 更新本地缓存，并推进 `lastRev`（归档响应是墓碑则移除）；彻底删除不写活跃缓存，归档页可重新拉取 `GET /archive`。
4. **定时/聚焦刷新**：无实时推送（WebSocket/SSE）；现有插件采用 30s 定时（页面隐藏时跳过）+ 窗口 `focus` 增量同步。
5. **`rev` 回退处理**：整库恢复可能使服务端 `meta.rev` 回退（迁移恢复按文档保证有写入时单调递增，但客户端仍应按响应判断）；若同步响应 `rev` 小于本地 `lastRev`，必须改为全量同步（`since=0`）重建缓存，避免增量漏数据。
6. **用户目录刷新**：登录/全量同步后、用户管理操作后刷新；负责人显示需要包含已软删除用户（用于显示“用户名（已删除）”）。
7. **离线**：团队写操作要求在线；离线时团队台账只读并提示数据可能过期，个人台账仍可用；不提供离线团队写队列。

### 8.3 乐观锁与 409 冲突处理

- 每个修改类写请求必须携带读取到的任务 `rev` 作为 `base_rev`（`PATCH /tasks/{id}`、`/assign`、`/move`、`DELETE /tasks/{id}`、`POST /tasks/{id}/restore`、`DELETE /archive/{id}`）。
- 冲突时返回 `409 rev_conflict`，响应顶层附带最新 `task` DTO：
  1. 用 `task` 刷新本地缓存与最新 `base_rev`；
  2. 保留用户表单/选择草稿；
  3. 提示“任务已被他人修改”，让用户重试；
  4. 不自动合并、不静默覆盖。
- 创建任务时 `code` 重复返回 `409 task_code_exists`（不附 `task`），应提示用户修改任务ID。

### 8.4 最小同步实现示例

```ts
type TaskDto = {
  id: string; code: string; parentId: string | null; ownerId: number;
  name: string; taskType: string | null; taskTag: string | null;
  status: '待启动' | '进行中' | '已完成' | '暂停' | '取消';
  plannedDate: string | null; actualDate: string | null;
  workload: number | null; coOwners: string | null;
  progress: string | null; riskNext: string | null; deliverable: string | null;
  rev: number; createdBy: number; createdAt: string; updatedBy: number; updatedAt: string;
  deletedAt: string | null; deletedBy: number | null; deleteBatch: string | null;
};

async function syncTasks(lastRev: number): Promise<{ rev: number; tasks: TaskDto[] }> {
  const data = await apiGet<{ rev: number; tasks: TaskDto[] }>(`/api/v1/tasks?since=${lastRev}`);
  if (lastRev > 0 && data.rev < lastRev) {
    // 服务端 rev 回退（如整库恢复）：强制全量
    return syncTasks(0);
  }
  for (const task of data.tasks) {
    if (task.deletedAt) removeFromCache(task.id);
    else upsertCache(task);
  }
  saveLastRev(data.rev);
  return data;
}
```

## 9. 用户、Token 与管理接口

仅 `system_admin` 可访问 `/api/v1/admin/*`（备份/迁移接口同样）；其他角色返回 403。管理员用户管理页面是现有插件的可选能力，自定义插件若不需要用户管理，可以不实现这些界面，但仍需遵守登录与负责人校验规则。

### 9.1 用户列表

- `GET /api/v1/users`：所有已认证用户可访问。
  - 默认返回所有用户（含 `disabled`/`deleted`），按 `id` 升序。
  - `assignable=true` 仅返回 `status='active'` 且 `role != 'system_admin'` 的用户，用于负责人/协办人候选。
  - 仅当请求者为 `system_admin` 时，用户 DTO 包含 `tokenStatus`、`tokenPrefix`、`tokenResetAt`、`lastUsedAt`。

### 9.2 创建用户

- `POST /api/v1/admin/users`，请求 `{name, role}`；`name` 去空白后 1–100 字符；`role` 为三级角色之一。
- 立即生成 `active` Token；响应 201 `{"user": 用户 DTO（含 Token 字段）, "token": "cct_..."}`；明文仅此一次。
- 用户名在非删除用户中唯一，重复 `409 name_taken`；写 `user.create` 审计并自增全局 `rev`。

### 9.3 修改用户

- `PATCH /api/v1/admin/users/{id}`，请求 `{name?, role?, status?}`；显式传 `null` 返回 422；`status` 仅接受 `active`/`disabled`（删除走 `DELETE`）。
- 无变化直接返回当前 DTO，不增 `rev`、不写审计。
- 改姓名/角色写 `user.update` 审计；改状态写 `user.disable`/`user.enable` 审计；两者同时变更写两条审计、只自增一次 `rev`。
- 保护规则：
  - 不得降级/禁用最后一个启用状态的系统管理员（`409 last_admin`）；
  - 不得将仍负责未归档任务的用户设为系统管理员（`409 user_owns_tasks`）。

### 9.4 删除用户

- `DELETE /api/v1/admin/users/{id}`：软删除（`status='deleted'`），同时清空 `token_hash`/`token_prefix` 并置 `token_status='none'`；保留其历史任务与审计。
- 仍负责未归档任务返回 `409 user_owns_tasks`；删除最后一个启用系统管理员返回 `409 last_admin`。
- 响应 `{"user": 用户 DTO（含 Token 字段）}`；写 `user.delete` 审计并自增 `rev`。

### 9.5 Token 管理

| 接口 | 行为 |
|---|---|
| `POST /api/v1/admin/users/{id}/token/reset` | 生成新 Token，旧 Token 立即失效；响应 `{"user": 用户 DTO, "token": "cct_..."}`（明文仅一次）；写 `user.reset_token` 审计 |
| `POST /api/v1/admin/users/{id}/token/disable` | 禁用 Token；无 Token 返回 `409 no_token`；已是禁用状态直接返回，不增 `rev`/不写审计；否则写 `token.disable` 审计 |
| `POST /api/v1/admin/users/{id}/token/enable` | 启用 Token；无 Token 返回 `409 no_token`；已是启用状态直接返回；否则写 `token.enable` 审计 |
| `DELETE /api/v1/admin/users/{id}/token` | 清空 `token_hash`/`token_prefix`，置 `token_status='none'`；已是 `none` 且无哈希时直接返回；否则写 `token.delete` 审计 |

所有 Token 管理接口仅 `system_admin` 可调用，响应均为 `{"user": 用户 DTO}`（重置接口额外含一次性 `token`）；响应中的用户 DTO 包含 Token 字段。

### 9.6 管理审计查询

- `GET /api/v1/admin/audit?entity_type=user&limit=200`：仅 `system_admin`；`entity_type` 支持 `user`、`task`、`task_type`（默认 `user`）；`limit` 1–1000（默认 200）；按 `id` 倒序返回 `{"audit":[...]}`。
- 用户相关审计动作：`user.create`、`user.update`、`user.disable`、`user.enable`、`user.delete`、`user.reset_token`、`token.disable`、`token.enable`、`token.delete`。
- 任务类型相关动作：`task_type.create`、`task_type.update`、`task_type.delete`。
- 任务相关动作可通过任务历史接口查询，也可用 `entity_type=task` 查询。

### 9.7 管理员 CLI（服务端运维）

在服务器本机执行（直接操作数据库）：

- `python -m app.cli init-admin --name <名字>`：仅在不存在未删除系统管理员时创建首个管理员并输出一次性 Token；已存在则拒绝。
- `python -m app.cli reset-admin --name <名字>`：重置启用系统管理员的 Token，旧 Token 失效，输出一次性 Token。
- `python -m app.cli delete-admin --name <名字>`：软删除系统管理员并清空 Token，保留任务与审计；之后可重新 `init-admin`。

插件端不需要实现这些命令；Token 丢失时由管理员在服务端重置。

## 10. 备份、恢复与数据迁移（管理员，可选能力）

现有 `dsh-ccteamtask` 的“备份恢复”标签页仅 `system_admin` 可见。自定义插件如果不需要该页面，可以跳过；若需要，遵循以下契约（完整细节见 [`ccteamtask/docs/api-design.md`](ccteamtask/docs/api-design.md) §4.5–§4.6）。

### 10.1 备份与恢复接口

- `GET /api/v1/admin/backups` → `{"backups":[备份 DTO], "schedule":{"enabled":bool,"time":"HH:MM","nextRunAt":string|null,"retentionDays":int}}`
- `POST /api/v1/admin/backups` → 201 `{"backup": 备份 DTO, "operation": 操作 DTO}`（同步手工备份）
- `POST /api/v1/admin/backups/upload` → `multipart/form-data` 文件字段 `file`（`.db`，≤512 MB）；201 `{"backup": 备份 DTO, "operation": 操作 DTO}`；校验失败 422/409，超限 413
- `POST /api/v1/admin/backups/restore` → 请求 `{"backup_id":"YYYY-MM/文件名.db"}`；200 `{"operation": 操作 DTO, "backup": 备份 DTO, "safetyBackup": 备份 DTO}`
- `GET /api/v1/admin/backups/operations?limit=200` → `{"operations":[操作 DTO]}`（按操作 ID 倒序）

**备份 DTO**：`id`（如 `2026-12/upload-20261224-173916.db`）、`month`、`fileName`、`createdAt`、`sizeBytes`、`sha256`、`userVersion`、`trigger`（`manual`/`auto`/`pre_restore`/`upload`，外部放入文件可为 `null`）。

**操作 DTO**：`id`、`type`（`backup`/`restore`/`migration_restore`）、`trigger`（`manual`/`auto`/`pre_restore`/`gitlab`/`upload`）、`status`（`success`/`failed`）、`startedAt`、`finishedAt`、`durationMs`、`backupId`、`safetyBackupId`、`sizeBytes`、`sha256`、`userVersion`、`actorId`（自动备份为 `null`）、`actorName`（自动备份为 `system`）、`error`（失败安全摘要）、`removedBackups`（本次备份后清理删除的旧备份 ID 列表，无清理时为空数组）；`migration_restore` 额外包含 `mode`、`domains`、`gitlabCommitId`、`snapshotCreatedAt`、`snapshotChecksum`、`summary`、`actorActive`。

要点：

- 备份文件位于 `BACKUP_DIR` 下 `YYYY-MM/`；仅允许恢复该目录内合法相对路径的 `.db` 文件，拒绝绝对路径、`..`、反斜杠、非 `.db` 与符号链接。
- 恢复会回滚整个数据库（含用户与 Token 哈希、任务、任务类型、审计与 `rev`）；恢复旧备份后当前 Token 可能失效，`meta.rev` 可能回退，客户端应做全量同步（见 §8.2）。
- 恢复前自动生成 `pre_restore` 安全备份；恢复期间请求短暂等待，完成后无需重启服务。
- 操作记录保存在备份根目录 `operations.jsonl`，不写业务数据库与 `audit_log`，不递增 `meta.rev`；整库恢复后仍可查询。
- 不提供备份下载与手工删除接口。

### 10.2 迁移快照接口

- `GET /api/v1/admin/migrations/export` → 200 `{"snapshot": 迁移快照}`
- `POST /api/v1/admin/migrations/preview` → 请求 `{"snapshot": 快照, "mode": "overwrite"|"merge"|"selective", "domains": ["users"|"tasks"|"audit"]}`；200 预览结果
- `POST /api/v1/admin/migrations/restore` → 同上 + 可选 `commit_id`（缺省表示离线快照，操作 `trigger=upload`；带 `commit_id` 表示 GitLab 快照，`trigger=gitlab`）

**迁移快照格式**：`schema="ccteamtask-team-snapshot"`、`version=1`、`createdAt`、`createdBy`（仅 id/name）、`databaseVersion`、`counts`、`checksum`（对 `data` 规范 JSON 的 SHA-256）、`data` 包含 `meta`（`rev`/`rootSeq`）、`users`、`taskTypes`、`tasks`、`auditLogs`。`users` 仅含资料字段，**严禁输出或接受** `token`/`tokenHash`/`tokenPrefix`/`tokenStatus`/`tokenResetAt`/`lastUsedAt` 等凭据字段；任务 ID 为统一格式字符串，包含归档任务与审计记录。

**恢复模式**：

- `overwrite`：完全覆盖用户资料、任务与类型、审计；
- `merge`：按用户名/类型编码/任务ID 跳过已存在、仅新增缺失；审计按事件指纹去重追加且不删除本机数据；
- `selective`：仅覆盖勾选数据域（`tasks` 含任务类型）。

要点：

- 恢复前先校验快照（schema/version/checksum/counts、用户角色与唯一性、至少一名启用系统管理员、任务 ID/编码唯一与父子无环、用户引用、审计结构），校验失败不写库。
- 恢复先自动生成 `pre_restore` 安全备份，再在单事务内应用，提交前执行 `PRAGMA foreign_key_check`；失败自动回滚并返回 `500 migration_failed`。
- 用户按用户名匹配：本机同名用户保留 Token，仅更新资料；快照新增用户无 Token；覆盖模式快照外的本机用户软删除并清空 Token。选择覆盖任务域但未选用户域时，任务引用用户按用户名映射本机用户，缺失返回 `422 missing_snapshot_users` 并列出 `missingUsers`。
- 任务按 `code` 映射本机任务 ID，父子关系重建；覆盖模式下快照外本机未归档任务写为归档墓碑（软删除），避免物理删除并让客户端增量同步感知删除；`meta.rev` 单调递增。
- `actorActive=false` 表示当前管理员恢复后不在快照中或非启用状态，Token 已失效，需重新登录或由服务器执行 `reset-admin`。

## 11. 自定义插件实现建议

以下建议基于现有 `dsh-ccteamtask` 的实现经验，不是后端强制契约；自定义插件可以调整 UI 与模块结构，但必须遵守 §0 与 §3、§7、§8 的契约。

### 11.1 推荐模块划分

| 模块 | 职责 |
|---|---|
| `tokenStore` / 认证存储 | **唯一**接触 Token 的模块：读写本地 `auth`/`identity`，401/退出时清理；不向其他模块暴露持久化细节 |
| `api` 封装 | 统一拼接 `baseUrl + /api/v1`、附加 Bearer 头、`credentials: 'omit'`、解析 `ApiRequestError`（含 `status`、`code`、`payload`）、处理 401 回调；上传使用 `FormData` 的 `file` 字段 |
| `teamStore` / 同步层 | 全量/增量同步、缓存更新、`lastRev` 管理、用户目录与任务类型缓存、写操作包装、409 刷新缓存 |
| 本地库/缓存 | 团队缓存（只读语义）、个人库（若实现）、本地偏好；按 `userId` 隔离 |
| 权限提示 | 基于本地缓存计算按钮显隐（`canCreateRootHint`/`canCreateChildHint`/`canModifyHint`/`canManageTaskTypesHint` 等），注明非安全边界 |
| 视图层 | 台账表格、任务抽屉、指派/完成弹窗、归档页、用户管理、任务类型设置等 |

### 11.2 启动、登录与离线降级

- 启动：有本地凭据时先打开当前用户本地库并渲染缓存，同时异步 `GET /me` 校验；校验成功执行同步（无 `lastRev` 全量，否则增量）；401 清理凭据、关闭用户库、回到未登录状态；网络失败保留个人台账可用、团队台账只读并提示。
- 未登录：可以打开保留的本地命名空间（现有实现用 `u0`）供个人台账使用；不要自动弹出登录框，由用户点击登录按钮触发；未登录时隐藏团队相关写操作与管理员标签。
- 登录：显式服务地址 + Token 调用 `GET /me` 校验，成功后才保存凭据、加载用户两库、执行全量同步；登录表单 Token 使用 `type=password` 并提供显示/隐藏与清除。
- 退出/401：停止同步定时器、关闭当前用户库（不删除文件）、停用当前用户键命名空间、清理 `auth`/`identity`、回到未登录状态。
- 切换用户：先关闭旧用户内存库再加载新用户文件，不删除旧用户文件；以 `userId` 作为界面 key 重新挂载，避免旧用户状态残留。

### 11.3 本地存储与用户隔离

- 现有 `dsh-ccteamtask` 的持久化全部位于 `$DSH_HOME/storages/dsh-ccteamtask/`（未设置 `DSH_HOME` 时为 `~/.dsh/storages/dsh-ccteamtask/`），由宿主存储路由 `POST /api/dsh-ccteamtask/storage` 读写 JSON 文件，采用临时文件 + rename 原子写入。
- 如果自定义插件使用自己的存储路径/命名空间，仍应遵守：
  - **所有用户偏好、筛选、列设置、日志、聊天缓存、GitLab 同步配置等按 `userId` 隔离**（如追加 `:u<userId>` 后缀，文件放在 `users/u<userId>/`）；
  - 未登录使用保留命名空间（如 `u0`），不读写任何真实用户数据；
  - 不读写浏览器 `localStorage`/IndexedDB 旧数据，不迁移/删除旧数据；
  - 个人任务与历史本地扩展 `taskExt` 永不上传服务端；团队缓存是只读缓存，写操作只经服务端 API；
  - 删除插件数据目录会丢失本地个人库、团队缓存与本地凭据，卸载插件不应删除该目录。

### 11.4 登录与 API 封装示例

```ts
type Role = 'system_admin' | 'task_admin' | 'task_owner';

class ApiRequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public payload?: any,
  ) {
    super(message);
  }
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

async function verifyLogin(baseUrl: string, token: string): Promise<{ id: number; name: string; role: Role }> {
  const resp = await fetch(`${normalizeBaseUrl(baseUrl)}/api/v1/me`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    credentials: 'omit',
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok) {
    throw new ApiRequestError(
      resp.status,
      data?.error?.code ?? 'http_error',
      resp.status === 401 ? 'Token 无效或已失效' : (data?.error?.message ?? '登录失败'),
      data,
    );
  }
  return data;
}

async function request<T>(
  baseUrl: string,
  token: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  const resp = await fetch(`${normalizeBaseUrl(baseUrl)}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'omit',
  });
  const data = await resp.json().catch(() => null);
  if (resp.status === 401) {
    // 统一清理本地凭据并回到未登录状态
    onUnauthorized();
  }
  if (!resp.ok) {
    throw new ApiRequestError(
      resp.status,
      data?.error?.code ?? 'http_error',
      data?.error?.message ?? '请求失败',
      data,
    );
  }
  return data as T;
}
```

> 注意：`DELETE` 接口（归档、恢复、彻底删除、删除用户等）如果需要 `base_rev` 等请求体，调用时同样要带 `body` 与 `Content-Type: application/json`。

### 11.5 台账界面实现建议

- **列与字段**：按 §5.5 的 18 列映射实现；`delayDays`、`isLeaf` 由前端派生；`owner` 通过用户目录解析；`lastUpdated` 取 `updatedAt.slice(0, 10)`。
- **行内编辑**：仅允许有权限且在线时修改白名单字段；每次提交 `PATCH /tasks/{id}` 并带最新 `base_rev`；修改成功后用返回 DTO 更新缓存；遇到 409 刷新缓存与 `base_rev`、保留草稿并提示重试。
- **负责人**：只读展示，变更必须通过指派弹窗调用 `/assign`，候选来自 `GET /users?assignable=true`。
- **上级任务**：编辑抽屉中通过 `/move` 变更；候选上级排除自身与后代，并按 `can_create_child` 权限提示过滤；“无（根任务）”选项按 `can_create_root` 或当前已是根任务显示；移动不改任务 ID、不级联子任务 ID；若同时修改其他字段，先 `/move` 成功拿到新 `base_rev`，再 `PATCH` 其余字段。
- **完成任务**：状态改为 `已完成` 时建议弹出补填实际完成日期与叶子任务工时；提交时一并 `PATCH`。
- **归档**：工具栏勾选批量归档时，仅归档选中的最上层任务（跳过被选中祖先覆盖的后代）；后端会整树归档；归档页支持恢复（按批次）与彻底删除（二次确认，展示 `purgedCount`）。
- **历史**：编辑抽屉提供历史页签，按“字段｜修改前｜修改后｜操作人｜时间”展示 `changes`；字段名映射见 §7.3.7；`owner_id` 值解析为用户名。
- **排序**：表头排序支持任务ID、负责人、计划完成、实际完成、延期、工时；同一时间仅生效一个排序字段；空值（含无延期）始终排在末尾；值相同时按任务类型顺序 → 任务ID 升序兜底。
- **筛选与待办提醒**：待办提醒只统计叶子任务；延期口径与 §5.3 一致；团队/个人任务来源需明确区分；团队任务编辑同样走 API 并处理 409。
- **任务类型**：新增/编辑下拉只从全局类型列表选择；类型管理入口放页面设置，按角色提示（`system_admin`/`task_admin` 可增删改，`task_owner` 只读）；错误 409 显示引用数；修改编码后同步本地类型排序缓存。
- **导入/导出**：导出基于本地缓存行，不包含 Token/敏感信息；导入逐行调用 `POST /tasks`，父任务先建、子任务复用返回的内部 ID；任务ID 为空时按 §5.4 自动生成并避开已有编号与批内显式 ID；负责人按用户目录姓名匹配；失败时报告已成功条数与失败原因，不要假设事务整体成功。
- **离线**：团队台账只读并提示数据可能过期；禁用新增、编辑、归档、导入、刷新等写/网络操作；导出与本地筛选仍可用。

### 11.6 常见 UI 校验（与后端约束对齐）

- 任务ID：必填、去空白非空、≤100 字符；重复由服务端返回 `409 task_code_exists`。
- 任务名称：必填、去空白非空、≤200 字符（现有团队抽屉按 200）。
- 任务类型：从全局列表选择；编码 1–4 位大写字母（管理时服务端会规范化大写）。
- 状态：五值枚举，不能为空。
- 计划完成/实际完成：`YYYY-MM-DD` 或空。
- 工时：非负数或空；完成时叶子任务建议必填。
- 协办人/任务标签：文本长度 ≤500（标签按业务约定拆分/去重）。
- 进展/风险与下一步/交付物：≤5000 字符。
- 请求体不要附加后端未声明的字段（会被 422 拒绝）。

## 12. 常见场景代码示例

### 12.1 创建任务（含任务ID建议）

```ts
type TaskLike = { id: string; code: string; parentId: string | null; taskType: string | null };

function taskTypeCode(value: string | null | undefined): string {
  const v = (value ?? '').trim();
  if (/^[A-Z]{1,4}$/.test(v)) return v;
  const m = /^\s*(.+?)\s*[(（]([A-Z]{1,4})[)）]\s*$/.exec(v);
  return m ? m[2] : '';
}

function suggestTaskCode(
  taskType: string | null,
  parentId: string | null,
  tasks: readonly TaskLike[],
  excludeId?: string,
): string {
  const abbr = taskTypeCode(taskType);
  if (!parentId) {
    if (!abbr) return '';
    const used = new Set(
      tasks.filter(t => !t.parentId && t.id !== excludeId && taskTypeCode(t.taskType) === abbr).map(t => t.code),
    );
    let i = 1;
    while (used.has(`${abbr}-${String(i).padStart(2, '0')}`)) i++;
    return `${abbr}-${String(i).padStart(2, '0')}`;
  }
  const parent = tasks.find(t => t.id === parentId);
  if (!parent?.code) return '';
  const used = new Set(
    tasks.filter(t => t.parentId === parentId && t.id !== excludeId).map(t => t.code),
  );
  let i = 1;
  while (used.has(`${parent.code}-${String(i).padStart(2, '0')}`)) i++;
  return `${parent.code}-${String(i).padStart(2, '0')}`;
}

async function createTask(baseUrl: string, token: string, input: {
  name: string; taskType: string; parentId: string | null; ownerId?: number;
  tasks: readonly TaskLike[];
}) {
  const code = suggestTaskCode(input.taskType, input.parentId, input.tasks);
  return request(baseUrl, token, 'POST', '/api/v1/tasks', {
    code,
    name: input.name,
    parent_id: input.parentId,
    owner_id: input.ownerId,
    task_type: input.taskType,
    status: '待启动',
  });
}
```

### 12.2 修改任务与冲突处理

```ts
async function patchTaskWithConflictHandling(
  baseUrl: string, token: string, taskId: string,
  draft: Record<string, unknown>, baseRev: number,
  onConflict: (latestTask: any) => void,
) {
  try {
    const updated = await request<any>(baseUrl, token, 'PATCH', `/api/v1/tasks/${taskId}`, {
      base_rev: baseRev,
      ...draft,
    });
    upsertCache(updated);
    return updated;
  } catch (e) {
    if (e instanceof ApiRequestError && e.status === 409 && e.code === 'rev_conflict') {
      // 保留草稿，用最新 task 刷新缓存与 base_rev，提示用户重试
      onConflict(e.payload.task);
      return null;
    }
    throw e;
  }
}
```

### 12.3 指派与移动

```ts
// 指派负责人
await request(baseUrl, token, 'POST', `/api/v1/tasks/${taskId}/assign`, {
  base_rev: task.rev,
  owner_id: nextOwnerId,
});

// 移动任务（parentId 为 null 表示移到根）
await request(baseUrl, token, 'POST', `/api/v1/tasks/${taskId}/move`, {
  base_rev: task.rev,
  parent_id: nextParentId,
});
```

### 12.4 归档、恢复、彻底删除

```ts
// 归档整树（body 必填 base_rev）
await request(baseUrl, token, 'DELETE', `/api/v1/tasks/${taskId}`, { base_rev: task.rev });

// 恢复整批
await request(baseUrl, token, 'POST', `/api/v1/tasks/${taskId}/restore`, { base_rev: task.rev });

// 归档列表
const archive = await request<{ tasks: TaskDto[] }>(baseUrl, token, 'GET', '/api/v1/archive');

// 彻底删除（仅已归档任务）
const purged = await request<{ taskId: string; code: string; purgedCount: number }>(
  baseUrl, token, 'DELETE', `/api/v1/archive/${taskId}`, { base_rev: archivedTask.rev },
);
```

### 12.5 任务类型管理

```ts
// 查询（所有已认证用户）
const { taskTypes } = await request<{ taskTypes: Array<{ id: number; code: string; name: string }> }>(
  baseUrl, token, 'GET', '/api/v1/task-types',
);

// 新增（system_admin / task_admin）
await request(baseUrl, token, 'POST', '/api/v1/task-types', { code: 'OKR', name: 'OKR 任务' });

// 修改名称或编码（至少提供一个字段，禁止 null）
await request(baseUrl, token, 'PATCH', '/api/v1/task-types/OKR', { name: 'OKR 专项' });

// 删除（被未归档任务引用时返回 409 task_type_in_use，payload.count 为引用数）
await request(baseUrl, token, 'DELETE', '/api/v1/task-types/OKR');
```

## 13. AI 编程检查清单与常见错误

### 13.1 开始编码前

- [ ] 确认插件是否需要团队台账、个人台账、用户管理、备份恢复；不需要的能力不要实现。
- [ ] 确认服务地址与 Token 的获取/保存方式；Token 只由一个模块集中管理。
- [ ] 确认目标接口、请求字段、响应字段、权限与错误码来自本文档与后端实际代码，不猜测。
- [ ] 确认本地存储按 `userId` 隔离；未登录命名空间与真实用户隔离。
- [ ] 确认个人数据/`taskExt` 永不上传；团队数据只走 API。

### 13.2 实现时

- [ ] 所有写请求携带 `base_rev`（按接口要求）与正确 `Content-Type: application/json`；`DELETE` 带 body 时同样处理。
- [ ] 处理 `401`（清凭据）、`403`（提示无权限）、`404`、`409`（`rev_conflict` 刷新并保留草稿；`task_code_exists` 提示改 ID；`task_type_in_use` 显示引用数）、`422`（提示表单校验）、网络错误。
- [ ] 请求字段使用 `snake_case`，响应按 `camelCase` 读取；不要给后端发未声明字段。
- [ ] 负责人只能通过创建时 `owner_id` 或 `/assign` 变更；上级只能通过 `/move` 变更；`PATCH` 不发送 `owner_id`/`parent_id`。
- [ ] 任务ID `code` 由前端按 §5.4 生成；唯一性冲突交给服务端 409 并提示；修改 `code` 不级联子任务。
- [ ] 延期、叶子、完成补填、工时展示口径与 §5.3 一致；团队工时不做父节点自动汇总。
- [ ] 任务类型从全局列表读取；显示时兼容未知/历史值；修改编码/删除前依赖服务端引用校验。
- [ ] 同步时处理归档墓碑（`deletedAt` 非空移除缓存）与 `rev` 回退（全量重建）；用户目录/任务类型单独刷新。
- [ ] 离线时团队只读、个人可用；不实现离线团队写队列。
- [ ] 渲染不注入原始 HTML（不使用 `dangerouslySetInnerHTML`）；Token 不进入日志/URL/导出。

### 13.3 常见错误

| 错误 | 后果/正确做法 |
|---|---|
| 直接读写服务端 SQLite 文件 | 违反服务端唯一权威；只能通过 API |
| 在 `PATCH` 中提交 `owner_id`/`parent_id` | 422；负责人走 `/assign`，上级走 `/move` |
| 修改任务不带 `base_rev` 或冲突时自动覆盖 | 422 或 409；冲突必须刷新缓存并保留草稿重试 |
| 认为无变化写操作也会推进 `rev` | 无变化返回当前 DTO，不增 `rev`、不写审计 |
| 把 `parentId` 当成展示任务ID `code` | `parentId` 是内部 ID `T-...`；`code` 才是展示任务ID |
| 任务类型改名后期望任务自动改名 | `tasks.task_type` 保存编码/原值，展示按全局列表解析；改名/删除不改写任务行 |
| 修改 `code` 后期望子任务编号自动级联 | 不会级联；需要用户自行调整子任务编号 |
| 将 Token 写入 `console.log`、URL 或错误上报 | 严禁；Token 只在 Authorization 头中使用 |
| 把个人数据/`taskExt` 上传或把团队缓存当可写数据 | 违反数据边界；个人数据仅本地，团队缓存只读 |
| 未处理 401 或未清理凭据 | 登录态异常；401 统一清理并回到未登录状态 |
| 同步只看 `since` 返回而忽略 `rev` 回退 | 整库恢复后缓存可能不完整；`data.rev < lastRev` 时全量同步 |

## 14. 已知限制与未验证项

以下内容来自后端文档与项目现状，插件开发时不要假设其已解决或已验证：

- **单进程 SQLite**：服务端 SQLite 单文件、单进程；不支持多节点/多 worker 共用同一数据库，不支持高可用与水平扩容。
- **无实时推送**：不提供 WebSocket/SSE；客户端通过定时与聚焦增量同步。
- **Token 无过期/刷新**：无 Token 过期、刷新、登录限流/锁定；`last_used_at` 字段当前未更新，实际保持 `null`。
- **无字段级加密/审计防篡改哈希链**：依赖数据库文件权限、备份与 HTTPS 传输保护。
- **备份能力边界**：仅 `system_admin`；不提供备份下载与手工删除接口；备份文件含 Token 哈希，需与数据库同等保护。
- **生产环境未验证**：生产 HTTPS/反向代理、生产每日定时自动备份实操、真实 GitLab 仓库联调尚未验证；在线备份/恢复与迁移接口已在 pytest 临时数据库覆盖。
- **前端界面手工验收未执行**：现有 `dsh-ccteamtask` 源码已实现且构建通过，但 DSH 宿主内界面手工验收尚未执行；前端无自动化测试框架。
- **默认 CORS 较宽**：`CORS_ORIGINS=*` 仅便于本地/受控环境；公网部署应收紧来源，并限制 `/docs`、`/openapi.json` 等文档端点访问。
- **历史字段兼容**：`meta.root_seq`、`tasks.child_seq` 保留但新任务不再读写；`tasks.task_type` 可保留历史 `名称(CODE)` 值；个人台账历史任务 ID `T-YYYYMMDD-NNN` 继续合法，不重编码。

## 15. 权威来源与相关文档

按优先级从高到低：

1. 后端实际代码：`ccteamtask/app/`（`models.py`、`permissions.py`、`routes/`、`services/`、`migrations/`）。
2. 权威设计方案：[`docs/ccteamtask设计方案V1.5.md`](docs/ccteamtask设计方案V1.5.md)。
3. 后端模块文档：
   - [`ccteamtask/docs/api-design.md`](ccteamtask/docs/api-design.md)（接口、错误码、权限矩阵、并发语义与示例）
   - [`ccteamtask/docs/database-design.md`](ccteamtask/docs/database-design.md)（表结构、字段、索引、事务与迁移）
   - [`ccteamtask/docs/functional-requirements.md`](ccteamtask/docs/functional-requirements.md)（后端功能需求与边界）
   - [`ccteamtask/docs/architecture.md`](ccteamtask/docs/architecture.md)（架构、模块、请求与写事务）
   - [`ccteamtask/docs/security.md`](ccteamtask/docs/security.md)（Token、权限、输入校验与部署安全）
   - [`ccteamtask/docs/development-guide.md`](ccteamtask/docs/development-guide.md)（环境、启动、API 速查与调试）
4. 前端参考实现文档（`dsh-ccteamtask`）：
   - [`dsh-ccteamtask/docs/architecture.md`](dsh-ccteamtask/docs/architecture.md)
   - [`dsh-ccteamtask/docs/functional-requirements.md`](dsh-ccteamtask/docs/functional-requirements.md)
   - [`dsh-ccteamtask/docs/development-guide.md`](dsh-ccteamtask/docs/development-guide.md)
   - [`dsh-ccteamtask/docs/security.md`](dsh-ccteamtask/docs/security.md)
5. 决策记录：
   - 公共决策 [`docs/decisions/README.md`](docs/decisions/README.md)
   - 后端模块决策 [`ccteamtask/docs/decisions/README.md`](ccteamtask/docs/decisions/README.md)
   - 前端模块决策 [`dsh-ccteamtask/docs/decisions/README.md`](dsh-ccteamtask/docs/decisions/README.md)
6. 根目录说明：[`README.md`](README.md)、[`AGENTS.md`](AGENTS.md)、[`CHANGELOG.md`](CHANGELOG.md)。
