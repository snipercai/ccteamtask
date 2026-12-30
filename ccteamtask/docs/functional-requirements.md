# 后端功能需求（ccteamtask，v1）

## 1. 文档范围与状态

本文档描述团队任务台账后端服务 `ccteamtask` 的功能需求、使用方式、数据边界与验收要点，作为后端开发、测试与交付的需求依据。接口细节见 [`api-design.md`](api-design.md)，数据库结构见 [`database-design.md`](database-design.md)，架构见 [`architecture.md`](architecture.md)，安全设计见 [`security.md`](security.md)，权威设计方案见 [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)。

**当前状态（2026-12-29）**：M0–M3 后端功能、任务移动、帮助文档与反馈留言已实现；`pytest -q` 128 项通过（含真实 uvicorn HTTP/CORS 冒烟、统一任务 ID 迁移、任务移动、备份恢复与离线上传、GitLab 数据迁移与离线快照、归档任务彻底删除、SQLite 连接跨线程使用回归与帮助/反馈测试）；在线备份/恢复 API、离线备份上传、旧备份自动清理及 GitLab 业务数据迁移快照导出/校验/恢复已实现并由 pytest 覆盖；生产环境定时自动备份实操、真实 GitLab 仓库联调、生产反向代理/HTTPS 尚未验证；前端界面手工验收尚未执行（见前端 [`test-plan.md`](../../dsh-ccteamtask/docs/test-plan.md)）。

| 分类 | 状态 |
|---|---|
| 健康检查、配置加载、SQLite 迁移与 WAL | 已实现，pytest/冒烟通过 |
| Access Token 认证、Token 生命周期、管理员引导 CLI | 已实现，pytest 通过 |
| 三级角色与责任范围权限、负责人校验 | 已实现，pytest 通过 |
| 团队任务 CRUD、树形编号、指派、乐观锁 | 已实现，pytest 通过 |
| 整树归档/恢复、归档任务彻底删除、历史、审计与字段级 diff | 已实现，pytest 通过 |
| 用户管理、Token 管理、管理审计 API | 已实现，pytest 通过 |
| 全局帮助文档、反馈留言分页检索与管理员管理 | 已实现，pytest 通过 |
| 数据库在线备份、恢复、操作记录、离线备份上传与自动备份调度 | 已实现，pytest 通过（自动调度到点实操待部署环境验证） |
| 真实双线程并发、归档期间并发修改 | 部分/未执行（见测试计划） |
| 生产 HTTPS/反向代理、生产部署实操 | 未执行 |

## 2. 用户与角色

- 系统角色固定三级，不可自定义：
  - `system_admin`（系统管理员）：管理用户与 Token、管理任意任务、查看与执行数据库备份/恢复。
  - `task_admin`（任务管理员）：新建根任务；管理根任务本身及责任范围内任务。
  - `task_owner`（任务负责人）：在责任范围内创建子任务、修改/指派任务。
- 系统管理员不得被指派为任务负责人；负责人必须是启用状态的非系统管理员用户。
- 所有已认证用户均可查看团队任务、任务历史与归档列表（归档列表按恢复权限过滤）。
- 操作者身份只来自 Access Token；请求体中的用户字段（如 `created_by`、`actor_id`）不被接受。

## 3. 功能总览

- **服务与配置**：FastAPI 应用、健康检查、`.env`/环境变量配置、CORS、统一错误体、SQLite 迁移。
- **认证与 Token**：Bearer Access Token 校验、Token 生成/哈希/前缀、创建/重置/禁用/启用/删除。
- **用户管理**：用户列表（含可指派候选）、创建、修改姓名/角色/状态、软删除、保护规则。
- **任务管理**：任务树、服务端 `code`、创建/修改/指派、乐观锁、归档/恢复、历史与增量同步。
- **审计**：任务、用户、任务类型、帮助与反馈操作审计、字段级 diff、只追加、管理审计查询。
- **帮助与反馈**：单个全局帮助文档（系统管理员维护，其他用户查看）；反馈留言提交、分页检索、作者编辑与系统管理员关闭/重新打开/软删除。
- **管理员引导**：CLI `init-admin` / `reset-admin` / `delete-admin`。
- **运维**：配置、部署、在线备份与恢复 API、自动备份调度、升级回滚（见部署指南）。

## 4. 服务与配置需求

