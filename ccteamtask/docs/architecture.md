# 后端模块架构（ccteamtask）

## 1. 范围与架构目标

本文档说明后端模块 `ccteamtask` 的总体架构、运行方式、模块划分与依赖、请求/写事务/同步/归档数据流、启动迁移与部署架构，是后端架构的实现依据；功能需求见 [`functional-requirements.md`](functional-requirements.md)，接口细节见 [`api-design.md`](api-design.md)，表结构见 [`database-design.md`](database-design.md)，安全设计见 [`security.md`](security.md)，权威设计方案见 [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)。

**当前状态（2026-12-29）**：M0–M3 后端代码、迁移脚本（`001`–`005`）、统一任务内部 ID（`T-YYYYMMDD-XXXXXXXX`）、全局任务类型元数据接口（查/增/改/删）、任务移动 `/tasks/{id}/move`、帮助文档与反馈留言接口、CLI、在线备份/恢复服务、离线备份上传、每日自动调度与旧备份自动清理、GitLab 业务数据迁移快照导出/校验预览/恢复（含离线快照）、归档任务彻底删除，以及 128 项 pytest 测试已落地并通过；生产反向代理/HTTPS、生产环境每日定时自动备份实操与真实 GitLab 仓库联调尚未验证；前端界面手工验收尚未执行。

架构目标：

- 作为独立后端服务，集中存储团队任务、用户与审计数据；是团队任务数据的**唯一权威数据源**，前端不直接写团队数据。
- 提供 `/api/v1` REST API 与 Access Token 认证；服务端实现三级固定角色与责任范围权限判断。
- 所有写操作在同一 SQLite 事务内完成权限校验、数据修改、全局 `rev` 自增与审计写入；支持乐观锁并发控制。
- 保持部署简单：Python + FastAPI + 标准库 `sqlite3` + uvicorn + `python-multipart`（仅备份上传表单解析），单进程单文件 SQLite（WAL），不引入 ORM、消息队列、Redis、微服务或多节点。

明确不做：多团队/多租户、自定义角色、SSO/LDAP、消息队列、Redis、微服务、多节点高可用、依赖编排系统的多副本/水平扩容架构、分发/签收/拒绝流程、物理删除、离线团队写队列等。

## 2. 总体架构

```mermaid
flowchart TB
  subgraph CLIENT["前端插件 dsh-ccteamtask（浏览器）"]
    UI["React 视图 / teamStore"]
  end

  subgraph EDGE["部署边缘（生产，待验证）"]
    RP["反向代理 / TLS 终结"]
  end

  subgraph APP["ccteamtask 后端（单进程 uvicorn）"]
    FASTAPI["FastAPI 应用<br/>CORS / 异常映射 / 路由注册"]
    ROUTES["routes/<br/>me、users、tasks、archive、audit"]
    AUTH["auth.py<br/>Bearer Token 校验 / require_system_admin"]
    MODELS["models.py<br/>Pydantic v2 请求模型"]
    SERVICES["services/<br/>task_service、user_service、audit_service"]
    PERM["permissions.py<br/>权限纯函数（唯一权威）"]
    DBLAYER["db.py<br/>sqlite3 连接 / PRAGMA / write_tx / 迁移"]
    ERRORS["errors.py<br/>ApiError"]
    CLI["cli.py<br/>init-admin / reset-admin / delete-admin"]
  end

  subgraph DATA["数据层"]
    SQLITE[("SQLite 单文件 ccteamtask/data/ccteamtask.db（WAL）<br/>meta / users / tasks / audit_log / task_types / help_document / feedback")]
  end

  UI -->|HTTPS + Authorization: Bearer| RP
  RP --> FASTAPI
  FASTAPI --> ROUTES
  ROUTES --> MODELS
  ROUTES --> AUTH
  ROUTES --> SERVICES
  AUTH --> PERM
  SERVICES --> PERM
  SERVICES --> DBLAYER
  SERVICES --> ERRORS
  CLI --> DBLAYER
  CLI --> AUTH
  DBLAYER --> SQLITE
```

