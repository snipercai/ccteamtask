# 后端测试计划（ccteamtask，v1）

## 1. 测试目标与当前状态

依据 [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)（下称“设计方案”）第十五章、第十六章 16.1–16.6 及各里程碑验收标准，规划后端模块 `ccteamtask/` 的测试范围、场景、执行方式与通过标准。

**当前状态（2026-12-29）**：后端测试已落地，本次执行命令 `python -m pytest -q`，结果 **128 passed**（Windows、Python 3.12.4）。`TC-AUTH`、`TC-PERM`、`TC-ASSIGN`、`TC-MOVE`、`TC-AUDIT`、`TC-ARCH`、`TC-MIG`、`TC-BACKUP`、`TC-MIGRATE`、`TC-HELP`、`TC-FEEDBACK` 全部通过自动化覆盖；`TC-CONC-01` 为顺序模拟的冲突验证（未做真实双线程并发）、`TC-CONC-04`（归档期间并发修改）未单独执行。测试文件：`ccteamtask/tests/test_health.py`、`test_auth.py`、`test_permissions.py`、`test_tasks.py`、`test_assign.py`、`test_move.py`、`test_migrations.py`、`test_backup.py`、`test_migration.py`、`test_help_feedback.py`、`test_config.py`、`test_db.py`（SQLite 连接跨线程使用回归）、`test_http_smoke.py`（通过 `python -m app` 启动真实服务的 HTTP/CORS 冒烟）。

前端本地库、离线与界面场景见 [`../../dsh-ccteamtask/docs/test-plan.md`](../../dsh-ccteamtask/docs/test-plan.md)，本文件不重复维护。

## 2. 测试环境

| 项目 | 版本或配置 | 说明 |
|---|---|---|
| 操作系统 | Windows（本次开发环境） | — |
| Python | >= 3.12（本次 3.12.4） | `pyproject.toml` 声明 `>=3.12` |
| 测试框架 | pytest 9.2.0 | `pyproject.toml` 的 `[project.optional-dependencies].dev` |
| 数据库 | 临时 SQLite 文件（每测试隔离） | 通过 `DB_PATH` 指向 `tmp_path`，连接启用 WAL 等 PRAGMA |
| 测试客户端 | FastAPI TestClient + httpx 0.29.0；另含真实 uvicorn 冒烟 | `test_http_smoke.py` 启动 uvicorn 子进程验证真实 HTTP 与 CORS |

## 3. 测试范围

**覆盖内容（后端）**：

- 认证与 Token 生命周期（设计方案 7.3、16.1）。
- 三角色权限与责任范围矩阵（第八章、16.2）。
- 负责人创建指定与 `/assign` 指派（9.2、9.3、16.3）。
- 任务移动 `/move` 的权限、防环、归档校验、审计与乐观锁（9.4.1）。
- 审计与字段级 diff（9.8、16.4）。
- 归档（软删除整树）、恢复与彻底删除归档任务（9.5、9.6、8.4、16.5）。
- 乐观锁并发与事务回滚（9.9、6.2、16.6）。
- 数据库在线备份、恢复校验、操作记录、自动备份调度辅助与访问门控（`test_backup.py`）。
- GitLab 业务数据迁移快照导出、校验、预览、三种恢复模式与权限/回滚（`test_migration.py`）。

**不在本模块范围**：前端本地两库、离线启动、UI 交互（见前端测试计划）；设计方案 1.4、14.2 明确不实现的内容（多团队/多租户、SSO、自定义角色、实时推送、消息队列、微服务、分发/签收/拒绝流程、团队任务下的个人子任务、旧个人数据迁移等）。无明确性能指标的性能测试暂不设强制场景。

## 4. 测试内容

### 4.1 认证（TC-AUTH）

| 编号 | 测试场景 | 预期结果 | 状态 |
|---|---|---|---|
| TC-AUTH-01 | 使用有效 Token 访问需认证接口 | 认证成功，返回当前用户 | 已通过 |
| TC-AUTH-02 | 无效、已禁用、已删除或已重置的旧 Token 访问 | 返回 401 | 已通过 |
| TC-AUTH-03 | 用户被禁用后使用其原有效 Token | 返回 401 | 已通过 |
| TC-AUTH-04 | 重置 Token 后使用旧 Token | 返回 401；新 Token 可用 | 已通过 |
| TC-AUTH-05 | 非系统管理员访问 `/admin/*` 管理 API | 返回 403 | 已通过 |
| TC-AUTH-06 | 创建/重置 Token 响应与后续查询 | 明文仅在一次性响应返回；其他响应、日志、审计不含 Token 明文或哈希 | 已通过 |
| TC-AUTH-07 | 最后一个 active 系统管理员被禁用/删除/降级 | 操作被拒绝 | 已通过 |
| TC-AUTH-08 | 删除仍负责未归档任务的用户 | 返回 409 | 已通过 |
| TC-AUTH-09 | `init-admin` 在已有管理员时再次执行 | 拒绝创建，不覆盖既有管理员 | 已通过 |

