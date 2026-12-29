# 数据库设计（ccteamtask）

## 1. 范围与当前状态

本文档说明后端模块 `ccteamtask` 的 SQLite 数据库结构、约束、索引、迁移机制与数据规则，依据 [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) 第六章与 [`app/migrations/001_init.sql`](../app/migrations/001_init.sql)、[`app/db.py`](../app/db.py) 实际实现整理。

**当前状态（2026-12-29）**：迁移 `001_init.sql`、`002_task_types.sql`、`003_recode_tasks.sql`、`004_unify_task_ids.sql`、`005_help_feedback.sql` 已落地并随应用启动自动执行；后端 `pytest -q` 128 项通过；数据库为 SQLite 单文件（默认 `ccteamtask/data/ccteamtask.db`，WAL 模式），仅支持单进程访问；在线备份/恢复 API、旧备份自动清理、GitLab 业务数据迁移恢复、帮助文档与反馈留言已实现并由 pytest 覆盖（生产部署环境与真实 GitLab 联调尚未实操）。

## 2. 数据库与连接约定

| 项目 | 约定 |
|---|---|
| 数据库类型 | SQLite 3（Python 标准库 `sqlite3`，同步访问） |
| 文件位置 | `DB_PATH`，默认 `ccteamtask/data/ccteamtask.db`（相对代码目录，启动时自动创建 `data/`）；必须位于本地磁盘，不得放 NFS/SMB |
| 访问模式 | 单文件、单进程；**不得多 worker 指向同一 `.db`** |
| 连接参数 | `isolation_level=None`、`timeout=5.0`、`row_factory=sqlite3.Row` |
| 连接 PRAGMA | `journal_mode=WAL`、`synchronous=NORMAL`、`busy_timeout=5000`、`foreign_keys=ON` |
| 写事务 | `BEGIN IMMEDIATE`；异常整体 `ROLLBACK`，正常 `COMMIT` |
| 时间格式 | UTC ISO-8601 字符串，精确到秒，`Z` 结尾（`2026-12-22T08:00:00Z`） |
| 迁移版本 | `PRAGMA user_version`，脚本位于 `app/migrations/NNN_*.sql`，只追加 |
| 物理删除 | 不提供任务/用户/审计/反馈物理删除；任务使用归档软删除，用户使用 `status='deleted'` 软删除，反馈使用 `deleted_at` 软删除（已归档任务彻底删除接口除外） |

WAL 模式下运行时可能同时存在 `ccteamtask.db-wal` 与 `ccteamtask.db-shm`；备份必须使用 SQLite 在线备份机制（服务内置 `backup_service` 使用 Python `sqlite3` 备份 API），不得直接拷贝 WAL 模式下的 `.db` 文件。恢复时会先对活动库执行 WAL checkpoint，再在进程内独占门控下原子替换数据库文件并清理残留 `-wal`/`-shm`。

## 3. 表结构总览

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

  META {
    TEXT key PK
    INTEGER value
  }