- 前端通过 HTTPS（生产经反向代理终结 TLS）调用后端 `/api/v1`；本地开发可直连 `http://127.0.0.1:8000`（通过 CORS 放通）。
- 后端为单进程 uvicorn；SQLite 文件必须位于本地磁盘，禁止多 worker 指向同一 `.db`。
- CLI 直接打开同一数据库文件执行管理员引导/重置/删除；应在服务器本机执行并避免与写请求长时间并发（SQLite `busy_timeout=5000` 提供短暂等待）。

## 3. 运行与启动流程

1. 进程启动：`python -m app`（`app/__main__.py`）读取配置 `HOST`/`PORT` 并启动 uvicorn；或 `uvicorn app.main:app`。
2. 导入 `app.config` 时加载 `ccteamtask/.env`（进程环境变量优先），读取 `HOST`、`PORT`、`DB_PATH`、`CORS_ORIGINS`、`BACKUP_ENABLED`、`BACKUP_TIME`、`BACKUP_DIR`。
3. FastAPI `lifespan` 启动阶段调用 `db.init_db()`：连接 `DB_PATH`，读取 `PRAGMA user_version`，按数字前缀升序执行未应用的 `app/migrations/NNN_*.sql`，每个脚本在事务内执行并更新 `user_version`。
4. `create_app()` 注册 CORS 中间件、统一异常处理器（`ApiError`、`RequestValidationError`、Starlette HTTPException）、`/health` 与全部路由模块（`me`、`users`、`audit`、`tasks`、`task_types`、`archive`、`backups`、`migrations`、`help`、`feedback`）。
5. 每个 API 请求通过依赖 `get_db` 创建独立 `sqlite3` 连接（启用 WAL 等 PRAGMA、`check_same_thread=False`），请求结束关闭连接；路由使用同步 `def`，由 FastAPI 放入线程池执行。同步依赖进入/退出与路由可能落在不同 AnyIO 线程，连接按请求独占、顺序使用，因此关闭线程检查是安全的。
6. 当 `BACKUP_ENABLED=true` 时，`lifespan` 启动 `backup_scheduler.run()` 后台任务，按服务器本地时间每日触发自动备份；关闭应用时取消该任务。自动备份只记录到备份目录操作文件，不修改业务数据库或递增 `rev`。

## 4. 模块划分与依赖

