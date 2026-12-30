# 后端安全设计（ccteamtask）

## 1. 范围与安全目标

本文档说明后端模块 `ccteamtask` 的信任边界、认证与 Token 安全、权限控制、输入校验、事务与审计安全、错误处理、传输与部署安全、管理员操作与已知风险。前端 Token 存储与界面安全见 [`../../dsh-ccteamtask/docs/security.md`](../../dsh-ccteamtask/docs/security.md)；权限矩阵细节见 [`api-design.md`](api-design.md) 第 5 节；权威要求见 [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) 第七章、第八章、第十二章。

**当前状态（2026-12-29）**：后端认证、Token 生命周期、权限矩阵、负责人校验、任务移动（权限/防环/归档校验）、最后管理员保护、归档恢复与归档任务彻底删除、事务回滚、备份/恢复/旧备份清理、离线备份上传与 GitLab 迁移快照/离线快照校验恢复安全由 pytest 自动化覆盖（128 passed，含真实 uvicorn HTTP/CORS 冒烟、统一任务 ID 迁移、帮助/反馈与 SQLite 连接跨线程使用回归）；离线发布资源（`Dockerfile`、`deploy/`）已补充但 Docker/K8s 与本地 Linux systemd 部署尚未实操验证；生产 HTTPS/反向代理、部署日志检查、真实 GitLab 仓库联调与生产环境定时备份/恢复尚未实操验证。

安全目标：

- 确保团队数据只能经认证且授权的 API 修改，服务端是唯一权威。
- Token 明文只返回一次、数据库只存哈希；日志、错误、审计不泄露 Token 明文或哈希。
- 服务端唯一实现权限判断，防止越权创建/修改/指派/归档/恢复与用户管理操作。
- 所有写操作在单事务内完成权限校验、数据修改、`rev` 自增与审计写入，失败整体回滚。
- 错误响应不泄露数据库路径、SQL、堆栈或敏感内部信息；输入严格校验。

## 2. 信任边界与资产

| 区域 | 信任级别 | 说明 |
|---|---|---|
| 浏览器前端 `dsh-ccteamtask` | 不可信客户端 | 所有请求参数、`base_rev`、`owner_id` 等均需服务端校验；前端权限提示不是安全边界 |
| 反向代理（生产） | 传输边界 | 负责 TLS 终结、转发 `Authorization` 头；具体软件与配置待部署环境确认 |
| `ccteamtask` 后端 | 可信服务端 | 认证、权限、事务、审计、错误映射的唯一实现 |
| SQLite 数据库文件 | 敏感数据存储 | 仅服务进程与授权运维可访问；本地磁盘；含用户、Token 哈希、任务与审计 |
| CLI（`app.cli`） | 服务器本机管理工具 | 直接操作数据库；Token 明文打印到标准输出一次 |
| GitLab（个人同步） | 外部服务 | 仅前端个人台账使用，不经过后端；后端不存储个人数据或 GitLab 令牌 |

需要保护的资产：Access Token 明文与哈希、用户身份与角色、团队任务数据、审计日志、数据库文件、管理员 CLI 输出、备份文件。

## 3. 认证与 Token 安全

### 3.1 Token 生成与存储

- 生成：`cct_` + `secrets.token_urlsafe(32)`（32 字节密码学安全随机数，base64url 无 padding），具备足够熵抵抗猜测。
- 存储：数据库只保存 `token_hash = SHA-256(token)`（十六进制）与前 8 位 `token_prefix`；明文永不写入数据库、审计、错误或日志。
- 返回：明文仅在以下位置出现一次：
  - `POST /api/v1/admin/users` 响应 `token` 字段；
  - `POST /api/v1/admin/users/{id}/token/reset` 响应 `token` 字段；
  - CLI `init-admin` / `reset-admin` 标准输出。
- 用户 DTO 的 `tokenPrefix` 仅用于辨识，不足以还原 Token；Token 状态字段仅返回给系统管理员。

### 3.2 认证校验