```

## 4. 表定义与字段说明

### 4.1 `meta`（全局计数与同步版本）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `key` | TEXT | PRIMARY KEY | 固定键：`rev`、`root_seq`（`root_seq` 为存量兼容保留） |
| `value` | INTEGER | NOT NULL | 计数值 |

- 初始值：`rev=0`、`root_seq=0`。
- `rev`：全局写版本号；每次成功写操作自增一次（用户写与任务写均自增），并写入被修改行的 `rev`；客户端通过 `GET /tasks?since=<rev>` 增量同步。
- `root_seq`：历史根任务编号序列，现仅保留存量数据兼容，新任务 `code` 由前端生成并随创建请求提交，不再自增该值。

### 4.2 `users`（用户与 Token）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT | 用户 id |
| `name` | TEXT | NOT NULL | 用户名；非删除用户全局唯一（部分唯一索引 `ux_users_name`） |
| `role` | TEXT | NOT NULL, CHECK IN (`system_admin`,`task_admin`,`task_owner`) | 固定三级角色 |
| `status` | TEXT | NOT NULL DEFAULT `active`, CHECK IN (`active`,`disabled`,`deleted`) | 用户状态；`deleted` 为软删除 |
| `token_hash` | TEXT | UNIQUE | Token 的 SHA-256 十六进制；无 Token 时为 NULL；明文永不入库 |
| `token_prefix` | TEXT | — | Token 前 8 位前缀（`cct_` + 4 字符），用于展示与辨识；无 Token 时为 NULL |
| `token_status` | TEXT | NOT NULL DEFAULT `none`, CHECK IN (`active`,`disabled`,`none`) | Token 状态 |
| `token_reset_at` | TEXT | — | 最近一次创建/重置 Token 的时间 |
| `last_used_at` | TEXT | — | 预留字段；当前认证流程未更新该字段，实际值保持 NULL |
| `created_at` | TEXT | NOT NULL | 创建时间（UTC ISO） |
| `updated_at` | TEXT | NOT NULL | 最近更新时间（UTC ISO） |

索引与约束：

- `ux_users_name`：`CREATE UNIQUE INDEX ux_users_name ON users(name) WHERE status <> 'deleted'`，保证未删除用户名唯一，软删除后名字可复用。
- `token_hash` 唯一索引由 `UNIQUE` 约束隐式创建。
- 用户删除为 `status='deleted'`，同时清空 `token_hash`、`token_prefix` 并置 `token_status='none'`；历史任务与审计保留。

### 4.3 `tasks`（团队任务）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | TEXT | PRIMARY KEY | 任务内部 id，统一格式 `T-YYYYMMDD-XXXXXXXX`（首字母 + 7 位 Base32 随机码，如 `T-20261224-7K3M9QX2`）；服务端生成且不可变，全局唯一 |
| `code` | TEXT | NOT NULL UNIQUE | 前端生成并经创建请求提交的任务ID（参照个人台账：根 `类型编码-NN`，子 `父任务ID-NN`），服务端校验非空、≤100 字符与唯一；创建后可通过 `PATCH /tasks/:id` 修改（同样校验去空白非空、≤100 字符与全局唯一，含已归档任务） |
| `parent_id` | TEXT | REFERENCES `tasks(id)` | 父任务 id（同 `id` 格式）；NULL 表示根任务 |
| `child_seq` | INTEGER | NOT NULL DEFAULT 0 | 历史子任务序号计数，现仅保留存量兼容，新任务不再读写 |
| `name` | TEXT | NOT NULL | 任务名称（1–200 字符，去首尾空白后非空） |
| `task_type` | TEXT | — | 任务类型（≤64 字符） |
| `task_tag` | TEXT | — | 任务标签（≤500 字符，按现有模型存字符串） |
| `status` | TEXT | NOT NULL | 任务状态：`待启动`、`进行中`、`已完成`、`暂停`、`取消`；创建默认 `待启动` |
| `planned_date` | TEXT | — | 计划日期 `YYYY-MM-DD`（服务端校验格式） |
| `actual_date` | TEXT | — | 实际日期 `YYYY-MM-DD`（服务端校验格式） |
| `workload` | REAL | — | 工时/工作量，≥0 |
| `co_owners` | TEXT | — | 协作人（≤500 字符，按现有模型存字符串） |
| `progress` | TEXT | — | 进展说明（≤5000 字符） |
| `risk_next` | TEXT | — | 风险与下一步（≤5000 字符） |
| `deliverable` | TEXT | — | 交付物（≤5000 字符） |
| `owner_id` | INTEGER | REFERENCES `users(id)` | 负责人；必须是启用状态的非系统管理员用户 |
| `rev` | INTEGER | NOT NULL | 行版本号；每次写操作取全局 `meta.rev` 新值；乐观锁 `base_rev` 比较依据 |
| `created_by` | INTEGER | NOT NULL | 创建人用户 id（逻辑关联，无外键） |
| `created_at` | TEXT | NOT NULL | 创建时间 |
| `updated_by` | INTEGER | NOT NULL | 最近更新人用户 id（逻辑关联，无外键） |
| `updated_at` | TEXT | NOT NULL | 最近更新时间 |
| `deleted_at` | TEXT | — | 归档时间；非 NULL 表示已归档（软删除） |
| `deleted_by` | INTEGER | — | 归档操作人用户 id（逻辑关联，无外键） |
| `delete_batch` | TEXT | — | 归档批次 UUID；同一整树归档的节点共享同一批次，用于整批恢复 |

索引：

- `ix_tasks_parent ON tasks(parent_id)`：子树/祖先链递归查询。
- `ix_tasks_owner ON tasks(owner_id)`：负责人相关查询与“负责未归档任务”校验。
- `ix_tasks_rev ON tasks(rev)`：`since>0` 增量同步查询。

数据规则：

- 字段集合以实际个人版任务模型映射为 snake_case；未引入设计方案示例中的 `remark`、`sign_*`、`pendingOwnerId` 等已排除或不存在字段。
- `owner_id` 只能通过创建时指定或 `/assign` 变更；`parent_id` 只能通过 `/move` 变更（写入前校验新上级存在/未归档/非自身或后代，并校验 `can_move` 权限；成功后仅更新目标任务 `parent_id`，其子树随根节点整体移动）；`PATCH` 白名单不包含 `owner_id`/`parent_id`；`PATCH` 允许修改 `code`（全局唯一，含已归档任务），不级联修改子任务 `code`。
- 已归档任务保留在表中（供同步墓碑、历史、归档列表与恢复）；除恢复、历史、归档列表外，普通任务接口将已归档任务视为不存在（404）。
- 整树归档：目标节点及其未归档后代共享同一 `delete_batch`、同一 `deleted_at` 与同一新 `rev`；恢复按 `delete_batch` 整批恢复。
- 祖先链与子树使用递归 CTE 实时查询（`get_ancestors` / `get_subtree`），不维护冗余路径字段。

### 4.4 `audit_log`（审计日志，只追加）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT | 审计条目 id |
| `at` | TEXT | NOT NULL | 操作时间（UTC ISO） |
| `actor_id` | INTEGER | NOT NULL | 操作人用户 id（逻辑关联，无外键；用户删除后仍保留 id） |
| `actor_name` | TEXT | NOT NULL | 操作时用户名快照 |
| `action` | TEXT | NOT NULL | 动作编码（见下表） |
| `entity_type` | TEXT | NOT NULL, CHECK IN (`task`,`user`,`task_type`,`help`,`feedback`) | 实体类型（`002`、`005` 重建表以扩展） |
| `entity_id` | TEXT | NOT NULL | 实体 id（任务/用户/任务类型，含义由 `entity_type` 决定；统一存字符串，任务为统一格式 id，用户/任务类型为原整数 id 的字符串形式） |
| `entity_label` | TEXT | — | 实体标签快照：任务 `code`、用户名或任务类型 `code` |
| `changes` | TEXT | — | 字段级变更 JSON 文本：`{"字段": [旧值, 新值]}`；无字段 diff 时可为 NULL |
| `note` | TEXT | — | 备注，如归档/恢复影响数量、CLI 操作标记 |

索引：`ix_audit_entity ON audit_log(entity_type, entity_id, id)`，支持按实体倒序查询历史。

动作编码：

| 实体 | `action` | 触发 |
|---|---|---|
| `task` | `create` | 创建任务 |
| `task` | `update` | 修改任务白名单字段或移动任务（`/move` 记录 `changes={"parent_id":[旧,新]}`；仅实际变化字段） |
| `task` | `assign` | 指派负责人（`changes={"owner_id":[旧,新]}`） |
| `task` | `archive` | 整树归档（`note` 记录影响任务数） |
| `task` | `restore` | 整批恢复（`note` 记录影响任务数） |
| `user` | `user.create` | 创建用户（API 或 `init-admin`） |
| `user` | `user.update` | 修改姓名/角色 |
| `user` | `user.disable` / `user.enable` | 禁用/启用用户 |
| `user` | `user.delete` | 软删除用户（API 或 `delete-admin`） |
| `user` | `user.reset_token` | 创建/重置 Token（API 或 `reset-admin`） |
| `user` | `token.disable` / `token.enable` | 禁用/启用 Token |
| `user` | `token.delete` | 删除 Token |
| `task_type` | `task_type.create` | 新增全局任务类型（`changes={"code":[null,code],"name":[null,name]}`） |
| `task_type` | `task_type.update` | 修改全局任务类型编码或名称（`changes` 仅记录实际变化字段） |
| `task_type` | `task_type.delete` | 删除全局任务类型（`changes` 记录删除前值） |
| `help` | `help.update` | 系统管理员保存帮助文档（`changes` 记录标题变化与 `contentLength`，`note="帮助文档已更新"`） |
| `feedback` | `feedback.create` | 创建反馈留言（`changes` 记录标题/正文） |
| `feedback` | `feedback.update` | 作者修改自己的反馈留言（仅变化字段） |
| `feedback` | `feedback.close` / `feedback.reopen` | 系统管理员关闭/重新打开反馈（`changes={"status":[旧,新]}`） |
| `feedback` | `feedback.delete` | 系统管理员软删除反馈（`changes={"deleted_at":[null,时间]}`） |

### 4.5 `task_types`（全局任务类型元数据，`002_task_types.sql`）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT | 任务类型 id |
| `code` | TEXT | NOT NULL UNIQUE | 类型编码（1–4 位大写字母，服务端规范化） |
| `name` | TEXT | NOT NULL | 类型名称（1–100 字符） |
| `created_by` | INTEGER | NOT NULL | 创建人用户 id；预置种子数据为 `0`（系统） |
| `created_at` | TEXT | NOT NULL | 创建时间（UTC ISO） |

- 预置数据：迁移写入与个人台账同款 11 个类型 `DS/PO/PD/DT/PM/SP/OM/TM/CP/GA/IM`。
- 全局元数据增删改均在同一写事务内完成、自增 `meta.rev` 并写 `task_type.create/update/delete` 审计；仅 `system_admin` / `task_admin` 可管理（`can_manage_task_types`），所有已认证用户可读。
- 修改编码时若目标编码重复返回 409 `task_type_exists`，若旧编码/旧名称仍被未归档任务引用返回 409 `task_type_in_use`；仅改名称不受引用限制。
- 删除前检查未归档任务引用（`task_type` 精确等于 `code`/`name` 或旧格式 `名称(CODE)`）；仍被引用返回 409 `task_type_in_use` 与引用数，不删除；已归档任务不阻止删除。
- `tasks.task_type` 保持自由字符串不加外键，兼容历史数据；前端新增/编辑抽屉与页面设置以全局类型列表为准。

### 4.6 `help_document`（全局帮助文档，`005_help_feedback.sql`）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | INTEGER | PRIMARY KEY, CHECK (`id = 1`) | 单行全局文档 |
| `title` | TEXT | NOT NULL | 文档标题（1–200 字符，去空白非空） |
| `content` | TEXT | NOT NULL | Markdown 正文（1–200000 字符，去空白非空） |
| `updated_by` | INTEGER | NOT NULL | 最近保存人用户 id（逻辑关联，无外键） |
| `updated_at` | TEXT | NOT NULL | 最近保存时间（UTC ISO） |

- 无记录时 `GET /api/v1/help` 返回 `help: null`；保存为 upsert，同事务自增 `meta.rev` 并写 `help.update` 审计；无变化不增 `rev`/不写审计。
- 仅系统管理员可保存；正文不进入审计 `changes`（仅记录内容长度变化）。

### 4.7 `feedback`（反馈留言，`005_help_feedback.sql`）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT | 留言 id |
| `title` | TEXT | NOT NULL | 标题（1–200 字符） |
| `content` | TEXT | NOT NULL | 正文（1–5000 字符） |
| `status` | TEXT | NOT NULL DEFAULT `open`, CHECK IN (`open`,`closed`) | 处理状态 |
| `author_id` | INTEGER | NOT NULL | 作者用户 id（逻辑关联，无外键） |
| `author_name` | TEXT | NOT NULL | 提交时用户名快照 |
| `created_at` | TEXT | NOT NULL | 创建时间 |
| `updated_at` | TEXT | NOT NULL | 最近更新时间 |
| `updated_by` | INTEGER | NOT NULL | 最近更新人用户 id |
| `closed_at` | TEXT | — | 关闭时间；重新打开时清空 |
| `closed_by` | INTEGER | — | 关闭操作人用户 id；重新打开时清空 |
| `deleted_at` | TEXT | — | 软删除时间；非空表示已删除 |
| `deleted_by` | INTEGER | — | 删除操作人用户 id |

索引：

- `ix_feedback_created ON feedback(deleted_at, created_at DESC, id DESC)`：列表过滤与倒序分页。
- `ix_feedback_author ON feedback(author_id)`、`ix_feedback_status ON feedback(status)`：按作者/状态检索辅助。

数据规则：

- 所有列表查询排除 `deleted_at IS NOT NULL`；已删除留言编辑/关闭/重开/删除均返回 404 `feedback_not_found`。
- 仅作者可编辑自己的未删除留言；已关闭留言仍可编辑，状态不变；仅 `system_admin` 可关闭/重新打开/删除。
- 搜索关键字与提出人使用转义后的 LIKE；时间筛选按 `substr(created_at,1,10)` 的 UTC 日期闭区间。
- 写操作同事务自增 `meta.rev` 并写 `feedback.*` 审计；无变化与重复状态操作直接返回。

- 审计只追加：不提供修改或删除审计的 API。
- `changes` 只记录实际变化字段；无变化时任务修改/指派、Token 状态重复设置等不写审计、不增 `rev`。
- 用户更新同时修改姓名/角色与状态时，会分别写入 `user.update` 与 `user.disable`/`user.enable` 两条审计。
- 审计记录不包含 Token 明文或哈希。

## 5. 关键写事务与版本规则

所有写操作（任务创建/修改/指派/归档/恢复、用户创建/修改/删除、Token 重置/禁用/启用/删除）在 `db.write_tx`（`BEGIN IMMEDIATE`）内完成：

1. 读取服务端最新数据并做权限校验（`app/permissions.py`）与业务校验（负责人、状态、最后管理员、未归档任务等）。
2. 校验乐观锁 `base_rev`（任务相关写操作）或业务前置条件。
3. 修改业务行。
4. 调用 `db.bump_rev(conn)` 自增全局 `meta.rev`，并把新值写入被修改行的 `rev`（归档/恢复整批节点写同一新 `rev`）。
5. 写入 `audit_log`。
6. 提交；任一步异常整体回滚，业务修改、`rev` 自增与审计均不生效。

说明：

- 用户管理写操作同样自增全局 `meta.rev`，因此客户端增量同步的 `lastRev` 会推进；但 `GET /tasks?since=...` 只返回 `tasks` 表变化，用户目录需通过 `GET /users` 刷新。
- 无实际变化的写操作（如 `PATCH` 未改变任何字段、`/assign` 指派给当前负责人、`/move` 上级未变化、Token 状态已为目标值）直接返回当前 DTO，不自增 `rev`、不写审计。
- 并发修改同一任务时，先到写事务成功；后到者按 `base_rev` 判定冲突，返回 409 `rev_conflict` 并附最新任务 DTO。

## 6. 迁移机制

- 迁移脚本命名：`app/migrations/NNN_<说明>.sql`（如 `001_init.sql`），按数字前缀升序执行。
- `app/db.py` 的 `init_db()` 在应用启动（FastAPI lifespan）时执行：迁移期间临时关闭当前连接 `PRAGMA foreign_keys`（支持重建自引用表），读取 `PRAGMA user_version`，对每个版本号大于当前值的脚本，在 `BEGIN ... COMMIT` 内执行脚本并设置 `PRAGMA user_version = <版本号>`；结束后恢复 `PRAGMA foreign_keys=ON` 并执行 `PRAGMA foreign_key_check`，存在违规则报错。运行时连接仍默认启用外键。
- 已发布迁移不可修改，只能追加新脚本；新脚本必须考虑已有数据的兼容与回滚说明。
- 当前包含 `001_init.sql`（`meta`、`users`、`tasks`、`audit_log` 及索引，`user_version = 1`）、`002_task_types.sql`（新增 `task_types` 表并预置 11 个类型、重建 `audit_log` 扩展 `entity_type` 允许 `task_type`，`user_version = 2`）与 `003_recode_tasks.sql`（按前端个人台账任务ID规则一次性重算存量 `tasks.code`：根 `类型编码-NN`、子 `父任务ID-NN`，按类型/父级内 id 升序，无效类型回退 `X`；先置临时值避免唯一约束冲突；仅变更行写入新全局 `rev` 以触发前端增量同步，不改写历史审计，`user_version = 3`）与 `004_unify_task_ids.sql`（重建 `tasks` 与 `audit_log`：任务 `id`/`parent_id` 改为 `TEXT` 并按 `T-YYYYMMDD-XXXXXXXX` 生成新 ID，日期取 `created_at` 的 UTC 日期、随机码首字符 `A-Z` 后 7 位 `A-Z2-7`；父子引用经临时映射表重映射，审计任务 `entity_id` 同步重映射、其他实体转为字符串；全局 `rev` 自增一次并写入全部任务，`user_version = 4`）。

## 7. 备份、恢复与数据保留

- 备份：服务内置在线备份 API（仅系统管理员），默认每日本地时间 04:00 自动备份，也可通过 API 手工触发；使用 SQLite 在线备份 API 生成完整单文件快照，写入 `BACKUP_DIR` 下 `YYYY-MM/` 子目录，默认 `BACKUP_DIR` 为数据库同级 `backup/`。备份成功后校验完整性、计算 SHA-256 并通过操作记录可查。
- 恢复：通过管理员 API 选择备份文件恢复；先校验完整性与版本（旧版本在暂存副本迁移，高版本拒绝），自动生成 `pre_restore` 安全备份，等待在途数据库访问结束后 checkpoint WAL 并原子替换数据库文件，无需重启；恢复失败不替换活动库，替换后校验失败尝试回滚。备份操作历史写入备份根目录 `operations.jsonl`，不新增数据库表，因此不会被整库恢复覆盖。
- 备份清理：`BACKUP_RETENTION_DAYS` 默认 30，每次成功自动/手工备份后删除超过保留天数的旧备份文件并清理空月份目录，始终保留最新至少 1 份；`0` 关闭清理；`pre_restore` 安全备份不触发清理；被删备份 ID 记录在操作记录 `removedBackups`。
- 数据保留：任务归档、用户软删除、审计只追加；不提供物理删除 API。数据库与备份文件权限仅授予服务进程与授权运维；备份包含 Token 哈希，需与数据库同等保护。

## 8. 已知限制与待确认

- `last_used_at` 字段已建表但当前认证流程未更新，是否启用待确认。
- SQLite 单进程单文件，不支持多节点/多 worker；高可用与容量扩展不在 v1 范围。
- 无字段级加密与审计防篡改哈希链；依赖数据库文件权限、备份与 HTTPS 传输保护。
- 生产部署环境下的自动备份定时触发与真实数据恢复尚未实操验证；在线备份/恢复逻辑已在 pytest 临时数据库覆盖。`operations.jsonl` 仅追加，旧备份清理仅作用于备份根目录 `YYYY-MM/` 下的 `.db` 文件；跨进程并发仍受单进程单副本部署约束。
- 旧版个人台账数据不在服务端数据库范围内，后端不接触、不迁移个人数据。

## 9. 相关文档

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) — 权威设计方案（第六章、第十六章）
- [`api-design.md`](api-design.md) — API 设计
- [`architecture.md`](architecture.md) — 后端模块架构
- [`security.md`](security.md) — 后端安全设计
- [`development-guide.md`](development-guide.md) — 后端开发指南
- [`deployment-guide.md`](deployment-guide.md) — 后端部署指南（备份与恢复）
- [`../README.md`](../README.md) — 后端模块说明