| 模块 | 职责 | 主要依赖 |
|---|---|---|
| `app/main.py` | 创建 FastAPI 应用、CORS、异常映射、lifespan 启动迁移、注册路由、`/health` | config、db、errors、routes |
| `app/config.py` | 解析 `.env` 与环境变量：`HOST`、`PORT`、`DB_PATH`、`CORS_ORIGINS`、`BACKUP_ENABLED`、`BACKUP_TIME`、`BACKUP_DIR`（环境变量优先） | 标准库 |
| `app/maintenance.py` | 进程内数据库访问门控：`shared()` 普通访问租约、`exclusive()` 恢复维护独占租约 | 标准库 threading |
| `app/__main__.py` | `python -m app` 启动入口，按配置运行 uvicorn | config、main |
| `app/db.py` | `sqlite3` 连接与 PRAGMA、只追加迁移、`write_tx`（`BEGIN IMMEDIATE`）、`bump_rev`、`utc_now` | config、migrations |
| `app/migrations/001_init.sql` | 初始表结构与索引（`meta`、`users`、`tasks`、`audit_log`） | SQLite |
| `app/migrations/002_task_types.sql` | 全局任务类型表 `task_types`（预置 11 类）并扩展 `audit_log.entity_type` 支持 `task_type` | SQLite |
| `app/migrations/003_recode_tasks.sql` | 存量任务 `code` 按个人台账任务ID规则一次性重排（根 `类型编码-NN`、子 `父任务ID-NN`），变更行写入新 `rev` | SQLite |
| `app/migrations/004_unify_task_ids.sql` | 重建 `tasks`/`audit_log`，迁移存量任务 `id`/`parent_id` 与任务审计引用为 `T-YYYYMMDD-XXXXXXXX`，全局 `rev` 自增一次 | SQLite |
| `app/models.py` | Pydantic v2 请求模型（`extra="forbid"`、字段长度/枚举/日期/数值校验） | Pydantic |
| `app/errors.py` | `ApiError(status_code, code, message, **extra)` 统一业务错误 | — |
| `app/auth.py` | Token 生成（`cct_` + 32 字节随机数 base64url）、SHA-256 哈希、前 8 位前缀、`get_current_user`、`require_system_admin`、`require_task_type_manager`、`require_backup_admin`、短连接恢复认证 `require_backup_admin_detached`、`get_db`（持有 `maintenance.shared()` 租约） | db、maintenance、permissions、errors |
| `app/permissions.py` | 权限纯函数唯一权威实现：`own`/`under`/`is_root`、创建/修改/指派/移动任务/整树归档恢复、用户管理权限、任务类型管理权限（`system_admin`/`task_admin`）、备份恢复权限（仅 `system_admin`） | — |
| `app/routes/me.py` | `GET /api/v1/me` | auth |
| `app/routes/users.py` | `GET /api/v1/users` 与 `/api/v1/admin/users*` 用户/Token 管理 | auth、models、user_service |
| `app/routes/audit.py` | `GET /api/v1/admin/audit` 管理审计查询 | auth、user_service |
| `app/routes/tasks.py` | 任务列表/创建/修改/移动/指派/归档/恢复/历史 | auth、models、task_service |
| `app/routes/task_types.py` | 全局任务类型查询、新增、删除 | auth、models、task_type_service |
| `app/services/task_type_service.py` | 任务类型 DTO、列表、新增/删除、未归档引用保护、rev 与审计 | db、permissions、models、audit_service |
| `app/routes/archive.py` | `GET /api/v1/archive` 归档列表、`DELETE /api/v1/archive/{task_id}` 归档任务彻底删除 | auth、models、task_service |
| `app/routes/backups.py` | `/api/v1/admin/backups*` 备份列表、手工备份、离线上传、整库恢复、操作记录；上传与恢复接口使用短连接认证 | auth、models、backup_service、backup_scheduler |
| `app/routes/help.py` | `GET /api/v1/help` 全局帮助文档查询、`PATCH /api/v1/admin/help` 系统管理员保存 | auth、models、help_service |
| `app/routes/feedback.py` | `GET/POST /api/v1/feedback`、`PATCH /api/v1/feedback/{id}`、`POST /api/v1/feedback/{id}/close|reopen`、`DELETE /api/v1/feedback/{id}` | auth、models、feedback_service |
| `app/services/help_service.py` | 帮助文档 DTO、读取、upsert 保存、无变化跳过、rev 与审计 | db、permissions、models、audit_service |
| `app/services/feedback_service.py` | 反馈 DTO、分页/条件检索（LIKE 转义）、创建、作者编辑、管理员关闭/重开/软删除、rev 与审计 | db、permissions、models、audit_service |
| `app/services/backup_service.py` | SQLite 在线备份、备份文件列表与校验、暂存迁移、安全恢复与操作记录 `operations.jsonl`；向迁移恢复提供 `create_safety_backup`/`append_operation` 与操作互斥锁 | config、db、maintenance、errors |
| `app/routes/migrations.py` | `/api/v1/admin/migrations/export`、`preview`、`restore`：管理员导出业务快照、校验预览与恢复；恢复接口使用短连接认证 | auth、models、migration_service |
| `app/services/migration_service.py` | 团队业务快照导出（排除 Token 凭据）、结构/校验和/引用校验、恢复计划预览、完全覆盖/合并/选择覆盖执行（用户同名保留 Token、任务归档墓碑、新全局 rev、审计映射）、安全备份与操作记录 | backup_service、db、maintenance、task_ids |
| `app/backup_scheduler.py` | 每日自动备份调度与下一次执行时间计算 | config、backup_service |
| `app/services/task_service.py` | 任务 DTO、祖先链/子树递归 CTE、创建/修改/移动/指派/归档/恢复/彻底删除、同步查询、历史、归档列表过滤 | db、permissions、models、audit_service、user_service |
| `app/services/user_service.py` | 用户 DTO、列表、创建/修改/删除、Token 重置/禁用/启用/删除、负责人校验、管理审计查询 | auth、db、permissions、errors、audit_service |
| `app/services/audit_service.py` | 审计写入与 DTO 转换（`changes` JSON 序列化/反序列化） | db |
| `app/cli.py` | `init-admin` / `reset-admin` / `delete-admin`，Token 明文仅打印一次 | auth、db、audit_service |
| `tests/` | pytest 单元与集成测试（认证、权限、任务、指派、移动、审计、归档、冲突/回滚、配置、HTTP 冒烟） | FastAPI TestClient、httpx |