### 4.2 权限（TC-PERM）

| 编号 | 测试场景 | 预期结果 | 状态 |
|---|---|---|---|
| TC-PERM-01 | system_admin、task_admin 新建根任务 | 成功 | 已通过 |
| TC-PERM-02 | task_owner 新建根任务 | 拒绝 403 | 已通过 |
| TC-PERM-03 | task_admin / task_owner 在责任范围内新建子任务，并指定任意 active 非管理员负责人 | 成功 | 已通过 |
| TC-PERM-04 | task_admin / task_owner 在责任范围外新建子任务 | 拒绝 403 | 已通过 |
| TC-PERM-05 | task_owner 修改 own 任务或后代任务 | 成功 | 已通过 |
| TC-PERM-06 | task_owner 修改父任务或兄弟任务 | 拒绝 403 | 已通过 |
| TC-PERM-07 | system_admin 修改任意未删除任务 | 成功 | 已通过 |
| TC-PERM-08 | task_admin 修改责任范围外的普通非根任务 | 拒绝 403；可管理所有根任务节点本身 | 已通过 |
| TC-PERM-09 | 任意普通用户查看未删除团队任务与历史 | 成功 | 已通过 |
| TC-PERM-10 | 直接 PATCH 修改 `owner_id`、`id`、`parent_id`、`deleted_*`、`rev` 等非白名单字段 | 被拒绝或忽略，不产生越权修改 | 已通过 |
| TC-PERM-11 | 已归档任务执行普通修改或新建子任务 | 普通修改拒绝；父任务已归档禁止新建子任务 | 已通过 |
| TC-PERM-12 | 创建任务的任务 ID（`code`）由前端提交 | 必填、去空白非空、≤100 字符，缺失/空白 422；与已有任务（含已归档）重复 409 `task_code_exists`；成功保存提交值 | 已通过 |
| TC-PERM-13 | 通过 PATCH 修改任务的任务 ID（`code`） | 去空白非空、≤100 字符，空白/null/超长 422；与其他任务（含已归档）重复 409 `task_code_exists`；成功裁剪空格后保存并写入 `update` 审计 `changes.code=[旧, 新]` 与 `entityLabel=新code`，无实际变化不增 `rev`/审计；不级联修改子任务 `code` | 已通过 |
| TC-MIG-03 | 迁移 `003_recode_tasks.sql` 重排存量任务 ID | 根任务按类型编码重排为 `类型编码-NN`（同类型按 id 升序）、子/孙任务按 `父任务ID-NN` 重排（同父按 id 升序），旧格式类型 `名称(CODE)` 提取 CODE，空/无效类型回退 `X`；归档任务同样重排；仅变更行写入新全局 `rev`；再次启动不重复变更 | 已通过 |
| TC-MIG-04 | 迁移 `004_unify_task_ids.sql` 统一任务内部 ID | 存量根/子/孙与归档任务 `id` 全部转为 `T-YYYYMMDD-XXXXXXXX`（日期取 `created_at` UTC 日期，首字母 + Base32 随机码）；`parent_id` 与父子关系保持；任务审计 `entity_id` 重映射、用户/任务类型实体转为字符串；全局 `rev` 仅加一次且全部任务同步；再次启动不改 ID、不重复加 `rev`；`PRAGMA foreign_key_check` 无违规 | 已通过 |

### 4.3 指派（TC-ASSIGN）

| 编号 | 测试场景 | 预期结果 | 状态 |
|---|---|---|---|
| TC-ASSIGN-01 | 权限内通过 `/assign` 指派负责人 | 成功，`owner_id` 更新、`rev+1` | 已通过 |
| TC-ASSIGN-02 | 指派给 system_admin、禁用用户或不存在的用户 | 返回 422 | 已通过 |
| TC-ASSIGN-03 | 指派后旧负责人访问该任务（无祖先覆盖时） | 失去 `own` 权限，按权限矩阵拒绝 | 已通过 |
| TC-ASSIGN-04 | 指派审计 | 生成 `action='assign'`，`changes={"owner_id":[旧,新]}` | 已通过 |