- 除 `/health` 外所有 `/api/v1` 接口要求 `Authorization: Bearer <token>`；缺失、非 `Bearer ` 前缀、空 Token 或格式错误返回 401 `unauthorized`。
- 服务端按 `token_hash = SHA-256(token)` 查询 `users`，要求 `status='active'` 且 `token_status='active'`；否则统一返回 401 `unauthorized`（不区分不存在/禁用/删除/重置，避免枚举）。
- 用户禁用/删除、Token 禁用/删除/重置后，旧 Token 立即失效（后续请求 401）。
- Token 无过期时间与刷新机制；`last_used_at` 字段已预留但当前认证流程未更新。

### 3.3 管理权限

- 用户管理、Token 管理与管理审计接口均依赖 `require_system_admin`：先认证，再由 `permissions.can_manage_users` 判断是否为 `system_admin`，否则 403 `forbidden`。
- 系统管理员不得被指派为任务负责人；`ensure_valid_owner` 要求负责人 `status='active'` 且 `role<>'system_admin'`，否则 422 `invalid_owner`。
- 保护规则（服务端事务内校验）：
  - 不得降级、禁用或删除最后一个启用状态的系统管理员（409 `last_admin`）。
  - 不得删除仍负责未归档任务的用户（409 `user_owns_tasks`）。
  - 不得将仍负责未归档任务的用户设为系统管理员（409 `user_owns_tasks`）。
  - 用户名在未删除用户中唯一（409 `name_taken`）；软删除后名字可复用。

## 4. 授权与权限模型

- 角色固定三级：`system_admin`、`task_admin`、`task_owner`，由数据库 CHECK 约束与 Pydantic 枚举双重限制。
- 权限判断只在 [`app/permissions.py`](../app/permissions.py) 实现纯函数；路由与服务层调用它，不重复实现规则。
- 权限基于服务端最新任务与祖先链（递归 CTE 查询）计算：
  - `own(u,t) ≡ t.owner_id = u.id`
  - `under(u,t) ≡ t 祖先链存在 a 使 own(u,a)`
  - `isRoot(t) ≡ t.parent_id IS NULL`
- 操作权限：
  - 创建根任务：`system_admin`、`task_admin`；`task_owner` 403。
  - 创建子任务：`system_admin` 任意父；`task_admin`/`task_owner` 需 `own(父) ∨ under(父)`。
  - 修改/指派：`system_admin` 任意未归档任务；`task_admin` 需根任务或 `own(t) ∨ under(t)`；`task_owner` 需 `own(t) ∨ under(t)`。
  - 移动任务：需可修改目标任务且对新上级可建子任务（`can_move`）；移到根任务需 `can_create_root`（`task_owner` 不可移到根）；禁止移入自身/后代（409 `invalid_parent`）或已归档任务（409 `parent_archived`）。
  - 整树归档/恢复/彻底删除：`system_admin` 任意；`task_admin` 对根目标任务直接允许，其余要求子树内每个节点满足 `can_modify`；`task_owner` 要求每个节点满足 `can_modify`；任一节点不满足整体 403，不产生部分成功。
  - 查看任务、历史、归档列表：所有已认证用户可访问；归档列表按恢复权限过滤；彻底删除权限复用 `can_restore_subtree`（同归档/恢复）。
  - 展示脱敏：工作台所有位置展示系统管理员姓名时统一使用“系统管理员”代称，不显示具体用户名；后端 DTO 与前端展示层均按角色处理，用户管理编辑系统管理员时输入框不回显原名。
- 帮助文档：所有已认证用户可查看；仅 `system_admin` 可保存（`can_manage_help`）。
  - 反馈留言：所有已认证用户可创建、查看未删除留言；仅作者本人可编辑自己的未删除留言（`can_edit_feedback`）；仅 `system_admin` 可关闭、重新打开、软删除（`can_manage_feedback`），系统管理员不能编辑他人留言。