依赖原则：

- 权限判断只在 `permissions.py` 实现；路由/服务层调用它，不在其他模块重复实现权限规则。
- 写事务只在 `db.write_tx` 内执行；服务层负责业务校验、权限校验、数据修改、`rev` 与审计写入。
- 路由层只做参数解析、依赖注入与调用服务，不直接拼 SQL。
- `models.py` 只做请求校验；响应 DTO 由服务层转换（任务/用户/审计 DTO 函数）。

## 5. 请求生命周期与写事务

### 5.1 读请求（认证接口）

```text
HTTP 请求
  → CORS 中间件
  → FastAPI 路由（同步 def，线程池）
  → get_db 创建 sqlite3 连接（WAL/busy_timeout/foreign_keys，check_same_thread=False）
  → get_current_user 解析 Bearer Token → SHA-256 查询 users（active + token_status=active）
  → 服务层读取（tasks/audit/users）
  → 返回 camelCase DTO
  → 请求结束关闭连接
```

- 读请求不使用写事务；读取服务端最新数据用于权限判断与响应。
- `GET /tasks?since=` 直接读取 `meta.rev` 与 `tasks`；`GET /tasks/{id}/history` 读取 `audit_log` 倒序；`GET /archive` 读取已归档任务并按恢复权限过滤；`DELETE /archive/{id}` 在同一写事务内校验并物理删除归档目标任务及其全部已归档后代。

### 5.2 写请求（事务与一致性）

```text
HTTP 写请求
  → 认证（401）/权限依赖（403）
  → Pydantic 请求校验（422）
  → 服务层进入 db.write_tx(conn)（BEGIN IMMEDIATE）
      1. 读取最新任务/用户与祖先链（递归 CTE）
      2. permissions 权限校验（403）
      3. 业务校验：负责人有效性（422）、父任务状态（404/409）、
         最后管理员/未归档任务（409）、任务状态（409）等
      4. 乐观锁校验：任务 rev == base_rev（409 rev_conflict + task）
      5. 修改业务行（任务/用户/Token）
      6. db.bump_rev(conn)：meta.rev += 1，取新值写入行 rev
      7. audit_service.write_audit：追加 audit_log（字段级 diff/note）
    → COMMIT（任一步异常整体 ROLLBACK）
  → 服务层重新读取行并返回 DTO
```

- 任务修改/指派/移动额外使用 `WHERE id=? AND rev=?` 更新并检查 `rowcount=1`，防止校验后被并发覆盖。
- 无实际变化的写操作提前返回，不进入 `bump_rev`/审计写入。
- 用户管理写操作同样自增全局 `meta.rev` 并写审计；归档/恢复整批节点共享同一新 `rev`。
- 事务内不执行网络请求、文件 IO 或长时间操作；SQLite 写锁通过 `BEGIN IMMEDIATE` + `busy_timeout=5000` 串行化。

## 6. 关键业务流程

### 6.1 任务树与编号

- `code`（任务ID）由前端按个人台账规则生成并随 `POST /tasks` 提交（根任务 `类型编码-两位序号`，子任务 `父任务ID-两位序号`，同组取最小可用序号）；服务端不再生成编号，只校验去空白非空与全局唯一（重复返回 409 `task_code_exists`）；创建后支持通过 `PATCH /tasks/:id` 修改任务ID（`TaskPatch.code`，同样校验去空白非空、≤100 字符与全局唯一，含已归档任务），不级联改名子任务。
- `meta.root_seq` 与 `tasks.child_seq` 保留在既有表结构中以兼容存量数据，新任务创建不再读写；存量旧格式 `code` 保持不变，但可通过任务编辑修改。
- 祖先链查询 `get_ancestors` 使用 `WITH RECURSIVE`（`UNION` 去重防环），返回任务自身之外的全部祖先；子树查询 `get_subtree` 使用 `WITH RECURSIVE` 收集目标及全部后代。
- 权限判断所需的 `own`/`under`/`isRoot` 由服务层从数据库最新数据构造后传入 `permissions.py` 纯函数。

### 6.2 认证与 Token