### 4.3A 任务移动（TC-MOVE）

| 编号 | 测试场景 | 预期结果 | 状态 |
|---|---|---|---|
| TC-MOVE-01 | 移动任务成功、子树跟随、审计与无变化 | 有权限且在线时 `POST /tasks/:id/move` 更新目标 `parentId`（子树随根节点移动、后代 `parentId` 不变），`rev` 自增，写 `update` 审计 `changes={"parent_id":[旧,新]}`，`code` 不变；移到当前上级无变化不增 `rev`/审计；旧 `base_rev` 返回 409 `rev_conflict` 并附最新任务 | 已通过 |
| TC-MOVE-02 | 移动权限矩阵（含移到根） | `system_admin` 可移动任意任务到任意上级/根；`task_admin` 可移动可修改任务且需对新上级满足 `can_create_child`/`can_create_root`；`task_owner` 可在责任范围内移动但不能移到根；无修改权限、无新上级建子权限均 403 `forbidden` | 已通过 |
| TC-MOVE-03 | 移动非法上级与归档校验 | 新上级不存在 404 `parent_not_found`；新上级已归档 409 `parent_archived`；移入自身或后代 409 `invalid_parent`；已归档目标任务 404 `task_not_found` | 已通过 |
| TC-MOVE-04 | 移动请求校验与 PATCH 隔离 | 缺少 `base_rev` 或含未知字段 422；`PATCH /tasks/:id` 仍拒绝直接修改 `parent_id`（422） | 已通过 |

### 4.4 审计（TC-AUDIT）

| 编号 | 测试场景 | 预期结果 | 状态 |
|---|---|---|---|
| TC-AUDIT-01 | 创建、修改、指派、归档、恢复任务 | 均生成对应 `audit_log` 记录 | 已通过 |
| TC-TYPE-01 | 任务类型预置与查询 | 迁移预置 11 个类型（编码与名称与个人台账 `TASK_TYPE_PRESETS` 完全一致：DS/PO/PD/DT/PM/SP/OM/TM/CP/GA/IM）；任意已认证角色 GET 返回按 id 升序 DTO | 已通过 |
| TC-TYPE-02 | 任务类型新增删除权限与校验 | `system_admin`/`task_admin` 可增删，`task_owner` 403；编码规范化大写、重复 409 `task_type_exists`、非法编码/空名称 422；删除不存在 404；增删自增 rev 并写 `task_type.create/delete` 审计 | 已通过 |
| TC-TYPE-02B | 任务类型修改权限与校验 | PATCH 仅 `system_admin`/`task_admin`（`task_owner` 403）；改名称去空白并校验非空/长度；改编码规范化大写、目标重复 409 `task_type_exists`；空 body/null 字段 422；无实际变化不写审计不增 rev；修改编码时旧类型仍被未归档任务引用 409 `task_type_in_use` 并附 count，仅改名称允许；有变化自增 rev 并写 `task_type.update` 审计（仅变化字段）；不存在 404 | 已通过 |
| TC-TYPE-03 | 任务类型引用保护 | 未归档任务精确 code/name 或旧格式 `名称(CODE)` 引用时删除 409 `task_type_in_use` 并附 count；任务归档后可删除 | 已通过 |
| TC-AUDIT-02 | 修改任务字段 | `changes` 只包含实际变化字段，旧值/新值正确 | 已通过 |
| TC-AUDIT-03 | 通过普通 API 尝试修改或删除审计记录 | 不存在此类入口，审计只追加 | 已通过 |
| TC-AUDIT-04 | `GET /tasks/:id/history` | 按时间倒序返回历史与字段级对比 | 已通过 |

### 4.5 归档与恢复（TC-ARCH）