- 负责人变更只能通过创建时指定或 `/assign`；上级变更只能通过 `/move`（权限、防环、归档校验与乐观锁在同一事务内完成）；`PATCH` 白名单不包含 `owner_id`/`parent_id`，`extra="forbid"` 拒绝非白名单字段（422）；`PATCH` 允许修改 `code`，校验去空白非空、≤100 字符及全局唯一（含已归档任务），重复返回 409 `task_code_exists`。
- 已归档任务除恢复、彻底删除、历史、归档列表外视为不存在（404 `task_not_found`），防止对已删除数据继续修改；彻底删除校验 `deleted_at` 非空、待删子树权限与 `base_rev`，未归档返回 409 `task_not_deleted`。

## 5. 输入校验与注入防护

- 所有请求体由 Pydantic v2 模型校验，`ConfigDict(extra="forbid")` 拒绝未知字段；校验失败统一 422 `validation_error`。
- 字段约束：
  - 用户名/任务名：去首尾空白后非空、长度上限（用户名 1–100，任务名 1–200）；显式 `null` 被拒绝（`name`/`role`/`status` 等必填语义字段）。
  - 角色、用户状态、任务状态使用枚举/`Literal` 校验；`status` 任务默认 `待启动`。
  - 日期字段严格 `YYYY-MM-DD`；`workload >= 0`；文本字段按模型限制长度（`task_type` 64、`task_tag`/`co_owners` 500、`progress`/`risk_next`/`deliverable` 5000）。
  - 查询参数：`since >= 0`；`limit` 1–1000；`entity_type` 仅 `user`/`task`/`task_type`/`help`/`feedback`；反馈 `page >= 1`、`page_size` 1–100、`date_from`/`date_to` 为 `YYYY-MM-DD` 且开始不晚于结束。
  - 帮助标题 1–200、正文 1–200000 字符；反馈标题 1–200、正文 1–5000 字符；去空白后不得为空，`extra="forbid"` 拒绝未知字段。
  - 反馈 `keyword`/`author` 的 LIKE 模式转义 `%`、`_`、`\\` 并使用 `ESCAPE '\\'`，避免通配符注入；所有值仍使用参数绑定。
- SQL 注入防护：所有值使用 SQLite 参数绑定（`?`）；`PATCH` 动态 `SET` 列名仅来自代码常量白名单 `BUSINESS_FIELDS` 与显式允许的 `code` 字段，不拼接用户输入；递归 CTE 使用绑定参数。
- 路径/查询参数类型错误由 FastAPI 校验并映射为 422 `validation_error`。
- 不返回 ORM/数据库异常细节；未处理异常由框架返回 500（不暴露堆栈给客户端，具体响应受 FastAPI/部署环境影响，需部署侧确认不返回调试信息）。

## 6. 事务、并发与审计安全

- 所有写操作在 `db.write_tx`（`BEGIN IMMEDIATE`）内完成权限校验、业务校验、乐观锁校验、数据修改、全局 `rev` 自增与审计写入；任一步异常整体 `ROLLBACK`。
- 任务修改/指派/移动使用 `WHERE id=? AND rev=?` 并检查 `rowcount=1`，防止校验后并发覆盖；冲突返回 409 `rev_conflict` 并附最新任务 DTO（仅含任务字段，不含敏感信息）。
- 归档/恢复整树共享同一 `delete_batch` 与同一新 `rev`；恢复时父任务仍归档返回 409 `parent_deleted`；整树权限任一节点不满足整体 403，避免部分越权修改；彻底删除在单事务内完成权限校验、目标及其全部已归档后代物理删除（不扩大至同批次的父/兄弟任务）、`rev` 自增与 `purge` 审计写入，失败整体回滚。
- 审计只追加：`audit_log` 无修改/删除 API；记录操作者 id/姓名快照、动作、实体、字段级 diff、影响数量备注；不记录 Token 明文或哈希；实体类型支持 `task`、`user`、`task_type`、`help`、`feedback`。帮助文档审计仅记录标题与内容长度变化，不重复保存整篇 Markdown；反馈创建/编辑审计记录标题与正文，删除为软删除并保留审计。
- 全局任务类型元数据：读取对所有已认证用户开放；增删改仅 `can_manage_task_types`（`system_admin`/`task_admin`）允许；服务层在同一写事务内二次校验权限、未归档引用保护、自增 `rev` 与写审计；不记录敏感信息。
- 无实际变化的写操作不增 `rev`、不写审计，避免审计噪音与版本膨胀。
- 管理员 CLI 写操作同样使用 `write_tx`、`bump_rev` 与审计写入。