- Token 生成：`cct_` + `secrets.token_urlsafe(32)`（32 字节密码学安全随机数 base64url 无 padding）；入库只存 SHA-256 十六进制 `token_hash` 与前 8 位 `token_prefix`。
- 认证依赖 `get_current_user`：要求 `Authorization: Bearer <token>`，按 `token_hash` 查询 `users` 且 `status='active' AND token_status='active'`；否则 401 `unauthorized`。
- 用户管理依赖 `require_system_admin`：在 `get_current_user` 基础上调用 `permissions.can_manage_users`，非系统管理员返回 403 `forbidden`。
- Token 明文仅在创建用户、重置 Token 的 HTTP 响应与 CLI `init-admin`/`reset-admin` 输出中出现一次；审计与日志不写明文或哈希。

### 6.3 同步与乐观锁

- 客户端登录后调用 `GET /tasks?since=0` 拉取未归档全量任务与当前 `meta.rev`；之后以 `since=lastRev` 拉取 `rev > lastRev` 的变更（含已归档墓碑）。
- 客户端写操作携带读取到的任务 `rev` 作为 `base_rev`；服务端校验不一致返回 409 `rev_conflict` 并在顶层附最新任务 DTO，客户端刷新缓存并保留草稿重提。
- 归档/恢复整批节点写同一新 `rev`，因此一次增量查询即可拿到整批变更；归档任务以 `deletedAt` 非空墓碑返回，客户端据此移除缓存。

### 6.4 归档与恢复

- 归档：收集目标及所有未归档后代 → 整树权限检查（任一不满足整体 403）→ 目标 `base_rev` 校验 → 生成 UUID `delete_batch` → 所有节点写同一 `deleted_at/deleted_by/delete_batch/rev/updated_by/updated_at` → 写一条 `archive` 审计（note 记录数量）。
- 恢复：定位任务及所属 `delete_batch` 全部节点 → 整批恢复权限检查 → 父任务仍归档则 409 `parent_deleted` → 目标 `base_rev` 校验 → 整批清空删除字段并写同一新 `rev` → 写一条 `restore` 审计。
- 归档列表按 `deleted_at DESC, id DESC` 返回；非系统管理员按所属批次整批恢复权限过滤。
- 彻底删除：仅目标已归档时允许 → 收集目标本身及其全部已归档后代（不按 `delete_batch` 扩大范围；删除子任务不影响父/兄弟，删除父任务连同其下子任务） → 复用 `can_restore_subtree` 子树权限校验 → 目标 `base_rev` 校验 → 自增全局 `rev` → 按后代优先顺序 `DELETE FROM tasks` → 写一条 `purge` 审计（审计保留，任务行删除后历史接口返回 404）。

### 6.5 用户与管理员 CLI

- 管理员 API：创建用户（同时生成 Token）、修改姓名/角色/状态、软删除、重置/禁用/启用/删除 Token；所有操作同事务完成校验、修改、`rev` 与审计。
- 保护规则：不得降级/禁用/删除最后一个启用状态的系统管理员；不得删除仍负责未归档任务的用户；不得将仍负责未归档任务的用户设为系统管理员。
- CLI：`init-admin`（已有非删除系统管理员时拒绝）、`reset-admin`（重置启用管理员 Token）、`delete-admin`（软删除管理员并清空 Token，保留任务与审计，供重建）；均直接操作数据库并写审计。

### 6.6 在线备份与恢复