- 提供 `GET /health`（无需认证）返回 `{"status":"ok"}`。
- 启动时自动执行未应用的数据库迁移（`PRAGMA user_version`，只追加）。
- 配置从 `ccteamtask/.env` 读取，进程环境变量优先：
  - `HOST` 默认 `127.0.0.1`
  - `PORT` 默认 `8000`
  - `DB_PATH` 默认 `ccteamtask/data/ccteamtask.db`（相对代码目录，自动创建 `data/`）
  - `CORS_ORIGINS` 默认 `*`（可配置逗号分隔白名单）
  - `BACKUP_ENABLED` 默认 `true`（自动备份开关）
  - `BACKUP_TIME` 默认 `04:00`（服务器本地时间，格式 `HH:MM`）
  - `BACKUP_DIR` 默认数据库文件同级的 `backup/`（备份按月写入 `YYYY-MM/` 子目录）
  - `BACKUP_RETENTION_DAYS` 默认 `30`（超过天数的旧备份在成功自动/手工备份后清理；`0` 表示关闭清理）
- 数据库连接启用 WAL、`synchronous=NORMAL`、`busy_timeout=5000`、`foreign_keys=ON`。
- 单进程运行；不得多 worker 指向同一数据库文件；数据库必须位于本地磁盘。
- 统一错误体 `{"error":{"code","message"}}`；请求校验失败返回 422；未匹配路由返回 404。
- 路由使用同步 `def` 与同步 `sqlite3`，不使用 `async def`/`aiosqlite`；不引入 ORM。

## 5. 认证与 Token 需求

- Token 格式：`cct_` + 32 字节密码学安全随机数 base64url；服务端只保存 SHA-256 哈希与前 8 位前缀。
- Token 明文仅在创建用户、重置 Token 的响应与 CLI `init-admin`/`reset-admin` 输出中出现一次；数据库、审计、日志、错误不出现明文或哈希。
- 除 `/health` 外所有 `/api/v1` 接口要求 `Authorization: Bearer <token>`；缺失或无效返回 401。
- 仅当用户 `status='active'` 且 Token `token_status='active'` 时认证通过；用户禁用/删除、Token 禁用/删除/重置后旧 Token 立即失效。
- 用户管理、Token 管理、管理审计接口仅 `system_admin` 可访问，其他角色返回 403。
- Token 管理支持重置、禁用、启用、删除；对无 Token 用户启用/禁用返回 409 `no_token`；重复设置同一状态不产生变更/审计。

## 6. 用户管理需求

- 用户列表：支持 `assignable=true` 仅返回启用且非系统管理员用户；默认返回全部用户（含禁用/软删除）；仅系统管理员响应中包含 Token 状态字段。
- 创建用户：必填 `name`、`role`；用户名在未删除用户中唯一（重复 409 `name_taken`）；创建同时生成 active Token，返回用户 DTO 与一次性明文 Token。
- 修改用户：可改 `name`、`role`、`status`（`active`/`disabled`）；显式 `null` 返回 422；无变化不增 `rev`、不写审计；姓名/角色变更与状态变更分别写审计（`user.update`、`user.disable`/`user.enable`）。
- 删除用户：软删除（`status='deleted'`），同时清空 Token；保留其历史任务与审计。
- 保护规则：
  - 不得降级、禁用或删除最后一个启用状态的系统管理员（409 `last_admin`）。
  - 不得删除仍负责未归档任务的用户（409 `user_owns_tasks`）。
  - 不得将仍负责未归档任务的用户设为系统管理员（409 `user_owns_tasks`）。
- 管理员 CLI：
  - `init-admin --name <名字>`：仅在不存在未删除系统管理员时创建首个系统管理员并输出一次性 Token；已存在则拒绝。
  - `reset-admin --name <名字>`：重置启用系统管理员 Token，旧 Token 失效，输出一次性 Token。
  - `delete-admin --name <名字>`：软删除系统管理员并清空 Token，保留任务与审计，之后可重新 `init-admin`。

## 7. 团队任务需求

### 7.1 任务模型与编号