| 编号 | 测试场景 | 预期结果 | 状态 |
|---|---|---|---|
| TC-ARCH-01 | 无子任务归档 | 软删除成功，生成 `delete_batch`，可查可恢复 | 已通过 |
| TC-ARCH-02 | 含子任务归档 | 整棵子树共用同一 `delete_batch`，审计记一条并记录影响数量 | 已通过 |
| TC-ARCH-03 | 子树任一节点无权限时归档/恢复 | 整体失败 403，无部分归档 | 已通过（权限纯函数单测 + 越权 403 集成） |
| TC-ARCH-04 | 已归档任务恢复 | 按 `delete_batch` 整批恢复 | 已通过 |
| TC-ARCH-05 | 父任务仍处于删除状态时恢复子任务 | 返回 409 | 已通过 |
| TC-ARCH-06 | 归档任务查询与历史 | 可按归档列表查询，历史仍可查 | 已通过 |
| TC-ARCH-07 | 归档任务彻底删除子树与审计 | 根+2 子任务归档后彻底删除其中一个子任务只删除该子任务（`purgedCount=1`），父任务与兄弟子任务仍在归档；彻底删除根任务时连同其下剩余子任务一并删除（`purgedCount=2`）；归档列表/任务查询不再包含被删任务；历史 404；写 `purge` 审计且 `note` 含数量；全局 `rev` 增长；原 `code` 可重新使用 | 已通过 |
| TC-ARCH-08 | 父/子分别归档后彻底删除父任务 | 递归包含此前已单独归档的后代一并删除，无外键错误与孤立归档行 | 已通过 |
| TC-ARCH-09 | 彻底删除校验与权限 | 未归档 409 `task_not_deleted`、不存在 404、过期 `base_rev` 409 `rev_conflict` 附任务、无权限 403；有恢复权限的负责人可彻底删除自己的归档任务 | 已通过 |

### 4.6 并发与事务（TC-CONC）

| 编号 | 测试场景 | 预期结果 | 状态 |
|---|---|---|---|
| TC-CONC-01 | 两用户同时修改同一任务（相同 `base_rev`） | 一个成功，另一个返回 409 并附最新行 | 部分通过（顺序模拟同 base_rev 冲突返回 409 附最新行；未做真实双线程并发） |
| TC-CONC-02 | 写事务中途失败 | 业务修改、`rev` 与审计全部回滚 | 已通过 |
| TC-CONC-03 | 审计写入失败 | 业务操作整体回滚 | 已通过 |
| TC-CONC-04 | 归档期间并发修改 | 不产生数据不一致 | 未执行 |
| TC-CONC-05 | 负责人变更与修改并发 | 不允许旧负责人越权成功 | 已通过 |
| TC-CONC-06 | 每次写操作成功 | `meta.rev` 与任务 `rev` 按规则自增 | 已通过 |
| TC-CONC-07 | SQLite 连接跨线程使用 | 在任意线程创建、查询并关闭同一连接不抛出 `sqlite3.ProgrammingError`（FastAPI 同步依赖与路由可能落在不同 AnyIO 线程） | 已通过 |

### 4.7 数据库备份与恢复（TC-BACKUP）

| 编号 | 测试场景 | 预期结果 | 状态 |
|---|---|---|---|
| TC-BACKUP-01 | 未认证、任务管理员、任务负责人访问备份/恢复/操作接口 | 分别 401/403 | 已通过 |
| TC-BACKUP-02 | 管理员手工备份 | 生成 `backup/YYYY-MM/*.db` 有效快照，返回备份与成功操作记录，列表可查 | 已通过 |
| TC-BACKUP-03 | 修改数据后恢复备份 | 数据回滚到备份状态，自动生成 `pre_restore` 安全备份，操作历史保留且可查 | 已通过 |
| TC-BACKUP-04 | 恢复不存在/越界/非 `.db`/损坏/缺表/高版本备份 | 分别 404/422/409，活动数据库与当前登录不变 | 已通过 |
| TC-BACKUP-05 | 恢复旧版本备份 | 自动迁移到当前版本并保持可用 | 已通过 |
| TC-BACKUP-06 | 备份写入异常 | 返回 500 `backup_failed` 并记录失败操作 | 已通过 |
| TC-BACKUP-07 | 自动备份触发与配置 | 自动操作 `trigger=auto`、`actorName=system`；日期边界、默认/覆盖/非法配置正确 | 已通过 |
| TC-BACKUP-08 | 恢复独占门控 | 独占恢复等待在途访问结束，维护期间新共享访问等待 | 已通过 |
| TC-BACKUP-09 | 默认保留 30 天，成功自动备份后清理超期旧备份 | 超期旧备份与空月份目录被删，最新保留，操作记录 `removedBackups` 正确 | 已通过 |
| TC-BACKUP-10 | `BACKUP_RETENTION_DAYS=0` 关闭清理 | 即使备份时间很旧也保留，`removedBackups` 为空 | 已通过 |
| TC-BACKUP-11 | 离线上传合法 `.db` 备份 | 仅管理员可上传；返回 `upload-*.db`、`trigger=upload`、SHA-256 与版本正确；列表展示该备份，操作记录成功；可恢复该备份回滚数据 | 已通过 |
| TC-BACKUP-12 | 离线上传非法文件 | 空文件/损坏/高版本/超限分别 422/409/413；备份目录不残留临时文件与上传文件，记录失败操作 | 已通过 |