- **备份**：`backup_service` 通过两个独立 `sqlite3` 连接调用 `source.backup(destination)` 生成临时 `.db` 文件，执行 `integrity_check`、计算 SHA-256，原子重命名到 `<BACKUP_DIR>/YYYY-MM/`；成功后追加操作记录。
- **离线上传**：`POST /admin/backups/upload` 接收 `multipart/form-data` 的 `file` 字段（`UploadFile`）并分块写入备份目录隐藏临时文件（上限 512 MB），复用 `_validate_source` 校验完整性/版本/核心表后计算 SHA-256、设置 `0o600`、原子重命名为 `upload-YYYYMMDD-HHMMSS.db`；成功记 `type=backup, trigger=upload` 操作，失败清理临时文件并记失败操作；上传不持有数据库连接。
- **操作记录**：备份根目录 `operations.jsonl` 逐行追加 JSON，含备份/恢复详细字段；不写业务库，因此整库恢复不会覆盖历史。读取忽略损坏尾部行。
- **恢复**：恢复接口使用 `require_backup_admin_detached` 短连接认证，连接关闭后进入 `maintenance.exclusive()` 并获取操作锁；期间普通请求在 `get_db` 的 `maintenance.shared()` 等待。先校验备份并复制到数据库同目录暂存文件、在暂存文件上迁移到当前版本并确保单文件完整，再生成 `pre_restore` 安全备份，随后对活动库执行 WAL checkpoint、原子替换文件并校验；失败不替换活动库，替换后校验失败尝试用安全备份回滚。
- **自动调度与清理**：单进程 `asyncio` 后台任务每日按本地 `BACKUP_TIME` 触发 `run_auto_backup`；不补跑错过时段。每次成功自动/手工备份后按 `BACKUP_RETENTION_DAYS`（默认 30，0 关闭）清理超期 `YYYY-MM/*.db`，保持最新至少 1 份并移除空月份目录，删除的 ID 写入备份操作 `removedBackups`；`pre_restore` 安全备份不触发清理。跨进程并发仍受既定单进程单副本约束。

### 6.7 GitLab 业务数据迁移（浏览器端 GitLab + 服务端快照）

- **架构边界**：GitLab API 由管理员浏览器直连（`gitlabMigration.ts`），后端不集成 GitLab、不保存 GitLab Token；后端只通过 `GET /admin/migrations/export` 生成快照、`POST /admin/migrations/preview` 校验预览、`POST /admin/migrations/restore` 应用恢复。
- **快照**：`ccteamtask-team-snapshot` v1，包含 `meta`、`users`（仅资料，无 Token 凭据）、`taskTypes`、`tasks`、`auditLogs` 与规范 JSON 的 SHA-256 校验和（数值规范化：整数值浮点数与整数等价，避免浏览器 JSON 往返将 `5.0` 变为 `5` 导致校验和漂移；校验同时兼容旧版按原始浮点计算的校验和）；导出在只读事务内完成。
- **恢复计划**：先校验结构、校验和、引用与至少一名启用系统管理员；按用户名映射用户（同名保留 Token、新用户无 Token、覆盖模式快照外用户软删除清 Token），按任务 `code` 映射任务并重建父子关系，按编码 upsert 任务类型；覆盖模式快照外未归档任务写为归档墓碑。选择覆盖仅恢复任务/类型时不存在的引用用户直接 422 拒绝。
- **版本与同步**：有实际写入时单次自增 `meta.rev`，所有写入/更新/归档任务统一写入新 rev，保障客户端增量同步感知恢复与删除；`root_seq` 取本机与快照最大值。恢复与整库恢复共用独占维护门控和备份操作锁，先自动生成 `pre_restore` 安全备份，再在单事务内应用并执行 `PRAGMA foreign_key_check`；操作写入 `operations.jsonl` 类型 `migration_restore`，带 `commit_id` 时 `trigger=gitlab`，缺省（离线快照）时 `trigger=upload`。
- **离线快照**：前端可读取本地导出的迁移快照 JSON（裸快照或 `{"snapshot": 快照}`），经现有 `preview`/`restore` 接口提交，无需连接 GitLab；快照校验、恢复计划、安全备份与操作记录逻辑与 GitLab 快照一致。
- **模式**：完全覆盖（全部域替换）、合并导入（已存在跳过、缺失新增、审计按指纹去重追加、不删除本机）、选择覆盖（按 `users`/`tasks`/`audit` 数据域勾选，任务域包含任务类型）。

### 6.8 帮助与反馈