## 7. 错误处理与信息暴露

- 统一错误体：`{"error":{"code":"...","message":"..."}}`；`ApiError` 仅暴露受控的 `code`/`message` 与安全附加字段（仅 `rev_conflict` 附 `task`）。
- 401 统一文案“缺少或无效的认证凭据/身份认证失败”，不区分 Token 状态或用户存在性。
- 403 统一“需要系统管理员权限/无权…”文案；404 对已归档任务与不存在任务统一 `task_not_found`。
- 请求校验错误统一 `validation_error`，不返回字段级内部堆栈或数据库细节。
- 错误响应、日志、审计、文档不得包含 Token 明文、Token 哈希、数据库路径、SQL 语句或内部堆栈。
- 生产环境应关闭调试模式，并限制 `/docs`、`/redoc`、`/openapi.json` 的访问（FastAPI 默认启用，需反向代理或网络策略控制）。

## 8. 传输、CORS 与部署安全

- 生产环境必须通过 HTTPS 访问后端（反向代理终结 TLS）；Token 通过 `Authorization: Bearer` 头传输，不得进入 URL query。
- CORS：由 `CORS_ORIGINS` 控制，默认 `*` 放通所有来源（按当前需求默认配置，便于 DSH 跨域登录）；公网/生产部署建议收紧为逗号分隔来源白名单或使用同源反向代理。`allow_credentials=False`，允许头仅 `Authorization`、`Content-Type`，方法 `GET/POST/PATCH/DELETE/OPTIONS`。
- 后端不设置 Cookie、不使用会话 Cookie，认证完全依赖 Bearer Token；不提供 CSRF 令牌（无 Cookie 认证面）。
- 数据库文件必须位于本地磁盘或 `ReadWriteOnce` 持久卷（不得 NFS/SMB），限制文件系统权限仅服务进程与授权运维可读写；容器镜像以非 root 用户 `10001` 运行，K8s 通过 `fsGroup: 10001` 保证卷权限；禁止多 worker、多副本共用同一 `.db`。
- 备份文件包含用户 Token 哈希、任务与审计数据，需与数据库同等权限保护并加密/安全存储；服务创建备份目录/文件时尽力设置为 `0o700`/`0o600`。恢复前服务自动生成 `pre_restore` 安全备份。
- 离线备份上传接口仅 `system_admin` 可访问，流式写入隐藏临时文件并限制不超过 512 MB，必须通过完整性/版本/核心表校验后才原子落盘；失败或超限清理临时文件且不进入备份列表，上传失败记录安全错误摘要，错误响应不泄露服务器路径。
- 备份/恢复接口仅 `system_admin` 可访问；恢复文件仅接受备份目录内合法 `YYYY-MM/*.db` 相对 ID，拒绝绝对路径、`..`、反斜杠、非 `.db` 与符号链接；错误响应不泄露服务器路径。
- GitLab 数据迁移接口（导出/预览/恢复）同样仅 `system_admin` 可访问，恢复使用短连接认证 + 独占维护门控；导出/接受快照均校验 schema/version/checksum/counts 与引用完整性，拒绝包含 `tokenHash` 等凭据字段的快照；快照不含 Token 明文、哈希、前缀或重置时间，日志/错误不输出快照内容或用户 Token；GitLab Token 仅保存在管理员浏览器按 userId 隔离的本地存储，不经后端、不写日志。
- CLI 仅允许在服务器本机由授权管理员执行；`init-admin`/`reset-admin` 输出 Token 明文到标准输出，应立即安全保存，避免进入 shell 历史、日志或聊天记录；`delete-admin` 为软删除并清空 Token，操作前确认身份与备份。
- 后端无内置速率限制/账户锁定；生产环境可在反向代理层增加访问控制与限流。

## 9. 数据保护、备份与保留