### 4.8 GitLab 数据迁移备份与恢复（TC-MIGRATE）

| 编号 | 测试场景 | 预期结果 | 状态 |
|---|---|---|---|
| TC-MIGRATE-01 | 未认证、任务管理员、任务负责人访问迁移导出/预览/恢复接口 | 分别 401/403 | 已通过 |
| TC-MIGRATE-02 | 管理员导出快照 | schema/version/counts/checksum 正确；不含 Token 明文、哈希、前缀等凭据字段；包含归档任务、删除用户、类型与审计 | 已通过 |
| TC-MIGRATE-03 | 快照校验失败（校验和、版本、Token 字段、无启用管理员、非法选择） | 返回 422/409，数据库不变并记录失败操作 | 已通过 |
| TC-MIGRATE-04 | 完全覆盖恢复 | 任务/类型/审计按快照恢复；快照外任务归档墓碑、用户软删除清 Token；同名用户保留 Token；`rev` 单调递增且恢复任务统一新 rev；安全备份与成功操作记录写入 | 已通过 |
| TC-MIGRATE-05 | 恢复后客户端增量同步 | `since=旧 rev` 可获取恢复任务与归档墓碑，缓存可正确移除已不在快照的任务 | 已通过 |
| TC-MIGRATE-06 | 选择覆盖仅任务与类型 | 用户/审计不变；任务负责人按用户名映射；本机缺失用户返回 422 `missing_snapshot_users` 并列出用户名 | 已通过 |
| TC-MIGRATE-07 | 合并导入 | 已存在用户/类型/任务跳过并保留本机修改；缺失项新增；审计按事件指纹去重追加；重复合并不产生重复审计 | 已通过 |
| TC-MIGRATE-08 | 当前管理员不在快照 | 预览警告 `actorActive=false`；恢复后该管理员 Token 失效，原同名管理员 Token 保留 | 已通过 |
| TC-MIGRATE-09 | 离线快照恢复 | 省略 `commit_id` 的恢复成功，操作记录 `trigger=upload`、`gitlabCommitId=null`；带 `commit_id` 仍为 `trigger=gitlab` | 已通过 |
| TC-MIGRATE-10 | 校验和数值往返兼容 | 含整数工时（`5.0`）的导出快照经浏览器 JSON 往返变为 `5` 后校验通过；旧版按浮点计算的校验和经往返后仍通过；篡改工时后拒绝 | 已通过 |

### 4.9 帮助与反馈（TC-HELP / TC-FEEDBACK）

| 编号 | 测试场景 | 预期结果 | 状态 |
|---|---|---|---|
| TC-HELP-01 | 帮助查询与权限 | 未认证 401；普通用户可查看（初始 `help:null`）；非系统管理员保存 403；系统管理员保存成功、更新生效并写 `help.update` 审计与 `rev` | 已通过 |
| TC-HELP-02 | 帮助无变化与校验 | 标题/正文无变化不增 `rev`/不写审计；空白标题/正文、超长、未知字段返回 422；审计不保存整篇 Markdown | 已通过 |
| TC-HELP-03 | 系统管理员姓名展示脱敏 | 帮助 `updatedByName`、反馈 `authorName`（含按“系统管理员”检索）、反馈审计 `actorName`、备份操作 `actorName`、迁移快照 `createdBy`、任务历史操作人均显示“系统管理员”，不出现具体用户名 | 已通过 |
| TC-FEEDBACK-01 | 创建、列表与分页检索 | 创建成功并写审计/`rev`；其他用户可见；按 `created_at DESC, id DESC` 排序；分页统计正确；关键字、提出人、UTC 日期范围、状态过滤正确；`%`/`_` 按字面匹配；非法日期/范围 422 | 已通过 |
| TC-FEEDBACK-02 | 作者编辑与越权 | 作者修改成功并写字段级审计；非作者及系统管理员编辑他人留言 403；无变化不增 `rev`；已关闭仍可编辑且状态不变；已删除 404 | 已通过 |
| TC-FEEDBACK-03 | 管理员关闭/重开/删除 | 普通用户与任务管理员 403；系统管理员关闭/重开成功并记录 `closedAt/closedBy` 与审计；重复操作无变化；删除后列表隐藏、后续操作 404；审计动作序列完整 | 已通过 |
| TC-FEEDBACK-04 | 校验与管理审计查询 | 空白/超长/缺字段/未知字段 422；`/admin/audit?entity_type=feedback` 仅系统管理员可查并返回反馈审计 | 已通过 |
| TC-MIG-05 | 迁移 `005_help_feedback.sql` | 保留既有审计行与实体引用；版本升至 5；新表可写；`audit_log` 接受 `help`/`feedback`；`foreign_key_check` 无违规；重复启动幂等 | 已通过 |