- **帮助文档**：`help_document` 单行表（`id=1`）保存全局文档；`GET /api/v1/help` 返回 `{"help": ... | null}`；`PATCH /api/v1/admin/help` 仅 `system_admin`，同事务完成权限校验、upsert、`rev` 自增与 `help.update` 审计（仅记录标题变化与内容长度变化，不保存整篇 Markdown）；无变化不写审计/不增 `rev`。
- **反馈留言**：`feedback` 表保存标题、正文、`open/closed` 状态、作者 id/姓名快照、时间与软删除字段；`GET /api/v1/feedback` 支持分页、关键字/提出人/UTC 日期范围/状态筛选并按 `created_at DESC, id DESC` 排序，LIKE 模式转义 `%`/`_`/`\`；作者可 `PATCH` 自己的未删除留言（已关闭仍可修改正文/标题，状态不变）；仅 `system_admin` 可关闭、重新打开、软删除；所有写操作同事务完成权限、修改、`rev` 与审计；无变化/重复状态操作直接返回。
- **迁移与范围**：`005_help_feedback.sql` 建表、索引并重建 `audit_log` 扩展实体类型 `help`/`feedback`；帮助/反馈不进入 GitLab 迁移快照，整库备份自动包含。

## 7. 存储与部署架构

- SQLite 单文件（默认 `ccteamtask/data/ccteamtask.db`，WAL），`meta`/`users`/`tasks`/`audit_log`/`task_types`/`help_document`/`feedback` 七表；表结构与索引见 [`database-design.md`](database-design.md)。
- 迁移：`app/migrations/NNN_*.sql` 只追加，启动自动执行，`PRAGMA user_version` 记录版本。
- 部署：单进程单副本 uvicorn；支持本地（Linux/Windows）、Docker、Kubernetes 三种部署载体；生产由反向代理或 Ingress 终结 TLS 并转发 `Authorization` 头；数据库位于本地磁盘或 `ReadWriteOnce` 持久卷；默认备份目录位于数据库同级的 `backup/`（同一持久卷），也可用 `BACKUP_DIR` 指向授权备份目录；在线备份恢复 API 与自动调度见 6.6（部署详见 [`deployment-guide.md`](deployment-guide.md)，决策见 [`decisions/0001-deployment-offline-release.md`](decisions/0001-deployment-offline-release.md)）。
- 不引入依赖编排系统的多副本/水平扩容架构、Redis、消息队列、微服务、多节点高可用；Docker/K8s 仅作单进程单副本部署载体，不得多副本共享同一 SQLite 文件；无独立前端服务或中转服务。

## 8. 架构约束

- 路由使用同步 `def`，SQLite 使用同步 `sqlite3`；不改为 `async def` 或 `aiosqlite`。
- 权限判断只在 `app/permissions.py` 实现；写操作必须在同一事务内完成权限校验、数据修改、`rev` 自增与审计写入。
- 未归档任务不物理删除，已归档任务仅允许在归档页按其已归档子树彻底删除并写审计；用户软删除；审计只追加；不提供修改/删除审计的 API。
- 请求字段 snake_case、响应 DTO camelCase；错误统一 `{error:{code,message}}`。
- 新增写接口或任务字段必须同步更新模型、迁移、白名单、DTO、审计、测试与文档（[`api-design.md`](api-design.md)、[`database-design.md`](database-design.md)）。

## 9. 相关文档

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) — 权威设计方案
- [`functional-requirements.md`](functional-requirements.md) — 后端功能需求
- [`api-design.md`](api-design.md) — API 设计
- [`database-design.md`](database-design.md) — 数据库设计
- [`security.md`](security.md) — 后端安全设计
- [`design-overview.md`](design-overview.md) — 后端模块设计概览
- [`development-guide.md`](development-guide.md) — 后端开发指南
- [`test-plan.md`](test-plan.md) — 后端测试计划
- [`deployment-guide.md`](deployment-guide.md) — 后端部署指南（离线打包与本地/Docker/K8s 部署）
- [`decisions/README.md`](decisions/README.md) — 后端模块技术决策记录索引（`0001`–`0004`）
- [`decisions/0001-deployment-offline-release.md`](decisions/0001-deployment-offline-release.md) — 部署载体与离线生产发布决策
- [`decisions/0002-online-backup-restore.md`](decisions/0002-online-backup-restore.md) — 在线备份/恢复与自动备份运维模型
- [`decisions/0003-global-task-types.md`](decisions/0003-global-task-types.md) — 团队任务类型全局元数据
- [`decisions/0004-client-generated-task-code.md`](decisions/0004-client-generated-task-code.md) — 展示用任务编号由客户端生成
- [`../README.md`](../README.md) — 后端模块说明
- [`../../dsh-ccteamtask/docs/architecture.md`](../../dsh-ccteamtask/docs/architecture.md) — 前端模块架构