- 内部任务标识 `id` / `parent_id` 统一为 `T-YYYYMMDD-XXXXXXXX`（首字符 `A-Z`，后 7 位 `A-Z2-7` 随机码），由服务端生成、不可变且全局唯一；创建请求不接受客户端指定 `id`。存量团队任务及审计任务引用由 `004_unify_task_ids.sql` 一次性迁移，迁移后 `parent_id` 指向新 `id`。展示用 `code` 规则与可编辑性不变。
- 任务字段：名称、任务类型、任务标签、状态（`待启动`/`进行中`/`已完成`/`暂停`/`取消`，创建默认 `待启动`）、计划日期、实际日期、工时（≥0）、协作人、进展说明、风险与下一步、交付物、负责人、创建/更新/归档审计字段、`rev`。
- `code`（任务ID）由前端生成并随创建请求提交，创建后可在团队台账行内编辑或任务编辑抽屉中通过 `PATCH /tasks/:id` 修改：复刻个人台账任务ID规则，根任务为 `任务类型编码-两位序号`（如 `SP-01`），子任务为 `<父任务ID>-两位序号`（如 `SP-01-01`），同组取最小可用序号；创建与修改均校验必填、去空白非空、≤100 字符且全局唯一，重复返回 409 `task_code_exists`（修改时与其他任务含已归档任务冲突同样拒绝）；修改任务ID不级联修改其子任务ID。存量旧格式 `code` 可通过修改功能更新，旧 `root_seq`/`child_seq` 不再参与新任务生成。
- 任务树通过 `parent_id` 表达；上级变更只能通过专用移动接口 `POST /tasks/{id}/move`（见 7.3）；祖先链与子树使用数据库递归 CTE 实时计算；不引入冗余路径字段。
- 不引入 `remark`、`sign_*`、`pendingOwnerId` 等已排除/不存在字段；不提供签收/拒绝流程。

### 7.2 创建任务

- 根任务：`system_admin`、`task_admin` 可创建；`task_owner` 返回 403。
- 子任务：`system_admin` 可在任意父任务下创建；`task_admin`/`task_owner` 需对父任务满足 `own(父) ∨ under(父)`；父任务不存在 404 `parent_not_found`；父任务已归档 409 `parent_archived`。
- 负责人：`owner_id` 未指定时默认当前操作者；必须是启用状态非系统管理员用户，否则 422 `invalid_owner`（系统管理员创建任务需显式指定负责人）。
- 创建成功返回 201 任务 DTO，自增全局 `rev` 并写 `create` 审计。

### 7.3 修改与指派

- 修改任务仅允许白名单业务字段（`code`、`name`、`task_type`、`task_tag`、`status`、`planned_date`、`actual_date`、`workload`、`co_owners`、`progress`、`risk_next`、`deliverable`）与必填 `base_rev`；`code` 去空白非空、≤100 字符且与其他任务（含已归档）全局唯一，重复返回 409 `task_code_exists`；未知字段（含 `owner_id`、`id`、`parent_id`、`deleted_*`、`rev`）返回 422。
- **全局任务类型元数据**：新增 `task_types` 表（`002_task_types.sql`）并预置 11 个类型（DS/PO/PD/DT/PM/SP/OM/TM/CP/GA/IM）；`GET /api/v1/task-types` 所有已认证用户可读；`POST /api/v1/task-types`、`PATCH /api/v1/task-types/{code}` 与 `DELETE /api/v1/task-types/{code}` 仅系统管理员/任务管理员可操作（`can_manage_task_types`）；编码 1–4 位字母（规范化大写）唯一，编码重复 409 `task_type_exists`；修改支持改名称与/或编码（至少提供一个字段，禁止 null，无变化不写审计）；修改编码时若旧类型仍被未归档任务引用返回 409 `task_type_in_use` 及引用数，仅改名称允许；删除前检查未归档任务引用（精确 code/name 或旧格式 名称(CODE)），仍被引用返回 409 `task_type_in_use` 及引用数，已归档任务不阻止删除/改码；增删改在同一事务内自增全局 `rev` 并写 `task_type.create`/`task_type.update`/`task_type.delete` 审计；任务的 `task_type` 保持自由字符串兼容历史数据。
- 修改权限：`system_admin` 任意未归档任务；`task_admin` 需根任务或 `own(t) ∨ under(t)`；`task_owner` 需 `own(t) ∨ under(t)`。
- 只更新并审计实际变化字段；无变化直接返回当前 DTO，不增 `rev`、不写审计。
- 指派通过 `POST /tasks/{id}/assign`（`base_rev`、`owner_id`）：权限同修改；负责人必须有效（422 `invalid_owner`）；指派给当前负责人无变化；成功写 `assign` 审计 `{"owner_id":[旧,新]}`。
- 移动通过 `POST /tasks/{id}/move`（`base_rev`、`parent_id`，`parent_id=null` 移到根）：需可修改目标任务且对新上级满足 `can_create_child`（移到根需 `can_create_root`，因此 `task_owner` 不可移到根），否则 403 `forbidden`；新上级不存在 404 `parent_not_found`、已归档 409 `parent_archived`、为自身或后代 409 `invalid_parent`；已归档目标任务 404 `task_not_found`；与当前上级相同无变化；成功仅更新目标任务 `parent_id`（整棵子树随根节点移动）、自增 `rev` 并写 `update` 审计 `{"parent_id":[旧,新]}`；不自动修改 `code`，不级联子任务 `code`。
- 已归档任务除恢复、历史、归档列表外视为不存在（404 `task_not_found`）。
- 乐观锁：`base_rev` 与当前任务 `rev` 不一致返回 409 `rev_conflict` 并附最新任务 DTO；客户端刷新缓存并保留草稿重提，不自动合并。