- 团队数据集中存储于 SQLite 单文件；个人数据与 `taskExt` 不上传后端，后端不接触。
- 未归档任务不物理删除；已归档任务可由具备同归档/恢复权限的用户按已归档子树彻底删除（物理删除，不可恢复；子任务仅删自身子树，父任务连同其下子任务），并写入 `purge` 审计；用户软删除保留任务与审计；审计只追加，满足追溯要求。
- 备份使用 SQLite 在线备份 API 生成完整单文件快照，不得直接拷贝 WAL 模式下的 `.db` 文件；默认每日 04:00 自动备份，管理员可通过 API 手工备份/恢复并查看操作明细。恢复前校验备份完整性与版本、生成 `pre_restore` 安全备份，期间通过进程内独占门控暂停数据库访问并原子替换文件；备份/恢复历史保存在备份目录 `operations.jsonl`，不写入业务库，避免整库恢复后丢失。
- 备份清理：`BACKUP_RETENTION_DAYS` 默认 30（0 关闭），每次成功自动/手工备份后仅清理备份根目录 `YYYY-MM/` 下超过保留天数的 `.db` 文件，始终保留最新至少 1 份并清理空月份目录；`pre_restore` 不触发清理；删除结果记录在操作记录 `removedBackups`。备份目录被配置为共享/混合用途时需注意保留策略会影响该目录下所有月份性子目录内的 `.db` 文件。
- 备份文件下载与手工删除接口暂不提供（离线上传接口见上文）；恢复会整库回滚（含 Token 哈希），操作前需确认管理员身份与目标备份。备份恢复流程见 [`deployment-guide.md`](deployment-guide.md)。
- GitLab 业务数据迁移仅承载团队业务数据（用户资料、任务与类型、审计），用户同名保留本机 Token、新快照用户无 Token、覆盖时快照外用户软删除并清 Token；恢复前自动生成 `pre_restore` 安全备份，避免误操作。GitLab 快照文件仍需按团队数据敏感级别限制仓库访问范围。
- 数据库/备份文件访问权限、磁盘加密与运维访问审计依赖部署环境，当前未实现应用层字段加密。

## 10. 安全验收要点

| 安全要求 | 验证方式 | 状态 |
|---|---|---|
| 有效 Token 可访问认证接口，无效/禁用/删除/重置 Token 返回 401 | `test_auth.py`（TC-AUTH-01 至 TC-AUTH-04） | 已通过 |
| 非系统管理员访问管理接口（含备份/恢复/操作记录）返回 403 | `test_auth.py`（TC-AUTH-05）、`test_backup.py` | 已通过 |
| Token 明文仅一次性返回，其他响应/审计不含明文或哈希 | `test_auth.py`（TC-AUTH-06） | 已通过 |
| 最后一个启用系统管理员不可禁用/删除/降级 | `test_auth.py`（TC-AUTH-07） | 已通过 |
| 仍负责未归档任务的用户不可删除 | `test_auth.py`（TC-AUTH-08） | 已通过 |
| 负责人必须为启用状态非系统管理员 | `test_assign.py`（TC-ASSIGN-02） | 已通过 |
| 权限矩阵与越权创建/修改/指派/归档恢复/彻底删除被拒绝 | `test_permissions.py`、`test_tasks.py`（TC-PERM、TC-ARCH） | 已通过 |
| 非白名单字段（`owner_id` 等）不可通过 PATCH 修改 | `test_permissions.py`（TC-PERM-10） | 已通过 |
| 写事务失败/审计写入失败整体回滚 | `test_tasks.py`（TC-CONC-02/03） | 已通过 |
| 乐观锁冲突返回 409 并附最新任务 | `test_tasks.py`（TC-CONC-01，顺序模拟） | 部分通过（未做真实双线程并发） |
| 归档期间并发修改 | 未单独执行（TC-CONC-04） | 未执行 |
| 真实 uvicorn HTTP 冒烟与 CORS 白名单 | `test_http_smoke.py` | 已通过 |
| 备份路径越界/损坏/高版本拒绝且活动库不变；恢复自动生成安全备份并保留操作历史 | `test_backup.py` | 已通过 |
| 离线备份上传仅系统管理员可访问；空文件/损坏/高版本/超限拒绝且不落盘，合法上传进入备份列表并可恢复 | `test_backup.py`（TC-BACKUP-11/12） | 已通过 |
| 迁移接口仅系统管理员可访问；快照不含任何 Token 凭据；篡改/高版本/缺管理员等非法快照拒绝且数据库不变；离线快照恢复记录 `trigger=upload` | `test_migration.py`（TC-MIGRATE-01/02/03/09） | 已通过 |
| 帮助仅系统管理员可编辑；反馈仅作者可编辑、仅系统管理员可关闭/重开/删除；越权请求 403，已删除留言 404；LIKE 通配符按字面匹配 | `test_help_feedback.py`（TC-HELP/TC-FEEDBACK） | 已通过 |
| 生产 HTTPS/反向代理、日志检查、生产环境自动备份与恢复 | 部署环境验证 | 未执行 |