## 5. 测试执行方式（实际）

- 在 `ccteamtask/` 目录执行 `.\.venv\Scripts\python.exe -m pytest -q`（依赖安装见 [`development-guide.md`](development-guide.md) 第 5 节）。
- 权限矩阵通过表驱动单元测试覆盖 `app/permissions.py`；API 流程通过 FastAPI TestClient + 临时 SQLite 集成测试覆盖。
- 每个测试使用独立临时数据库与独立测试用户数据，不依赖真实环境；`conftest.py` 通过 `DB_PATH` 指向临时目录并在测试后清理。
- `test_http_smoke.py` 启动真实 uvicorn 子进程验证 HTTP 与 CORS 行为；`test_config.py` 覆盖 `.env` 解析、环境变量优先、默认数据库路径（`ccteamtask/data/ccteamtask.db`）及连接时自动创建父目录。
- 依赖与命令以 `ccteamtask/pyproject.toml` 与 [`development-guide.md`](development-guide.md) 为准。

## 6. 测试执行结果

| 测试编号范围 | 实际结果 | 测试状态 | 问题说明 |
|---|---|---|---|
| TC-AUTH-01 至 TC-AUTH-09 | 无 | 已通过 | `test_auth.py`（含 CLI init-admin/reset-admin/delete-admin、Token 生命周期、307/409 保护） |
| TC-PERM-01 至 TC-PERM-13、TC-MIG-03/04 | 无 | 已通过 | `test_permissions.py`（表驱动）+ `test_tasks.py` + `test_migrations.py`（统一 ID 格式、父子引用、审计重映射与幂等） |
| TC-ASSIGN-01 至 TC-ASSIGN-04 | 无 | 已通过 | `test_assign.py` |
| TC-AUDIT-01 至 TC-AUDIT-04 | 无 | 已通过 | `test_tasks.py`（审计仅追加、diff、历史倒序、无修改入口） |
| TC-ARCH-01 至 TC-ARCH-09 | 无 | 已通过 | `test_tasks.py`（整树同批、单条审计含数量、恢复父删 409、权限过滤、彻底删除子树/归档后代/审计/校验与权限） |
| TC-CONC-01 至 TC-CONC-07 | 无 | 部分通过 | `TC-CONC-01` 顺序模拟冲突、`TC-CONC-04` 未单独执行；其余通过（含事务回滚、负责人变更后旧负责人越权 403、`meta.rev` 校验、`test_db.py` 跨线程连接创建/查询/关闭） |
| TC-BACKUP-01 至 TC-BACKUP-12 | 无 | 已通过 | `test_backup.py`（权限、手工备份、离线备份上传与拒绝/超限、恢复回滚、校验拒绝、旧版本迁移、失败记录、自动调度辅助与配置、维护门控、按天清理与关闭清理） |
| TC-MIGRATE-01 至 TC-MIGRATE-10 | 无 | 已通过 | `test_migration.py`（权限、快照导出排除凭据、校验与选择拒绝、完全覆盖/合并/选择覆盖、离线快照触发标记、校验和数值往返兼容、增量同步墓碑、管理员 Token 失效、安全备份与操作记录） |
| TC-HELP-01 至 03、TC-FEEDBACK-01 至 04、TC-MIG-05 | 无 | 已通过 | `test_help_feedback.py`、`test_migrations.py`、`test_backup.py`、`test_migration.py`（帮助权限/保存/无变化/校验/审计，反馈分页检索/作者编辑/管理员管理/审计，管理员姓名脱敏，`005` 迁移保留审计） |