### 7.4 归档与恢复

- 归档为软删除：整棵未归档子树共享同一 UUID `delete_batch`、同一 `deleted_at`、同一新 `rev`；写一条 `archive` 审计（note 记录任务数量）；归档阶段不物理删除。
- 归档权限：`system_admin` 任意；`task_admin` 对根目标任务直接允许，否则整树每个节点需 `can_modify`；`task_owner` 整树每个节点需 `can_modify`；任一节点不满足整体 403，无部分归档。
- 归档操作要求目标 `base_rev` 匹配，否则 409 `rev_conflict`。
- 恢复按 `delete_batch` 整批恢复；权限同归档；任务未归档返回 409 `task_not_deleted`；父任务仍归档返回 409 `parent_deleted`；目标 `base_rev` 不匹配返回 409 `rev_conflict`；写一条 `restore` 审计。
- 归档列表返回已归档任务（按归档时间倒序），系统管理员可见全部，其他用户按整批恢复权限过滤。
- 彻底删除（`DELETE /api/v1/archive/{id}`，`base_rev` 必填）：仅允许删除已归档任务，任务未归档返回 409 `task_not_deleted`；不存在的任务返回 404 `task_not_found`；权限复用恢复权限（待删子树任一节点不满足整体 403）；仅物理删除目标本身及其全部已归档后代（后代优先删除以避开自引用外键），删除子任务不影响其父任务与兄弟任务，删除父任务连同其下全部子任务一并删除；自增全局 `rev` 并写一条 `purge` 审计（`note` 记录数量，审计本身保留）；返回 `{taskId, code, purgedCount}`；删除后释放该任务 `code` 唯一占用。
- 历史查询对已归档任务仍可用；彻底删除后任务行不存在，历史接口返回 404（审计仍保留在 `audit_log`）。

### 7.5 同步查询

- `GET /tasks?since=0` 返回未归档全量任务与当前 `meta.rev`。
- `GET /tasks?since=<lastRev>` 返回 `rev > lastRev` 的任务（含已归档墓碑），按 `id` 升序；响应 `rev` 为当前全局 `meta.rev`。
- 任意已认证用户可拉取全量团队任务；不做按用户过滤。
- 不提供实时推送（WebSocket/SSE）；客户端通过定时与聚焦增量拉取。

### 7.6 帮助与反馈

- **帮助文档**：全局唯一文档，`GET /api/v1/help` 对所有已认证用户返回 `{"help": HelpDto | null}`；`PATCH /api/v1/admin/help` 仅系统管理员可保存（标题 1–200 字符、正文 1–200000 字符，去空白后非空），无文档时创建、有文档时整体更新；标题与正文均无变化时不增 `rev`、不写审计；更新写 `help.update` 审计（记录标题变化与内容长度变化，不重复保存整篇 Markdown）。
- **反馈留言**：所有已认证用户可创建（标题 1–200、正文 1–5000 字符）、查看全部未删除留言、按 `page`/`page_size` 分页（默认 1/10，`page_size` 上限 100）；支持 `keyword`（标题/正文模糊）、`author`（提出人姓名快照模糊）、`date_from`/`date_to`（UTC 日期闭区间）、`status`（`open`/`closed`）检索，按 `created_at DESC, id DESC` 排序；LIKE 特殊字符按字面匹配。
- **编辑与管理**：作者只能修改自己的留言（已关闭仍可修改，状态不变）；仅系统管理员可关闭、重新打开、软删除留言；删除后列表隐藏且后续编辑/管理返回 404 `feedback_not_found`；重复关闭/重开与无变化编辑不增 `rev`、不写审计；所有写操作同事务完成权限、修改、`rev` 自增与审计（`feedback.create/update/close/reopen/delete`）。
- **数据范围**：`author_name` 保存提交时姓名快照；帮助/反馈不进入 GitLab 业务迁移快照，整库 SQLite 备份自动包含新表。
- **展示规则**：工作台所有位置展示系统管理员姓名时统一使用“系统管理员”代称，不显示具体用户名；后端对审计操作人、任务历史、帮助更新人、反馈提出人、备份/迁移操作人与快照创建人按当前角色脱敏，前端对顶部用户信息、当前管理员/用户、用户列表、任务负责人/历史、归档与分配等位置统一处理；用户管理编辑系统管理员姓名时输入框不回显原名，留空表示不修改。