## 11. 已知风险与限制

- Token 无过期时间、无刷新机制、无登录失败限流/锁定；依赖高熵 Token、HTTPS 与管理员及时重置/禁用。
- Token 哈希为无盐 SHA-256；由于 Token 为 32 字节随机数，哈希不可逆且碰撞风险可忽略，但若数据库泄露仍需立即重置受影响 Token。
- 默认 `CORS_ORIGINS=*` 放通所有来源；公网部署前应改为显式白名单或同源反向代理。
- FastAPI 默认启用 `/docs`、`/redoc`、`/openapi.json`；生产应限制访问。
- 后端无内置 TLS，需由反向代理提供 HTTPS；反向代理配置尚未验证。
- SQLite 单进程单文件，不支持多节点/多 worker 高可用；Docker/K8s 仅作为单进程单副本部署载体（决策 `ccteamtask-0001`）；写事务串行化在高并发下可能成为瓶颈（v1 范围外）。
- 审计无防篡改哈希链/签名；数据库与备份文件权限、磁盘加密依赖部署环境。备份/恢复操作记录为本地 JSONL，单进程文件锁保护，跨进程并发不在单副本部署约束内；自动清理按文件 mtime 判断保留期，系统时钟异常可能影响清理结果，需关注磁盘占用与清理记录。
- `last_used_at` 未更新，无法据此识别长期未使用 Token。
- 未做真实双线程并发与归档期间并发修改测试；生产运维（HTTPS、日志检查、备份恢复）尚未实操验证。

## 12. 相关文档

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) — 权威设计方案（第七、八、十二章）
- [`api-design.md`](api-design.md) — API 设计（认证、错误码、权限矩阵）
- [`database-design.md`](database-design.md) — 数据库设计
- [`architecture.md`](architecture.md) — 后端模块架构
- [`functional-requirements.md`](functional-requirements.md) — 后端功能需求
- [`development-guide.md`](development-guide.md) — 后端开发指南
- [`test-plan.md`](test-plan.md) — 后端测试计划
- [`deployment-guide.md`](deployment-guide.md) — 后端部署指南（离线打包与本地/Docker/K8s 部署）
- [`decisions/README.md`](decisions/README.md) — 后端模块技术决策记录索引（`0001`–`0004`）
- [`decisions/0001-deployment-offline-release.md`](decisions/0001-deployment-offline-release.md) — 部署载体与离线生产发布决策
- [`decisions/0002-online-backup-restore.md`](decisions/0002-online-backup-restore.md) — 在线备份/恢复与自动备份运维模型
- [`decisions/0003-global-task-types.md`](decisions/0003-global-task-types.md) — 团队任务类型全局元数据
- [`decisions/0004-client-generated-task-code.md`](decisions/0004-client-generated-task-code.md) — 展示用任务编号由客户端生成
- [`../../docs/ai/security-standards.md`](../../docs/ai/security-standards.md) — 项目安全规范
- [`../../dsh-ccteamtask/docs/security.md`](../../dsh-ccteamtask/docs/security.md) — 前端安全设计