## 7. 通过标准

- 权限矩阵全部单元格测试通过；认证、Token 生命周期、指派、审计、归档恢复、并发场景全部通过。
- 后端测试通过，核心功能有可追溯的实际代码与测试证据（设计方案第十五、十六章）。
- 未满足当前里程碑验收标准不进入下一阶段。

## 8. 风险与限制

- `TC-CONC-01` 为顺序模拟同 `base_rev` 冲突（验证返回 409 并附最新行），未做真实双线程并发；`TC-CONC-04`（归档期间并发修改）未单独执行。
- 测试在 Windows、Python 3.12.4、pytest 9.2.0 下执行；其他操作系统/Python 版本组合未验证。
- 生产部署相关项（反向代理/HTTPS、生产环境每日定时自动备份的真实等待触发、部署日志检查）不在 pytest 覆盖范围，尚未实操验证；备份/恢复 API 已在临时 SQLite 数据库验证。
- 备份恢复未做大数据量耗时/超时与真实并发 HTTP 请求下的恢复压测；门控行为由线程单元测试验证。
- GitLab 数据迁移测试使用导出的真实快照与本地 SQLite 执行，未连接真实 GitLab 仓库；GitLab Token/CORS/文件大小上限与真实浏览器端备份恢复需在 DSH 宿主内手工验收。
- 前端 DSH 宿主内界面手工验收尚未执行，见 [`../../dsh-ccteamtask/docs/test-plan.md`](../../dsh-ccteamtask/docs/test-plan.md)。
- 无性能/压力测试；SQLite 单进程并发能力未做压测评估。

## 9. 参考资料

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)
- [`../../docs/ai/testing-standards.md`](../../docs/ai/testing-standards.md)
- [`../../docs/ai/coding-standards.md`](../../docs/ai/coding-standards.md)
- [`functional-requirements.md`](functional-requirements.md) — 后端功能需求
- [`api-design.md`](api-design.md) — API 设计（权限、错误码与并发语义）
- [`database-design.md`](database-design.md) — 数据库设计
- [`security.md`](security.md) — 后端安全设计
- [`development-guide.md`](development-guide.md)
- [`../../dsh-ccteamtask/docs/test-plan.md`](../../dsh-ccteamtask/docs/test-plan.md) — 前端测试计划

## 10. 变更记录

| 日期 | 变更内容 |
|---|---|
| 2026-12-22 | 初始创建：按模块拆分自原通用测试计划，覆盖后端认证、权限、指派、审计、归档、并发场景（代码未实现，全部用例未执行） |
| 2026-12-22 | M0–M3 实现后同步：更新实际执行方式、结果（67 passed）与未执行/部分执行项 |
| 2026-12-22 | 补充后端功能需求、架构、安全、API 设计、数据库设计文档并同步参考资料 |
| 2026-12-24 | 新增在线备份/恢复 API 与自动调度：补充 TC-BACKUP 场景、执行结果（83 passed）与未验证项 |
| 2026-12-24 | 新增旧备份自动清理（`BACKUP_RETENTION_DAYS`）：补充 TC-BACKUP-09/10、执行结果更新（85 passed） |
| 2026-12-24 | 统一任务内部 ID（`004_unify_task_ids.sql`）：补充 TC-MIG-04、ID 格式断言；执行结果更新（86 passed） |
| 2026-12-24 | 归档任务彻底删除：补充 TC-ARCH-07/08/09、API 与安全约束；执行结果更新（98 passed） |
| 2026-12-24 | 备份恢复页支持离线上传数据库备份与离线迁移快照：补充 TC-BACKUP-11/12、TC-MIGRATE-09；执行结果更新（100 passed） |
| 2026-12-24 | 修复 GitLab 备份快照恢复校验和不匹配：补充 TC-MIGRATE-10；执行结果更新（101 passed） |
| 2026-12-29 | 修复同步依赖跨线程使用 SQLite 连接异常（`check_same_thread=False`）：新增 TC-CONC-07 与 `test_db.py`；执行结果更新（119 passed） |
| 2026-12-30 | 修复团队台账归档彻底删除问题：彻底删除改为仅作用于目标已归档子树（子任务不影响父/兄弟、父任务连同子任务）；更新 TC-ARCH-07；执行结果更新（128 passed） |