## 8. 审计需求

- 审计只追加，不提供修改/删除 API。
- 记录字段：时间、操作者 id 与姓名快照、动作、实体类型（`task`/`user`/`task_type`/`help`/`feedback`）、实体 id、实体标签、字段级 diff（JSON）、备注。
- 动作覆盖：任务 `create/update/assign/archive/restore/purge`；用户 `user.create/user.update/user.disable/user.enable/user.delete/user.reset_token/token.disable/token.enable/token.delete`；任务类型 `task_type.create/update/delete`；帮助 `help.update`；反馈 `feedback.create/update/close/reopen/delete`。
- 字段级 diff 只记录实际变化字段 `[旧, 新]`；无变化不写审计；归档/恢复一条审计记录影响数量。
- 任务历史接口按实体返回倒序审计；管理审计接口支持按实体类型查询最近条目（limit 1–1000，默认 200）。

## 9. 数据一致性与事务需求

- 所有写操作在同一 `BEGIN IMMEDIATE` 事务内完成：权限校验 → 业务校验 → 乐观锁校验 → 数据修改 → 全局 `rev` 自增 → 审计写入；任一步失败整体回滚。
- 全局 `meta.rev` 每次成功写操作自增一次（包括用户管理写操作）；任务/归档/恢复行 `rev` 取新值；整树归档/恢复节点共享同一新 `rev`。
- 无实际变化的写操作不增 `rev`、不写审计。
- 任务修改/指派/移动 SQL 带 `WHERE id=? AND rev=?` 并校验影响行数，防止并发覆盖。
- 数据库迁移只追加，已发布迁移不可修改；启动时自动应用未应用迁移。

### 9.1 数据库备份与恢复

- 仅 `system_admin` 可访问备份/恢复接口；权限判断通过 `permissions.can_manage_backups`。
- 在线备份使用 SQLite 原生备份 API 生成完整一致的 `.db` 快照，写入 `BACKUP_DIR` 下 `YYYY-MM/` 子目录；不直接拷贝 WAL 模式下的活动数据库文件。
- 自动备份：服务启动且 `BACKUP_ENABLED=true` 时，每日按 `BACKUP_TIME`（服务器本地时间）执行一次；服务启动时已过当日时间不补跑，等待次日。
- 旧备份清理：每次成功自动/手工备份后，按 `BACKUP_RETENTION_DAYS`（默认 30）删除备份根目录 `YYYY-MM/*.db` 中超过保留天数的旧备份，始终保留最新至少 1 份；设为 0 关闭清理；清理删除的备份 ID 记录在对应备份操作 `removedBackups` 中；恢复前安全备份（`pre_restore`）不触发清理，避免影响恢复源文件。
- 手工 API：支持立即备份、列出备份文件、离线上传 `.db` 备份文件（`multipart/form-data` 文件字段 `file`，上限 512 MB，校验完整性/核心表/版本后落盘并进入备份列表，触发方式 `upload`）、选择备份文件恢复、查看备份/恢复操作明细；操作同步执行。
- 离线迁移快照：迁移预览/恢复接口接受管理员提交的本地快照 JSON；省略 `commit_id` 时操作触发方式记为 `upload`，带 `commit_id` 时记为 `gitlab`。
- 恢复前校验备份完整性、核心表与 `user_version`；允许恢复较旧版本备份并在暂存副本上迁移到当前版本，拒绝损坏文件或高于当前代码支持的版本。
- 恢复必须先生成 `pre_restore` 安全备份；期间阻止新的数据库访问并等待在途请求结束，通过原子替换数据库文件完成恢复，无需重启进程；恢复后当前 Token 可能随整库回滚失效。
- 操作明细独立写入备份目录 `operations.jsonl`，不写入业务库，避免整库恢复后历史丢失；记录类型、触发方式、状态、起止时间、耗时、文件、大小、SHA-256、操作者与错误摘要。
- 备份文件含用户 Token 哈希、任务与审计数据，需与数据库同等权限保护；错误响应不泄露服务器路径。

## 10. 安全需求

- 权限判断只在 `app/permissions.py` 实现；服务端为唯一授权边界；帮助编辑与反馈关闭/重开/删除仅 `system_admin`，反馈编辑仅作者本人且未删除。
- 操作者身份只来自 Token；所有输入由 Pydantic 校验（`extra="forbid"`）；SQL 使用参数绑定，动态列名仅来自白名单常量；反馈 LIKE 检索转义 `%`/`_`/`\\`。
- 错误响应不泄露 Token、数据库路径、SQL 或内部堆栈；401/403/404/409/422 按 API 设计使用。
- 生产环境使用 HTTPS（反向代理终结 TLS）；CORS 默认 `*` 仅便于本地/受控环境，公网应收紧来源；`/docs` 等默认文档端点应限制访问。
- 数据库与备份文件权限仅授予服务进程与授权运维；CLI 仅在服务器本机执行。
- 详细安全设计与已知风险见 [`security.md`](security.md)。

## 11. 不在范围与已知限制

- 不实现多团队/多租户、自定义角色、SSO/LDAP、消息队列、Redis、微服务、多节点高可用、依赖编排系统的多副本/水平扩容架构、分发/签收/拒绝流程、未归档任务物理删除（已归档任务仅允许按 7.4 彻底删除）、离线团队写队列；Docker/K8s 仅作为单进程单副本部署载体（见模块决策 `ccteamtask-0001`）。
- 不接触个人数据与 `taskExt`；个人数据仅存前端本地，永不上传后端。
- 帮助文档仅支持单个全局文档与 Markdown 文本；反馈留言不提供评论/回复、附件、标签或作者自行删除；GitLab 迁移快照不包含帮助/反馈数据（整库备份包含）。
- 无 Token 过期/刷新、登录限流/锁定、应用层字段加密、审计防篡改哈希链；`last_used_at` 当前未更新。
- 真实双线程并发与归档期间并发修改未做自动化验证（`TC-CONC-01` 为顺序模拟，`TC-CONC-04` 未执行）。
- 生产 HTTPS/反向代理、日志检查、生产部署下的每日定时自动备份尚未实操验证；在线备份/恢复 API 已在 pytest（临时数据库）验证。

## 12. 验收要点

- 运行 `pytest -q` 通过（当前 128 passed），覆盖认证/Token 生命周期、权限矩阵、负责人校验、任务 CRUD/统一 ID/编号、指派、审计 diff、整树归档恢复与归档任务彻底删除、冲突与事务回滚、迁移 003/004/005、备份权限/手工备份/离线备份上传/恢复校验与旧版本迁移/操作记录、旧备份按天清理与关闭清理、GitLab 迁移快照导出排除凭据/校验拒绝/三种恢复模式/离线快照触发标记/增量同步、帮助文档与反馈留言权限/校验/分页检索/审计、配置与真实 uvicorn HTTP/CORS 冒烟。
- 数据库迁移可在空库自动初始化并创建 `help_document`、`feedback` 等表与索引；WAL/PRAGMA 生效；`002_task_types.sql`、`004_unify_task_ids.sql`、`005_help_feedback.sql` 可平滑升级已有库并保留审计行。
- CLI `init-admin`/`reset-admin`/`delete-admin` 行为与一次性 Token 输出符合要求。
- API 请求/响应字段命名、错误体、状态码、权限与并发语义符合 [`api-design.md`](api-design.md)。
- 生产部署验证项（HTTPS、反向代理、备份恢复、日志检查）在部署环境执行并记录结果；未执行项不得描述为已通过。
- 完整测试用例与状态见 [`test-plan.md`](test-plan.md)。

## 13. 相关文档

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) — 权威设计方案
- [`design-overview.md`](design-overview.md) — 后端模块设计概览
- [`architecture.md`](architecture.md) — 后端模块架构
- [`api-design.md`](api-design.md) — API 设计
- [`database-design.md`](database-design.md) — 数据库设计
- [`security.md`](security.md) — 后端安全设计
- [`development-guide.md`](development-guide.md) — 后端开发指南
- [`test-plan.md`](test-plan.md) — 后端测试计划
- [`deployment-guide.md`](deployment-guide.md) — 后端部署指南
- [`../README.md`](../README.md) — 后端模块说明
