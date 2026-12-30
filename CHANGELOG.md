# 变更记录（CHANGELOG）

本文档只记录有依据的实际变更；尚未实现的功能不在此登记为已完成。

## 2026-12-30（台账助手对话区支持拖拽调整高度）

### 前端（dsh-ccteamtask）

- `LedgerChatPanel.tsx`：对话区展开态顶部新增拖拽条（`role="separator"`，中文/英文提示 `chat.resize`），指针拖拽（鼠标/触摸）实时调整高度并限制在最小 160px 至“主容器高度 - 160px”；聚焦拖拽条后按 ↑/↓ 键每次调整 24px；调整结果按当前用户保存到 `dsh-ccteamtask:chat-height`（经 `userStorage` 隔离），折叠态隐藏拖拽条并保持保存高度，再次展开恢复。
- `styles.ts`：`.tl-chat` 高度改用 `--tl-chat-height` 自定义属性（默认仍为 `clamp(260px, 34vh, 360px)`）并增加 `max-height: calc(100% - 120px)` 兜底，新增 `.tl-chat-resizer` 拖拽条及悬停/聚焦/拖拽激活样式；中英文词典新增 `chat.resize`。
- 文档同步：更新前端功能需求 §7.3、架构、设计概览、开发指南、测试计划（新增 `TC-UI-CHAT-18`）、使用帮助与模块 README。

### 验证与未执行

- 已通过：`node build.mjs` 构建通过并产出 `lib/client.js`；临时断言自检覆盖高度钳制（正常值、低于下限、高于上限、恰好边界与极小主容器）6 组用例，全部通过并已清理临时文件。
- 未执行：DSH 宿主内界面手工验收（`TC-UI-CHAT-18` 拖拽/方向键/持久化/折叠还原/窗口变矮）、前端自动化测试（项目无测试框架）。后端无改动，无需重启后端；前端产物已更新，需重新加载/重启 DSH 生效。

## 2026-12-30（帮助文档前端本地缓存与打开时更新检查）

### 前端（dsh-ccteamtask）

- 新增 `src/client/team/helpCache.ts`：`HelpDoc` 类型、缓存解析校验（缺失或结构非法视为无缓存）、按用户隔离键 `dsh-ccteamtask:help-doc:u<userId>` 读写与清除、新旧文档差异判断（标题/正文/更新人/更新时间，含服务端无文档场景）。
- `HelpPanel.tsx`：进入帮助子页先读取本地缓存并立即展示；在线时调用 `GET /api/v1/help` 检查服务端文档，有变化才更新展示与缓存；未连接后端（`online=false`）跳过请求展示缓存并提示，请求失败且有缓存时展示缓存与提示、无缓存时展示错误信息；系统管理员保存成功后同步更新缓存；移除不再使用的 `useCallback` 导入。
- 文档同步：更新设计方案 §7.5/§11.1/§11.2、前端功能需求/架构/安全/开发指南/设计概览/测试计划（新增 `TC-UI-HELP-06`、`TC-UI-HELP-07`）/使用帮助、前后端与根 README。

### 验证与未执行

- 已通过：`node build.mjs` 构建通过并产出 `lib/client.js`；临时断言自检覆盖 `parseCachedHelp` 合法/空/非法 JSON/缺字段与 `isHelpChanged` 同/异/空文档比较，全部通过并已清理临时文件。
- 未执行：DSH 宿主内界面手工验收（`TC-UI-HELP-06`/`TC-UI-HELP-07` 等）、前端自动化测试（项目无测试框架）。后端无改动，无需重启后端；前端产物已更新，需重新加载/重启 DSH 生效。

## 2026-12-30（修复团队台账归档与彻底删除问题）

### 后端（ccteamtask）

- `task_service.purge_task`：彻底删除由“按 `delete_batch` 整批删除”改为仅删除目标本身及其全部已归档后代（后代优先）。删除子任务只影响该子任务，不再牵连同批次的父任务与兄弟任务；删除父任务仍连同其下全部已归档子任务一并删除。
- 测试：更新 `test_purge_archived_child_only_removes_itself_and_parent_removes_subtree`（根+2 子任务归档后删子任务 `purgedCount=1` 且父/兄弟保留，再删父任务 `purgedCount=2`）；后端 `pytest -q` **128 passed**。

### 前端（dsh-ccteamtask）

- `teamStore`：新增 `removeCachedSubtree`；`archiveTeamTask` 归档成功后同步移除缓存中目标及其全部后代（服务端整树归档只返回根任务 DTO）；`purgeTeamTask` 彻底删除后移除缓存中目标子树；`restoreTeamTask` 成功后执行 `fullSync()` 带回同批次子任务。
- `TeamLedgerView`：刷新按钮由增量同步改为 `syncNow(true)` 强制全量同步，清空并重建本地团队缓存，清除已归档/彻底删除任务的残留。
- 文档同步：更新设计方案 §9.6/§12/§16.5、前后端功能需求/架构/API/安全/开发指南/测试计划/使用帮助/设计概览。

### 验证与未执行

- 已通过：后端 `pytest -q` 128 passed（需在测试环境清空 `BACKUP_DIR` 以避开本机 `.env` 的 `data/backup` 配置）；前端 `node build.mjs` 构建通过并产出 `lib/client.js`。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（项目无测试框架）。后端与前端产物均有改动，需重启后端服务并重新加载/重启 DSH；旧缓存中已残留的孤立任务可在团队台账点击“刷新”强制全量同步清除。

## 2026-12-29（修复台账助手发送后立即弹出历史确认弹窗）

### 前端（dsh-ccteamtask）

- `LedgerChatPanel.tsx`：发送消息前记录当前会话最后一个 `turn/end` 的 `seq` 作为基线（`handledTurnRef`），轮次结果解析只处理本次发送之后结束的轮次；修复恢复历史会话后首次发送时，历史轮次的助手动作块被误判为本次结果而立即弹出上次确认弹窗，以及取消该历史弹窗后本次确认不再弹出的问题。

### 验证与未执行

- 已通过：`node build.mjs` 构建通过（`lib/client.js` 已更新）。
- 未执行：DSH 宿主内界面手工验收（恢复历史会话后发送新任务请求不再弹出历史确认弹窗、本次推理结束正常弹出本次确认弹窗）、前端自动化测试（项目无测试框架）。后端无改动。前端产物已修改，需重新加载/重启 DSH 生效。

## 2026-12-29（系统管理员姓名统一展示为“系统管理员”）

- 后端新增 `app/display.py`：`display_user_name` / `actor_display_name` 按角色返回“系统管理员”；帮助更新人、反馈提出人（含按“系统管理员”筛选）、审计操作人、任务历史操作人、备份/迁移操作记录与快照创建人统一脱敏；旧备份操作记录在查询时按用户当前角色脱敏。
- 前端新增 `userDisplay.ts` 的 `displayUserName`，应用于工作台顶部用户信息、团队/归档当前用户、用户管理列表与提示、任务负责人/历史、分配、备份恢复当前管理员与快照创建人、助手团队动作；用户管理编辑系统管理员姓名时输入框不回显原名，留空表示不修改。
- 测试：新增管理员姓名脱敏用例，更新备份/帮助/迁移断言；后端 `pytest -q` **128 passed**；前端 `node build.mjs` 构建通过。
- 文档：更新用户帮助文档、前后端功能需求/安全/架构/测试计划、设计方案与 README。

## 2026-12-29（新增“帮助与反馈”功能迭代）

### 后端（ccteamtask）

- 迁移 `app/migrations/005_help_feedback.sql`：新增 `help_document`（单行 `id=1` 全局文档）与 `feedback`（反馈留言，含状态、作者快照、关闭与软删除字段）及索引；重建 `audit_log` 将实体类型扩展为 `task/user/task_type/help/feedback`，保留既有审计行。
- 权限与认证：`permissions.py` 新增 `can_manage_help`、`can_manage_feedback`（仅 `system_admin`）与 `can_edit_feedback`（仅作者且未删除）；`auth.py` 新增 `require_feedback_admin`。
- 模型/服务/路由：新增 `HelpUpdate`、`FeedbackCreate`、`FeedbackUpdate`；新增 `help_service.py`、`feedback_service.py`、`routes/help.py`、`routes/feedback.py` 并注册；`GET /api/v1/help`、`PATCH /api/v1/admin/help`、`GET/POST /api/v1/feedback`、`PATCH /api/v1/feedback/{id}`、`POST /api/v1/feedback/{id}/close|reopen`、`DELETE /api/v1/feedback/{id}`；反馈支持分页及关键字/提出人/UTC 日期/状态检索（LIKE 转义）；写操作同事务完成权限、修改、`rev` 自增与审计，无变化/重复状态不增 `rev`；反馈软删除。
- 审计查询 `entity_type` 扩展支持 `help`/`feedback`；帮助审计仅记录标题变化与内容长度，不保存整篇 Markdown。
- 测试：新增 `tests/test_help_feedback.py`，更新迁移/备份测试版本断言并新增 `005` 迁移保留审计测试；后端 `pytest -q` **127 passed**。

### 前端（dsh-ccteamtask）

- 新增 `HelpFeedbackView.tsx`、`HelpPanel.tsx`、`FeedbackPanel.tsx`：工作台最后新增“帮助与反馈”标签页，含“帮助”“反馈”子页；帮助使用 `MarkdownText` 安全渲染，系统管理员可上传 `.md`/`.markdown` 到编辑区预览后保存或手工编辑；反馈支持提交、分页、关键字/提出人/日期/状态筛选、作者行内编辑、系统管理员关闭/重新打开/删除（二次确认）；离线禁用写操作。
- `WorkbenchRoot.tsx` 接入标签（始终最后，未登录显示登录提示）；`teamStyles.ts` 补充子标签、编辑器、反馈卡片与分页样式；`api-types.ts` 由最新 OpenAPI 重新生成。
- 文档同步：更新设计方案 §1.4/§7.5/§11.1、前后端功能需求/架构/API/数据库/安全/测试计划/开发指南/README。

### 验证与未执行

- 已通过：后端 `.\.venv\Scripts\python.exe -m pytest -q` **127 passed**；前端 `node build.mjs` 构建通过并产出 `lib/client.js`（模块 ID `dsh-ccteamtask`）。
- 未执行：DSH 宿主内界面手工验收（`TC-UI-HELP-*`/`TC-UI-FEEDBACK-*`）、前端自动化测试（项目无前端测试框架）、生产部署与真实 GitLab 联调；需重启后端服务以加载迁移 `005` 与新路由。

## 2026-12-29（修复同步依赖跨线程使用 SQLite 连接异常）

### 后端（ccteamtask）

- `app/db.py`：`sqlite3.connect` 增加 `check_same_thread=False`。FastAPI 同步依赖 `get_db`、`get_current_user` 与同步路由均在 AnyIO 线程池执行，进入/退出依赖及路由处理可能落在不同线程，默认线程检查会在请求返回后的清理阶段 `conn.close()` 抛出 `sqlite3.ProgrammingError` 并记录 ASGI ERROR。每个请求独占连接并按顺序使用，不存在同一连接并发访问，SQLite serialized 线程模式下可安全跨线程使用；未引入 SQLAlchemy，保持设计方案排除约束。
- 测试：新增 `tests/test_db.py` 跨线程执行查询并关闭连接的回归用例；后端 `pytest -q` **119 passed**。

### 验证与未执行

- 已通过：后端 `python -m pytest -q` 119 passed（含新增回归用例与真实 uvicorn HTTP 冒烟）。
- 未执行：生产环境并发请求下复现验证；前端无改动，无需构建与 DSH 手工验收。

## 2026-12-28（台账助手扩展支持团队台账操作）

### 前端（dsh-ccteamtask）

- 动作协议：`chat/protocol.ts` 支持 `ledger: "personal" | "team"`（省略按个人兼容）与团队专用 `assign`、`move` 动作；一次回复仅处理一个台账动作块。
- 双台账快照与提示词：`chat/context.ts` 支持 `scope` 隔离个人/团队快照缓存（团队键 `dsh-ccteamtask:chat-snapshot-team:<sessionId>`）、`summaryOnly` 仅摘要模式与双台账提示词；按用户文本中的台账意图裁剪明细；团队快照仅附加任务类型与可指派用户姓名；隐私提示更新为双台账快照说明。
- 团队动作：新增 `chat/teamActions.ts`，复用 `team/perm.ts` 提示做确认前校验（字段长度/日期/工时/状态/已完成规则/任务ID唯一性/负责人可指派/上级防环/无变化），支持创建、修改、批量修改、指派、移动上级、归档（父子折叠与子树计数）；执行使用计划阶段 `rev` 作为 `base_rev`，逐条调用 `teamStore` API，409 刷新缓存并停止，失败返回已成功数量。
- 面板与接线：`LedgerChatPanel` 读取团队缓存并生成双台账快照，确认弹窗显示台账来源、团队归档文案/后代数量、指派/移动前后值，执行期间禁用按钮；`WorkbenchRoot` 传入 `identity`/`online`；提取 `team/teamRows.ts` 供团队视图、提醒与助手复用。
- 文档同步：更新设计方案 §1.4 局部例外说明与 §11.1/11.2、前端功能需求、架构、安全、开发指南、测试计划（新增 `TC-UI-CHAT-09`～`16`）、前后端 README、新增模块决策 `dsh-ccteamtask-0010` 并更新决策索引。

### 验证与未执行

- 已通过：`node build.mjs` 构建通过（`lib/client.js` 已更新，模块 ID 为 `dsh-ccteamtask`）；临时断言自检覆盖协议解析、快照缓存隔离/`summaryOnly`、双台账提示词、团队规划（创建/修改/批量/指派/移动/归档/权限/无变化/防环）与执行前置校验，全部通过并已清理自检文件。
- 未执行：DSH 宿主内界面手工验收（`TC-UI-CHAT-09`～`16`）、前端自动化测试（项目无前端测试框架）。后端无改动，无需重启后端。

## 2026-12-28（新增基于 ccteamtask 后端的插件开发指南）

### 文档

- 根目录新增 `plugin-development-guide.md`：面向自定义插件开发者与 AI 编程助手的初始投喂材料，整理后端数据模型、认证与权限、台账与任务类型业务字段需求、任务ID/延期/归档规则、完整 API 规范、错误码、同步与 409 冲突处理、用户/Token/备份迁移接口、插件实现建议与 AI 编程检查清单。
- `README.md` 文档入口补充插件开发指南链接。

### 验证与未执行

- 已通过：核对后端实际代码与模块文档（`models.py`、`permissions.py`、`task_service.py`、`task_type_service.py`、`user_service.py`、`api-design.md`、`database-design.md` 等）；校验指南内本地相对链接路径存在。
- 未执行：后端 `pytest` 未重跑（本次无后端代码改动）；无前端代码改动与前端构建。

## 2026-12-25（团队台账任务编辑抽屉保存成功后关闭）

### 前端（dsh-ccteamtask）

- `TaskDrawer.tsx`：编辑模式点击保存修改成功后调用 `onClose()` 关闭抽屉（原先只更新缓存并保留“已保存”提示）；保存失败（校验错误、离线、无权限、父任务异常、409 冲突、服务不可用等）不关闭抽屉并显示错误/冲突信息，保留草稿供重试。
- 文档同步：更新设计方案 11.1、前端功能需求 §5.2、开发指南、测试计划（新增 `TC-UI-TEAM-18`）与本变更记录。

### 验证与未执行

- 已通过：`node build.mjs` 构建通过（`lib/client.js` 已更新）。
- 未执行：DSH 宿主内界面手工验收（`TC-UI-TEAM-18`）、前端自动化测试（项目无前端测试框架）。后端无改动。

## 2026-12-25（团队台账编辑抽屉切换上级自动同步任务类型与任务ID）

### 前端（dsh-ccteamtask）

- `TaskDrawer.tsx`：编辑模式下“上级任务”下拉选择新上级后，按新上级 `taskType` 同步任务类型，并以 `suggestTeamTaskId(新类型, 新上级ID, tasks, 当前任务ID)` 重算任务 ID 输入框建议值（排除当前任务自身）；选择“无（根任务）”时保留当前任务类型并按根任务规则重算任务 ID；仅更新表单草稿，仍可手动修改后保存。
- 文档同步：更新设计方案 11.1、前端功能需求 §5.2、架构、开发指南、测试计划（新增 `TC-UI-TEAM-17`）、前端 README、模块决策 0001 与本变更记录。

### 验证与未执行

- 已通过：`node build.mjs` 构建通过（`lib/client.js` 已更新）。
- 未执行：DSH 宿主内界面手工验收（`TC-UI-TEAM-17`）、前端自动化测试（项目无前端测试框架）。后端无改动。

## 2026-12-25（团队台账任务移动：修改上级任务）

### 后端（ccteamtask）

- 放开设计方案 1.4 原排除项“任务移动改 parent”（详见公共决策 `docs/decisions/0004-task-move.md`）：新增 `TaskMoveBody`（`{base_rev, parent_id}`，`parent_id=null` 表示移到根）、权限纯函数 `permissions.can_move`（`can_modify` 目标任务且对新上级满足 `can_create_child`，移到根需 `can_create_root`）、服务 `task_service.move_task` 与路由 `POST /api/v1/tasks/{task_id}/move`。
- 移动校验：目标任务不存在/已归档 404 `task_not_found`；新上级不存在 404 `parent_not_found`；新上级已归档 409 `parent_archived`；移入自身或后代 409 `invalid_parent`；无权限 403 `forbidden`；`base_rev` 不匹配 409 `rev_conflict` 并附最新任务；与当前上级相同无变化直接返回（不增 `rev`、不写审计）。
- 成功写入：同一事务内校验权限、更新目标任务 `parent_id`（子树随根节点整体移动）、自增全局 `rev`（`WHERE id=? AND rev=?`）、写 `update` 审计 `changes={"parent_id":[旧,新]}`；不修改 `code`、不级联子任务编号；`PATCH /tasks/{id}` 继续拒绝 `parent_id`（422）。
- 测试：新增 `tests/test_move.py`（成功/审计/子树/无变化/409、移到根与权限矩阵、非法上级与归档、参数校验与 PATCH 隔离），`tests/test_permissions.py` 增加 `can_move` 表驱动单测；后端 `pytest -q` **118 passed**。

### 前端（dsh-ccteamtask）

- `teamStore.ts` 新增 `moveTeamTask(taskId, baseRev, parentId)` 调用 `POST /api/v1/tasks/{id}/move` 并用响应 DTO 更新缓存；`api-types.ts` 由最新 OpenAPI 重新生成（新增 `TaskMoveBody`、`/api/v1/tasks/{task_id}/move` 及既有 `/admin/backups/upload` 路径）。
- `TaskDrawer.tsx` 编辑模式“上级任务”由只读改为有修改权限时可选：候选上级排除任务自身与后代并按 `canCreateChildHint` 过滤，当前上级始终保留，“无（根任务）”选项按 `canCreateRootHint` 或当前已是根任务显示；无修改权限保持只读。保存时若上级变化先调用 `moveTeamTask` 并推进 `base_rev`，再调用 `patchTeamTask` 保存其余业务字段；移动失败展示服务端错误，409 刷新缓存与 `base_rev` 并保留草稿；历史页签 `parent_id` 显示为字段「上级任务」。
- 文档同步：更新设计方案（1.4、6.2、8.2、9.4.1、9.9、10、11.1）、公共决策新增 `0004-task-move.md` 与决策/文档索引、后端功能需求/API/数据库/安全/开发指南/测试计划/设计概览/README、前端功能需求/架构/安全/开发指南/测试计划/设计概览/README/模块决策 0001。

### 验证与未执行

- 已通过：后端 `python -m pytest -q` 118 passed；前端 `node build.mjs` 构建通过（`lib/client.js` 已更新）；`api-types.ts` 由 OpenAPI 重新生成。
- 未执行：DSH 宿主内界面手工验收（含新增 `TC-UI-TEAM-16` 任务移动用例）、前端自动化测试（项目无前端测试框架）；后端历史遗留真实 GitLab/生产部署场景未验证。

## 2026-12-24（待办提醒负责人范围筛选）

### 前端（dsh-ccteamtask）

- `ReminderView.tsx`：待办提醒页工具栏提示语前新增“团队 / 本人”两个单选筛选按钮（默认“团队”）；“团队”显示负责人为所有人的全部叶子任务，“本人”仅显示负责人等于当前登录用户 `identity.name` 的叶子任务（未登录时为空）；筛选结果作用于全部内置与自定义分类的统计、计数与行渲染。
- `WorkbenchRoot.tsx`、`ReminderBar.tsx`：`ownerScope` 状态提升至工作台并同时传入待办提醒页与顶部提醒栏；`ReminderBar` 加载团队用户目录，按当前负责人范围（团队=所有人，本人=当前登录用户，未登录为空）同步计算 16 项顶部统计。
- `locales/zh.json`、`locales/en.json`：新增 `reminder.filter.team` / `reminder.filter.personal`（中文“团队 / 本人”，英文 “Team / Self”）。
- 文档同步：更新前端功能需求 §7.2、架构、开发指南、测试计划（新增 `TC-UI-REMIND-06`）、前端 README 与本变更记录。

### 验证与未执行

- 已通过：`node build.mjs` 构建通过（`lib/client.js` 已更新）；`npx tsc --noEmit` 无本次改动相关类型错误。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（项目无测试框架）。后端无改动。

## 2026-12-24（待办提醒页面设置顶部配置区紧凑布局）

### 前端（dsh-ccteamtask）

- `TopBarSettingsSection.tsx`：顶部统计与提醒配置区改为紧凑单页布局——统计项 16 项由纵向逐行列表改为 4 列紧凑网格（已选 chip 内联 ↑ ↓ 调整顺序）；提醒头改为单列折叠列表，默认折叠仅显示标题输入、字数、按钮数量徽标、↑ ↓ 与删除，点击 ▸ 展开后才显示提示按钮行与“新增提示按钮”；“恢复默认 / 保存顶部栏配置”移至配置区标题栏右侧，校验错误紧随标题栏下方，避免滚动多页完成设置与提交；新增提醒头自动展开编辑，删除当前展开项时自动收起；草稿校验、保存逻辑与 `topBarConfig` 数据结构不变。
- `styles.ts`：重写 `.tl-topbar-*` 样式为紧凑网格/折叠行/紧凑输入高度（26px），移除旧纵向统计列表样式；窄屏（≤720px）统计网格降为 2 列；全部沿用现有语义 token。
- `locales/zh.json`、`locales/en.json`：`topBarSettings.groupsHint` 补充点击 ▸ 展开编辑说明，新增 `topBarSettings.buttonCount` 与 `topBarSettings.toggleGroup`。
- 文档同步：更新前端功能需求 §7.2、架构、开发指南、测试计划 `TC-UI-REMIND-04` 与本变更记录。

### 验证与未执行

- 已通过：`node build.mjs` 构建通过（`lib/client.js` 已更新）；用户已在实际界面验证布局效果。
- 未执行：前端自动化测试（项目无测试框架）。后端无改动。

## 2026-12-24（个人台账助手提示词与台账快照裁剪）

### 前端（dsh-ccteamtask）

- 重写 `src/client/chat/context.ts` 快照与提示词组装：取消默认 `12000` 字符【台账明细】全量数组与每 6 轮全量重发；每轮始终发送全量统计摘要（补充今天/本周/下周计划完成总数与未完成数）；按本轮意图识别字段/状态/延期/日期/列表/统计/修改，单任务或少量命中发送完整字段相关任务行（≤3000 字符 / 20 行），列表/筛选/批量修改发送核心字段投影（`t/ty/n/o/s/pd/ad/w/tg/dl`，≤3500 字符 / 60 行），统计类问题仅发送条件匹配摘要，模糊问题最多附带最近更新的 8 条核心行，寒暄仅发摘要；赋值尾部（`标记为/改为/设为` 等）不参与条件识别，避免把目标状态误判为筛选条件。
- 会话增量改为变化字段级：仅发送 `{new, changed, deleted}`（新任务核心行、已发送任务 `chg` 变化字段且清空为 `null`、删除任务ID，≤2000 字符）；无变化时仅提示“本轮相比上一轮快照无变化”；增量截断时提示新增/变更/删除总数并要求先缩小范围；快照缓存升级 `v2`（保存上次发送行用于计算变化字段；旧 v1 缓存自动失效；未发送的新任务下一轮继续作为新增提示）。
- 提示词约束同步更新：明细为裁剪视图、优先使用任务ID（t）作为 target、统计依据摘要、截断时批量/全量操作前必须先反问用户缩小范围；字段对照补充 `chg`。
- 文档同步：更新前端功能需求 §7.3、架构、开发指南、测试计划（新增 `TC-UI-CHAT-08`）、设计方案 §11.1、前端 README、新增决策 `dsh-ccteamtask-0009`、更新前端与根 docs 决策索引。

### 验证与未执行

- 已通过：`node build.mjs` 构建通过（`lib/client.js` 已更新）；临时断言自检覆盖单任务详细行、列表核心字段投影、统计条件匹配摘要、模糊最近更新、寒暄、本周实际完成匹配、批量截断与范围提示、增量新任务/变化字段/清空字段/删除/无变化、旧 v1 缓存失效与各段预算上限，全部通过（自检文件已清理）。
- 未执行：DSH 宿主内界面手工验收（需重新加载/重启 DSH 后按 `TC-UI-CHAT-08` 验证）、前端自动化测试（项目无测试框架）。后端无改动。

## 2026-12-24（个人台账助手原生对话框与模型选择修复）

### 前端（dsh-ccteamtask）

- 修复无法选择模型：日志确认插件 `apply` 时 `ctx.get('modelDirectories')` 为 `undefined`（模型目录服务由 `dsh-client-ui-model-selection` 异步挂载）。`src/client/index.ts` 新增 `createModelDirectoriesBridge(ctx)`，通过 `ctx.inject(['modelDirectories'], ...)` 获取并订阅服务释放，向界面暴露 `getSnapshot`、`subscribe`、`directoryFor`；`LedgerChatPanel.tsx` 订阅服务就绪状态，服务晚就绪时自动补绑已恢复会话，无历史会话时首次点击模型选择器按需创建/恢复会话。
- 原生样式模型选择器：新增 `src/client/views/ModelMenu.tsx`，对齐 DSH 原生 `ModelSelect`（根菜单模型/推理等级、提供方分组排序、模型数 > 4 时搜索与清除、推理档位过滤、打开时刷新目录、加载/错误/失败提供方重试、选中/等待态、失败提示不关闭菜单、键盘上下移动与 Esc、点击外部关闭、窄容器退化为图标）；`src/client/chat/model.ts` 扩展提供方排序、当前模型/推理等级解析、档位过滤与有序子序列搜索等辅助函数；中英文词典补充模型菜单文案。
- 原生对话框样式与功能：`LedgerChatPanel.tsx` 与 `styles.ts` 改为原生输入卡片（圆角面板、附件“+”圆按钮、语音 chip、模型选择器、圆形发送/停止按钮、输入框自适应高度）、用户右对齐气泡与独立附件标签、运行态 spinner、原生审批卡片（固定在输入卡片上方）与原生菜单材质技能菜单；新增 `src/client/views/MarkdownText.tsx` 安全渲染助手回复（标题、列表、表格、代码块、行内代码、引用、链接、分隔线，不使用 HTML 注入）与 `src/client/views/ChatIcons.tsx` 图标组件。
- 文档同步：更新前端功能需求 §7.3、架构、开发指南、测试计划（新增 `TC-UI-CHAT-06/07`）、设计方案 §11.1、前端 README、前端决策索引并新增 `dsh-ccteamtask-0008`；更新根 `docs/README.md` 决策索引。

### 验证与未执行

- 已通过：`node build.mjs` 构建通过（`lib/client.js` 已更新）；模型分组/搜索/推理档位与 Markdown 安全渲染临时断言自检通过（自检文件已清理）。
- 未执行：DSH 宿主内界面手工验收（需重新加载/重启 DSH 后按 `TC-UI-CHAT-06/07` 验证）、前端自动化测试（项目无测试框架）。后端无改动。

## 2026-12-24（团队/个人台账勾选级联、助手工作区、提醒提示与用户管理样式优化）

### 前端（dsh-ccteamtask）

- 父子勾选联动：`TaskLedgerView.tsx` 与 `TeamLedgerView.tsx` 勾选父任务时自动勾选其下全部后代任务，取消父任务时同步取消后代；团队台账仅级联可勾选任务，筛选/搜索时跳过被禁用的后代行。
- 台账助手会话工作区：`index.js` 宿主启动时确保 `~/.dsh/ccteamtask` 目录存在（修复 `workspace/invalid-path` 导致会话落入“未分组”）；`index.ts` 复用已有工作区时同步校正标题；中英文 `chat.workspaceTitle` 改为“团队台账”/“Team Ledger”。
- 待办提醒：`ReminderView.tsx` 工具栏统计口径提示语移至最左侧显示，右侧保留设置按钮；各分类横向滚动隐藏全宽原生滚动条并移除多余占位宽度，新增共用 `CompactHScroll` 滚动容器：仅在内容超出时于右下角显示短滚动条（约 180px，可拖动滑块或点击轨道定位），团队台账与个人台账同步改用该容器（保留纵向滚动条、移除表格容器多余的 240px 占位宽度），`styles.ts` 配套透明/圆角样式并移除旧全宽横向滚动条样式。
- 用户管理页面美化：`UsersAdminView.tsx` 复用既有 `tm-page`/`tl-toolbar`/`tm-alert`/`tm-card` 布局，拆分为创建用户、用户列表、用户管理审计三个卡片；用户表按百分比列宽布局（用户名列适中、操作列约 43% 宽）、角色/状态/Token 状态使用语义徽标、操作按钮单行紧凑排列，编辑态在对应列内输入，审计表限高滚动；`teamStyles.ts` 新增 `tm-actions-grid`。
- 团队台账刷新反馈：`TeamLedgerView.tsx` 刷新成功/失败的反馈显示在刷新按钮之后，文案精简为“已同步”/“Synced”，不再占用下方通知区。

### 验证与未执行

- 已通过：`node build.mjs` 构建通过（`lib/client.js` 已更新）；`node --check index.js` 通过。
- 未执行：DSH 宿主内界面手工验收（含重启/重载插件后确认台账助手新会话归属“团队台账”工作区）、前端自动化测试（项目无测试框架）。后端无改动。

## 2026-12-24（备份恢复页布局、操作反馈与自动刷新 GitLab 历史优化）

### 前端（dsh-ccteamtask）

- 布局重构：`BackupAdminView.tsx` 与 `teamStyles.ts` 将备份恢复页划分为“1. 数据库备份与恢复”“2. GitLab 数据迁移备份/恢复”两个场景卡片，数据库备份/上传按钮归入场景一标题栏，共用的“备份与恢复操作记录”移至两个场景之后并标注共用。
- 列表优化：备份列表、操作记录、GitLab 历史备份统一使用 `tm-list-scroll` 限高滚动与表头吸顶，表格采用 `table-layout: fixed` + 百分比列宽并支持长文本换行/省略，页面宽度自适应且记录多时不撑长页面。
- 操作反馈：顶部工具栏与反馈区移出滚动区固定可见；新增 `tm-alert` 醒目提示条（成功淡绿色主题、错误红色、预览结果中性信息样式），操作后跨页面滚动仍可直接看到结果。
- GitLab 历史自动刷新：页面挂载时若本地已保存完整 GitLab 配置，自动静默调用一次历史查询，无需手工点击“刷新历史”；配置不完整时静默跳过，手动刷新入口保留。
- 文档同步：更新前端功能需求 §6.2、架构、开发指南变更记录、插件 README 与测试计划（新增 `TC-UI-BACKUP-09/10`，状态未执行）。

### 验证与未执行

- 已通过：`node build.mjs` 构建通过（`lib/client.js` 已更新）。
- 未执行：DSH 宿主内界面手工验收（`TC-UI-BACKUP-09/10` 及既有备份恢复用例）、前端自动化测试（项目无测试框架）。后端无改动。

## 2026-12-24（决策与部署文档同步）

- 决策文档：新增公共决策 `docs/decisions/0003-offline-backup-upload.md` 与前端决策 `dsh-ccteamtask/docs/decisions/0007-backup-offline-upload.md`；修订公共决策 `0002`（离线快照、`trigger=upload`、校验和数值规范化与旧版兼容）、后端决策 `0001/0002`（离线备份上传接口、`python-multipart` 依赖、`backup_too_large` 错误码）；同步更新公共/后端/前端决策索引与设计概览决策列表。
- 后端依赖与部署文档：全项目技术栈与安装说明同步 `python-multipart>=0.0.9`，覆盖根 README、后端 README、设计方案 §4.2/§12.3 与 D13、设计概览、架构、编码规范、开发指南与部署指南；部署指南补齐依赖表、开发安装命令、wheelhouse 下载/安装命令、架构图标注与验证表；已重新验证 Windows 依赖集合下载与临时 venv 离线安装（成功导入 `fastapi`/`pydantic`/`uvicorn`/`multipart`，`python-multipart` 0.0.37）；Linux 交叉下载命令已同步加入该依赖，未重新执行。
- 其他实施文档：修正后端设计概览“不提供备份上传接口”过期表述，补充离线备份上传、离线迁移快照、校验和兼容、整库恢复后 `rev` 回退与客户端全量同步说明；前端 README 补充备份恢复与 GitLab 数据迁移功能说明。
- 未执行项保持不变：DSH 宿主内界面手工验收、真实 GitLab 仓库联调、Docker/K8s/Linux systemd 部署验证均未执行。

## 2026-12-24（修复 GitLab 备份快照恢复校验和不匹配）

### 后端（ccteamtask）

- `migration_service.py`：校验和计算对数值做规范化（整数值浮点数转整数，`5.0` 与 `5` 等价），修复包含整数工时等 REAL 字段的快照经浏览器 `JSON.parse`/`JSON.stringify` 往返（`5.0` → `5`）后校验和不匹配的问题；校验同时兼容旧版按原始浮点值计算的校验和，并针对 `tasks[].workload` 与 `auditLogs[].changes.workload` 还原浮点后重算，已上传到 GitLab 的历史快照无需重新备份即可恢复；篡改数据仍返回 422 `invalid_snapshot`。审计指纹同用规范化 `_canonical`，合并恢复时 `5` 与 `5.0` 等价。
- 测试：`tests/test_migration.py` 新增 `TC-MIGRATE-10`（`5.0` 往返校验、旧版校验和兼容、篡改工时拒绝）；后端 `pytest -q` **101 passed**。

### 验证与未执行

- 已通过：后端 `pytest -q` 101 passed。
- 未执行：DSH 宿主内使用真实 GitLab 备份文件手工恢复验收。前端无改动；修改后端代码后需重启后端服务生效。

## 2026-12-24（数据库备份恢复后团队台账立即刷新修复）

### 前端（dsh-ccteamtask）

- `teamStore.ts`：`fullSync` 将 `lastRev` 设为服务端返回的 `data.rev`（不再取历史最大值，避免整库恢复后 `lastRev` 高于服务端 rev 导致后续增量同步长期漏数据）；`incrementalSync` 检测到 `data.rev < lastRev`（服务端 rev 回退，如管理员整库恢复）时自动改为 `fullSync()` 全量重建团队任务缓存并刷新用户目录与任务类型。
- `BackupAdminView.tsx`：整库恢复确认成功后立即执行 `syncNow(true)` 全量同步团队缓存，再刷新备份列表与操作记录，使团队台账及其他读取团队缓存的视图立刻显示备份版本数据。

### 验证与未执行

- 已通过：`node build.mjs` 构建通过（`lib/client.js` 已更新）。
- 未执行：DSH 宿主内界面手工验收（整库恢复后团队台账即刻变为备份版本）、前端自动化测试（项目无测试框架）。后端无改动。

## 2026-12-24（备份恢复页支持离线上传数据库备份与离线迁移快照）

### 后端（ccteamtask）

- 新增 `POST /api/v1/admin/backups/upload`（`backup_service.upload_backup`）：同步路由接收 `multipart/form-data` 的 `file` 字段（FastAPI `UploadFile`，`pyproject.toml` 增加 `python-multipart>=0.0.9`），分块写入 `<BACKUP_DIR>/YYYY-MM/` 隐藏临时文件并限制 512 MB；复用 `_validate_source` 校验完整性、版本（不高于当前代码）与核心表，通过后计算 SHA-256、设置 `0o600`、原子重命名为 `upload-YYYYMMDD-HHMMSS.db` 并记录 `type=backup, trigger=upload` 成功操作；空文件/损坏/缺表 422、高版本 409、超限 413，失败清理临时文件并记录失败操作；接口使用短连接认证（`require_backup_admin_detached`），上传期间不占用数据库连接。
- `migration_service.restore_snapshot` 操作记录触发方式按来源区分：带 `commit_id` 为 `gitlab`，省略 `commit_id`（离线快照）为 `upload`。
- 测试：`tests/test_backup.py` 新增离线备份上传权限/成功/列表/恢复与非法/超限拒绝用例；`tests/test_migration.py` 补充离线快照触发方式断言；后端 `pytest -q` **100 passed**。

### 前端（dsh-ccteamtask）

- `api.ts` 支持 `formData` 请求体与 `api.upload`（`FormData` 的 `file` 字段上传文件）。
- `gitlabMigration.ts` 新增 `readOfflineMigrationSnapshot`：读取本地迁移快照 JSON，兼容裸快照与导出接口 `{"snapshot": ...}` 包装，无效 JSON 抛 `GitLabError`。
- `BackupAdminView.tsx` 数据库区新增“上传备份文件”（隐藏 `.db` 文件选择，上传后提示备份 ID 并刷新列表与操作记录）；GitLab 迁移区新增“选择离线快照文件”，展示离线快照详情并复用恢复模式、数据域、校验预览、确认恢复与结果展示，与 GitLab 提交来源互斥，恢复请求 `commit_id` 为 `null`；操作记录/备份触发方式新增“离线上传”。
- 同步更新前后端功能需求、API 设计、架构、安全、开发指南、测试计划（后端新增 `TC-BACKUP-11/12`、`TC-MIGRATE-09`，前端新增 `TC-UI-BACKUP-07/08`，状态未执行）与旧测试数量说明；`api-types.ts` 无请求模型变化未重新生成。

### 验证与未执行

- 已通过：后端 `pytest -q` 100 passed；前端 `node build.mjs` 构建通过（`lib/client.js` 已更新）。
- 未执行：DSH 宿主内界面手工验收（离线上传数据库备份、离线迁移快照预览/恢复及 `TC-UI-BACKUP-07/08`）、前端自动化测试（项目无测试框架）。修改后端代码后需重启后端服务使新路由生效。

## 2026-12-24（台账助手对齐 DSH 宿主工具与审批）

### 前端（dsh-ccteamtask）

- `chat/context.ts` 调整台账助手提示词：移除“不要调用任何宿主工具”，允许调用 `web_search`/`web_fetch`/`pwsh` 等当前会话提供的工具查询外部网页、GitHub 等信息；台账修改仍仅通过最终回答末尾的 `ledger-actions` 动作块并经人工确认写入，禁止用工具直接修改台账数据；需要澄清时改用自然语言反问（不调用 `ask_user_question`）。
- `index.ts` / `WorkbenchRoot.tsx` / `LedgerChatPanel.tsx` 桥接并透传可选 `uiSession`：订阅当前台账会话的 `pendingInteractions`，在对话区显示工具审批条（含工具名、原因及“允许一次/拒绝”按钮，失败时显示错误提示）；运行态根据当前 turn 的 `tool/call`/`tool/result` 事件显示活跃工具名。
- 中英文词典新增 `chat.thinkingTool` 与 `chat.approval.*` 文案，`styles.ts` 新增审批条样式（仅使用宿主语义 token）。
- 新增模块决策 `dsh-ccteamtask-0006`，同步更新模块功能需求、架构、开发指南、测试计划（新增 `TC-UI-CHAT-01`～`04`，状态未执行）、插件 README 与决策索引。

### 验证与未执行

- 已通过：`node build.mjs` 构建通过（`lib/client.js` 已更新）。
- 未执行：DSH 宿主内界面手工验收（外部网页/GitHub 工具调用、审批条允许/拒绝、台账确认弹窗、自然语言反问）、前端自动化测试（项目无测试框架）；后端无改动。

## 2026-12-24（归档页支持个人台账与已归档任务彻底删除）

### 后端（ccteamtask）

- 新增 `DELETE /api/v1/archive/{task_id}`（`task_service.purge_task`）：仅允许彻底删除已归档团队任务，权限复用 `can_restore_subtree`（同归档/恢复）；按 `delete_batch` 整批并递归包含该批节点全部已归档后代，校验 `base_rev`，自增全局 `rev`，按后代优先顺序物理删除（避免自引用外键阻塞）并写 `purge` 审计（记录影响数量，审计保留）；返回 `{taskId, code, purgedCount}`；未归档 409 `task_not_deleted`、无权限 403、冲突 409 `rev_conflict`、不存在/已删除 404。
- `tests/test_tasks.py` 新增彻底删除用例（整批删除与审计/编号复用、批次外归档后代级联、校验与权限）；后端 `pytest -q` **98 passed**。
- 安全与设计约束同步：未归档任务与用户仍不物理删除；仅已归档任务允许按归档页规则彻底删除并保留审计。

### 前端（dsh-ccteamtask）

- `db.ts` 个人库新增 `archive` 表（`ArchivedPersonalTask { task, archivedAt, archiveBatch }`，旧文件缺失按空数组兼容）及 `archivePersonalTasks`/`restorePersonalArchive`/`purgePersonalArchive`；个人台账批量删除与对话助手删除改为移入归档，确认与成功提示说明可在归档页恢复；GitLab 同步不处理归档表。
- `teamStore.ts` 新增 `purgeTeamTask`；`ArchiveView.tsx` 合并展示团队归档与个人归档任务（按归档时间倒序），新增首列“任务来源”徽标区分团队台账/个人台账；支持恢复（团队沿用 409 处理，个人按归档批次恢复并拒绝父任务仍归档）、历史（仅团队）、彻底删除（均二次确认；团队整批删除并处理 409，个人递归删除归档后代）；离线时个人归档仍可读可操作，团队归档提示需在线。
- `api-types.ts` 由最新 OpenAPI 重新生成（新增 `DELETE /api/v1/archive/{task_id}` 及既有未生成管理接口路径）；中英文词典更新删除确认与成功提示文案。
- 同步更新前后端功能需求、API 设计、架构、安全、开发指南、测试计划、设计方案、AI 工作流程禁止事项与 CHANGELOG；`node build.mjs` 构建通过（`lib/client.js` 已更新）。

### 验证与未执行

- 已通过：后端 `pytest -q` 98 passed；前端 `node build.mjs` 构建通过。
- 未执行：DSH 宿主内界面手工验收（归档页双来源、个人归档恢复/彻底删除、团队彻底删除及 409 场景）、前端自动化测试（项目无测试框架）。彻底删除为不可恢复操作，需依赖二次确认与服务端权限校验。

## 2026-12-24（备份恢复页交互与加载可用性修复）

### 前端（dsh-ccteamtask）

- `styles.ts` 新增 `.tl-btn--danger:not(:disabled):hover` 规则，危险按钮悬停保持红色系背景，修复备份列表“恢复”按钮悬停时因通用 hover 覆盖背景而不可见的问题。
- `BackupAdminView.tsx` 快照详情“恢复模式”区块移除 `.tl-field` 包裹（避免 `.tl-field input` 100% 宽度撑开单选按钮与样式冲突），改用独立标题与纵向单选项布局，单选按钮 `width:auto; flex:none`。
- `BackupAdminView.tsx` 读取逻辑不再以可能过期的 `online` 标记提前报错，挂载时始终发起真实请求并用请求结果维护 `reachable` 可用状态（真正不可达才显示离线提示与禁用写操作）；“刷新”按钮不受在线标记限制，仅在加载中禁用。修复切换到备份恢复页显示“服务不可用”需手动刷新才正常的问题。
- 同步更新前端功能需求、测试计划（新增 `TC-UI-BACKUP-06`，状态未执行）、开发指南与 CHANGELOG。

### 验证与未执行

- `node build.mjs` 构建通过（`lib/client.js` 已更新）；DSH 宿主内界面手工验收（`TC-UI-BACKUP-06`）与前端自动化测试（项目无测试框架）未执行。后端无改动。
- 关于用户反馈的数据库备份恢复接口 500：仅在数据库副本上执行了当前代码的恢复回归（直接调用与 `TestClient`/本地 uvicorn HTTP 均为成功），未能复现原 500 异常，未确认线上实例的失败原因，未修改后端恢复逻辑。

## 2026-12-24（个人台账任务新增历史信息字段）

### 前端（dsh-ccteamtask）

- 新增 `src/client/taskHistory.ts`：按 `FIELD_ORDER`（除 `id/history`）对比字段差异并生成精简修改记录 `YYYY-MM-DD HH:mm 修改 字段：旧→新；…`（仅列实际变更字段，空值显示「空」，文本值超过 12 个字符截断加 `…`，状态走词典展示），提供追加与历史行/最新一条解析；旧数据缺失 `history` 按空串兼容。
- `TaskRecord` 新增持久化字段 `history`（17 个持久化字段）；`PERSONAL_COLUMN_IDS` 在 18 列后追加只读 `history` 列（团队台账仍使用 18 列 `COLUMN_IDS`，待办提醒列不变）。
- 写入接入：`useTaskInlineEdit`（行内编辑与完成补填弹窗）、`TaskDetailDrawer.removeTag`（删除标签联动）、`TaskLedgerView`/`ReminderView` 个人任务抽屉保存、`chat/actions.ts` 对话助手确认修改；新建任务历史为空。
- 展示：个人台账最右新增只读「历史信息」列（默认显示、可显隐/调宽，单元格显示最新一条、悬停标题显示全部），编辑抽屉底部新增完整历史只读区（最新在前，空时提示「暂无修改记录」）；中英文词典新增 `columns.history`、`history.action`、`history.emptyValue`、`history.empty`。
- 序列化兼容：`FIELD_ORDER` 追加 `history`（导入别名含「历史信息/修改历史」），导入导出、三向合并与个人 GitLab 同步自动携带；`PersonalDB.open` 为旧文件缺失的 `history` 补空串（不主动写回）；团队映射（`buildTeamRows`、`mapTeamTasksToRecords`、团队导入）与同步远端解析补齐 `history`。
- 文档同步：前端功能需求、架构、开发指南、测试计划（新增 `TC-LOCAL-13`，状态未执行）与 README、设计方案 11.1、根 README 与 CHANGELOG。
- 验证与未执行：`node build.mjs` 构建通过（`lib/client.js` 已更新）；`taskHistory` 临时打包断言自检 9 项通过（字段顺序、空值、12 字截断、等值不记录、追加与最新一条、旧数据兼容）；`tsc --noEmit` 仅存在项目原有无关类型报错、本次改动未新增错误；前端自动化测试（项目无测试框架）、DSH 宿主内界面手工验收（`TC-LOCAL-13`）与真实 GitLab 同步联调均未执行。后端与团队台账无改动。

## 2026-12-24（新增备份恢复页与 GitLab 数据迁移备份/恢复）

### 后端（ccteamtask）

- 新增 `app/routes/migrations.py` 与 `app/services/migration_service.py`：仅系统管理员可用的 `GET /api/v1/admin/migrations/export`、`POST /api/v1/admin/migrations/preview`、`POST /api/v1/admin/migrations/restore`；导出 `ccteamtask-team-snapshot` v1 快照（用户资料不含任何 Token 凭据、任务含归档、任务类型、审计日志、meta、计数与规范 JSON SHA-256 校验和）。
- 恢复支持 `overwrite`（完全覆盖）、`merge`（已存在跳过/缺失新增、审计按事件指纹去重追加、不删除本机数据）、`selective`（按 `users`/`tasks`/`audit` 数据域勾选）；用户按用户名匹配并保留本机同名用户 Token，新用户无 Token，覆盖时快照外用户软删除清 Token；任务按 `code` 映射并重建父子关系，覆盖时快照外任务写归档墓碑且所有写入/更新/归档任务使用新的全局 `rev`；`meta.rev` 单调递增以保障客户端增量同步。
- 恢复复用前置 `pre_restore` 安全备份、进程内独占维护门控与操作互斥锁，单事务提交前执行 `PRAGMA foreign_key_check`；操作记录扩展 `migration_restore` 类型及模式/数据域/提交 ID/统计等详情，`backup_service` 暴露安全备份、操作追加与互斥锁入口。
- 新增 `tests/test_migration.py`（权限、导出排除凭据、校验拒绝、三种恢复模式、增量同步、管理员 Token 失效、安全备份与操作记录）；后端 `pytest -q` **95 passed**。

### 前端（dsh-ccteamtask）

- 新增 `team/views/BackupAdminView.tsx` 并接入 `WorkbenchRoot`：仅 `system_admin` 在“用户管理”后看到“备份恢复”；数据库备份/恢复、自动备份计划只读展示、备份列表、操作记录展开详情（含迁移恢复字段）；GitLab 迁移配置/测试连接/备份到固定文件/提交历史与快照详情、三种恢复模式、校验预览、确认弹窗、结果与当前管理员 Token 失效提示。
- 新增 `team/gitlabMigration.ts`：浏览器直连 GitLab v4 API，配置与 Token 按 userId 隔离保存在本地 `dsh-ccteamtask:gitlab-migration`；固定文件默认 `data/ccteamtask-server-backup.json`，支持 `last_commit_id` 并发重试、`queryToken` 兼容模式、提交历史与按提交读取快照；错误 URL 脱敏且不记录 Token。
- 同步更新前后端功能需求、架构、API 设计、安全、测试计划、设计方案（11.1/12.3/16.9）、README 与 CHANGELOG；`node build.mjs` 构建通过（`lib/client.js` 已更新）。
- 验证与未执行：后端 95 passed；前端构建通过；DSH 宿主内界面手工验收、前端自动化测试、真实 GitLab 仓库/CORS/文件大小上限联调与生产部署验证均未执行。

## 2026-12-24（补充公共与模块技术决策记录）

### 文档与决策记录

- 新增公共决策 `docs/decisions/0001-unified-task-ids.md`（统一任务内部 ID 与存量迁移）、`0002-gitlab-team-data-migration.md`（GitLab 团队数据迁移备份/恢复）。
- 新增后端模块决策 `ccteamtask/docs/decisions/0002-online-backup-restore.md`（在线备份/恢复与自动备份运维）、`0003-global-task-types.md`（全局任务类型元数据）、`0004-client-generated-task-code.md`（展示用任务编号由客户端生成）。
- 新增前端模块决策 `dsh-ccteamtask/docs/decisions/0002-reminder-dual-ledger-edit.md`（待办提醒聚合双台账并复用团队编辑）、`0003-gitlab-per-ledger-sync.md`（GitLab 分台账同步与团队单向备份）、`0004-reminder-category-config.md`（待办提醒分类本地配置）、`0005-topbar-config.md`（顶部统计与提醒栏本地配置，按实际实现记录 16 项统计）。
- 同步更新根目录、后端、前端 `docs/decisions/README.md` 索引，以及各模块 `docs/README.md`、设计概览、架构/安全/部署参考资料与根 README；前端打包清单按 `npm pack --dry-run` 实测更新为 22 个文件（`docs/` 下 14 篇）。
- `.gitignore` 新增 `.trae/` 忽略规则（本地计划目录不纳入版本控制）。
- 本次仅文档与忽略规则变更，未修改业务代码；Markdown 相对链接校验通过。

## 2026-12-24（统一团队与个人台账任务内部 ID 格式）

### 后端（ccteamtask）

- 新增 `app/task_ids.py`：统一内部任务 ID 为 `T-YYYYMMDD-XXXXXXXX`（首字符 `A-Z`、后 7 位 `A-Z2-7` 随机码，约 39.7 位熵）；团队任务由服务端生成并检查库内不重复，`id` 不可由客户端提交。任务 DTO 的 `id`/`parentId` 与 `TaskCreate.parent_id` 改为字符串。
- 新增只追加迁移 `004_unify_task_ids.sql`：重建 `tasks`（`id TEXT PRIMARY KEY`、`parent_id TEXT REFERENCES tasks(id)`）与 `audit_log`（`entity_id TEXT`），为存量任务（含归档）生成新格式 ID（日期取 `created_at` UTC 日期）并重映射 `parent_id`、任务审计引用，其他实体审计 ID 转为字符串，全局 `rev` 自增一次并写入全部任务；`db.init_db` 在迁移期间关闭外键并在结束后执行 `PRAGMA foreign_key_check`。`audit_service` 统一以字符串写入 `entity_id`，历史 DTO `entityId` 为字符串。
- 测试更新/新增：统一 ID 格式与子任务引用、004 迁移（父子/归档/审计/rev/幂等/外键检查）、旧版本 v1 备份恢复迁移；后端 `pytest -q` **86 passed**。

### 前端（dsh-ccteamtask）

- 个人台账 `nextTaskId` 改为使用 `crypto.getRandomValues` 生成 `T-YYYYMMDD-XXXXXXXX` 并避让已有 ID；导入自动生成改用同一函数；`isValidTaskId` 同时接受新格式与历史 `T-YYYYMMDD-NNN`，旧个人 ID 原样保留以兼容本地引用与 GitLab 双向同步；展示用任务ID（`code`/`taskId`）规则不变。
- 团队任务 ID 全链路改为字符串：`TeamTaskDto.id/parentId`、`TaskExtRow.teamTaskId`、`teamStore` API/历史类型、权限提示、团队台账/待办提醒/任务抽屉/归档/导入/同步备份映射与 `api-types.ts`；`teamStore` 新增 `kv.taskCacheVersion=2`，旧缓存首次同步自动全量刷新以清理旧数字 ID 任务。
- 同步更新功能需求、架构、开发指南、测试计划（新增 TC-MIG-04、TC-LOCAL-12、TC-UI-TEAM-14）、数据库设计、API 设计、设计方案第 6 章、README 与 CHANGELOG；`node build.mjs` 构建通过（`lib/client.js` 已更新）。
- 验证与未执行：后端 86 passed；前端构建通过，类型检查仅剩工作区既有无关报错（`TeamLedgerView.tsx` 的 `TeamDerived`、`TaskLedgerView.tsx`/抽屉等既有类型问题）；DSH 宿主内界面手工验收与前端自动化测试未执行。

## 2026-12-24（后端新增旧备份自动清理与保留天数配置）

### 后端（ccteamtask）

- 新增配置 `BACKUP_RETENTION_DAYS`（默认 `30`，`0` 关闭清理；非法值启动报错）并同步 `.env.example`；备份列表调度信息新增 `retentionDays`。
- `backup_service` 在每次成功自动/手工备份后，按文件修改时间清理 `BACKUP_DIR/YYYY-MM/` 中超过保留天数的 `.db` 旧备份，始终保留最新至少 1 份并移除空月份目录；`pre_restore` 恢复前安全备份不触发清理，避免影响恢复源文件；被删备份 ID 记录到操作记录 `removedBackups`（旧记录读取时补空数组）。
- 新增 pytest 用例覆盖超期清理、空目录清理、操作记录与被删文件生效、`BACKUP_RETENTION_DAYS=0` 关闭清理及配置非法值；同步更新功能需求、API 设计、架构、安全、数据库设计、开发指南、测试计划、部署指南、设计概览、设计方案 12.3/16.8、README 与变更记录。
- 验证：后端 `pytest -q` **85 passed**（Windows、Python 3.13.2）；未执行：生产环境定时自动备份/清理到点触发与真实数据恢复。

## 2026-12-24（后端新增在线数据库备份/恢复能力与自动备份调度）

### 后端（ccteamtask）

- 新增 `app/services/backup_service.py`：使用 SQLite 在线备份 API 生成完整单文件快照，默认写入数据库同级 `backup/YYYY-MM/`；校验完整性、计算 SHA-256 并原子重命名；备份/恢复操作记录独立追加到备份根目录 `operations.jsonl`（不写业务库、不递增 `meta.rev`，整库恢复后仍保留）。
- 新增 `app/backup_scheduler.py`：`lifespan` 在 `BACKUP_ENABLED=true` 时启动每日自动备份任务，按服务器本地 `BACKUP_TIME`（默认 `04:00`）触发；错过时段不补跑，不自动清理旧备份。
- 新增 `app/maintenance.py` 与认证调整：`get_db` 持有进程内共享访问租约，恢复接口使用短连接认证后进入独占维护门控，等待在途数据库访问结束、阻塞新访问，无需重启进程；恢复前自动生成 `pre_restore` 安全备份，校验备份完整性与版本（旧版本在暂存副本迁移，高版本拒绝），对活动库 checkpoint WAL 后原子替换文件并校验，失败不替换或尝试回滚。
- 新增仅 `system_admin` 可用的接口：`GET/POST /api/v1/admin/backups`、`POST /api/v1/admin/backups/restore`（`{"backup_id":"YYYY-MM/文件名.db"}`）、`GET /api/v1/admin/backups/operations`；新增权限 `permissions.can_manage_backups` 与备份错误码 `backup_not_found`/`backup_incompatible`/`invalid_backup`/`backup_failed`/`restore_failed`。
- 配置新增 `BACKUP_ENABLED`（默认 `true`）、`BACKUP_TIME`（默认 `04:00`）、`BACKUP_DIR`（默认数据库同级 `backup/`）；`.env.example` 同步说明；备份目录/文件尽力设置 `0o700`/`0o600`。
- 新增 `tests/test_backup.py` 覆盖权限、手工备份、列表与操作记录、恢复回滚与安全备份、非法/损坏/高版本拒绝、旧版本迁移、失败记录、调度辅助与配置校验、维护门控；同步更新后端功能需求、API 设计、架构、安全、数据库设计、开发指南、测试计划、部署指南、设计概览、设计方案 12.3/16.8、README 与变更记录。
- 验证：后端 `pytest -q` **83 passed**（Windows、Python 3.13.2）；未执行：生产环境每日定时自动备份真实等待触发、真实数据恢复与生产部署验证（HTTPS/反向代理、Docker/K8s 等既有未验证项不变）。

## 2026-12-24（GitLab 同步支持按台账独立配置，团队台账支持单向推送备份）

### 前端（dsh-ccteamtask）

- `sync.ts` 支持多个台账独立配置与状态：新增 `SyncLedger`（`personal` / `team`）与 `SYNC_LEDGERS`；`getSyncConfig` / `saveSyncConfig` / `getSyncState` 按台账读写独立键（个人沿用 `dsh-ccteamtask:gitlab-sync` 与 `state` 键，团队使用 `:team` 后缀），新增 `getEnabledSyncLedgers` / `saveEnabledSyncLedgers`（键 `dsh-ccteamtask:gitlab-sync-ledgers`，默认仅 `personal`，兼容旧版本配置）；团队台账默认文件路径 `data/ccteamtask-team.json`，与个人台账默认 `data/ccteamtask.json` 不同。
- 新增团队台账单向推送备份：`mapTeamTasksToRecords` 将团队 DTO 映射为任务记录格式（负责人转用户名、任务类型取编码、最后更新取日期），`getTeamLedgerSyncSnapshot` 读取当前用户团队缓存快照与全局任务类型；`pushTeamBackup` 仅读取缓存、按配置范围筛选并保留范围外远端任务后提交独立 JSON 文件（带 `ledger: "team"` 与全局 `taskTypes`），不拉取、不写本地团队缓存或服务端；未登录或团队缓存为空时跳过推送，不提供回滚与清理。
- 自动同步调度按已启用台账逐个判断周期与状态执行（个人台账 `syncNow`，团队台账登录后 `pushTeamBackup`），失败互不影响。
- 改造 `SyncView.tsx`：新增“同步台账”多选（个人台账/团队台账，默认仅个人台账）与配置台账切换；各台账的连接地址、项目、分支、文件路径、令牌、兼容模式、同步范围与自动周期独立编辑并保存，状态、范围预览、操作结果与错误按当前台账展示；个人台账保留立即同步/仅拉取/首次初始化/版本历史/共享数据清理，团队台账按钮为“推送备份”，未登录时提示并禁用推送，不展示回滚/清理；`WorkbenchRoot` 向同步页传入 `identity`。
- 中英文词典新增 `sync.ledgers*`、`sync.ledger.*`、`sync.teamPushOnly*`、`sync.pushBackup`、`sync.err.ledgerRequired`、`sync.err.teamLogin`、`sync.filePathHint` 等文案并更新同步说明；同步更新功能需求、架构、安全、开发指南、测试计划（新增 TC-UI-TYPE-03）、设计方案 1.4 / 复用表 / 14.2 排除项修订、README 与变更记录；重新执行 `node build.mjs` 生成 `lib/client.js`。

### 验证与未执行项

- 前端 `node build.mjs` 构建通过；临时纯逻辑自检校验默认配置（个人/团队文件路径不同）、启用台账默认仅个人、团队任务映射（负责人/父级/类型/日期）、按类型范围筛选、未登录团队推送拦截均通过；类型检查仅剩工作区既有无关报错（`TeamLedgerView.tsx` 的 `TeamDerived`、`TaskLedgerView.tsx` 的 `EditableCell` 值类型）。
- 未执行：GitLab 实际仓库联调与 DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-24（个人台账 / 团队台账 / 待办提醒表头排序扩展）

### 前端（dsh-ccteamtask）

- `compute.ts` 新增 `TaskSortField`、`TaskSort` 与 `compareByTaskSort`：按任务ID（自然序）、负责人、计划完成、实际完成、延期、工时比较，空值（含无延期）始终排在最后，相等返回 0 由视图按任务类型顺序 → 任务ID 兜底。
- 个人台账 `TaskLedgerView` 与团队台账 `TeamLedgerView`：在原有“计划完成”排序基础上，为“任务ID、负责人、实际完成、延期、工时”列头统一增加排序按钮；点击同一字段在升序 / 降序 / 取消间循环，点击其他可排序字段切换到该字段升序（同时只生效一个排序字段）；表头最小宽度为全部可排序列预留排序图标宽度。
- 待办提醒 `ReminderView`：各分类表“任务ID、负责人、计划完成、实际完成、延期、工时”列头均提供排序按钮；每个分类独立保存排序状态，默认仍为计划完成升序，同一字段点击切换升序 / 降序 / 取消，换字段从升序开始，取消后回到任务类型顺序 → 任务ID。
- 中英文词典将 `sort.cycle` 扩展为按列名提示的 `sort.cycleField`；同步更新功能需求、架构、开发指南、测试计划（新增 TC-UI-REMIND-05 并补充 TC-LOCAL-01 / TC-UI-TEAM-03）、设计方案第 11.1 节与变更记录；重新执行 `node build.mjs` 生成 `lib/client.js`。

### 验证与未执行项

- 前端 `node build.mjs` 构建通过；临时纯逻辑自检校验六字段升降序与空值末尾通过；类型检查仅剩工作区既有无关报错（`TeamLedgerView.tsx` 的 `TeamDerived`、`TaskLedgerView.tsx` 的 `EditableCell` 值类型）。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-24（顶部统计与提醒支持按用户本地配置）

### 前端（dsh-ccteamtask）

- 新增 `src/client/reminderBarConfig.ts`：顶部栏配置模型（16 项可选统计、5 个默认提醒头/8 个默认提示按钮）、`createDefaultTopBarConfig`、`resolveTopBarConfig` 清洗（统计项去重保序、提醒头标题 1–10 字、按钮文字必填、非法周期回落周、id 唯一）、唯一 id 生成与 `periodKeyFor`（日/周/月/季度/年度周期键）。
- `useTablePrefs` 新增 `topBarConfig` 与 `setTopBarConfig`，随现有按用户隔离的 `dsh-ccteamtask:table-prefs` 持久化；默认 `null` 表示按当前语言使用默认配置；不新增存储键、不改后端与同步。
- 统计项、提醒头与提示按钮均支持通过 ↑ ↓ 配置显示顺序：`resolveTopBarConfig` 保留已配置顺序（仅去重与过滤非法项），顶部栏按 `stats` 顺序渲染统计项、按 `groups` 与 `buttons` 顺序渲染提醒；配置区为已选统计项、提醒头与按钮分别提供上移/下移按钮，保存后立即生效。
- 改造 `src/client/views/ReminderBar.tsx`：统计范围扩展为个人台账与团队台账缓存合并的叶子任务，支持 16 项统计多选展示（待办按计划完成日期落入自然周期且排除已延期、完成按实际完成日期、今日/本周/本月/本季度/本年度工时合计按实际完成日期累加已完成叶子任务工时并保留两位小数、延期单列；自然周、月、季度、年边界）；提醒头与提示按钮改为按配置渲染，标题与待办/完成文字可配置，每按钮按所选周期自动重置；勾选状态升级为 `dsh-ccteamtask:reminder-checks` v2 结构并兼容旧版日/周状态迁移；允许统计全不选与提醒头为空。
- 新增 `src/client/views/TopBarSettingsSection.tsx` 并接入 `PageSettingsModal` 可选 `topBarSettings` 属性（仅待办提醒页传入）：配置区支持统计项复选、提醒头与多按钮增删、标题字数限制（10 字）、待办/完成文字与重置周期编辑、恢复默认、校验与显式保存；补充样式与中英文 `reminderBar.stats.*`、`reminderBar.cycle.*`、`topBarSettings.*` 文案。
- 同步更新功能需求、架构、开发指南、测试计划（新增 TC-UI-REMIND-04）、设计方案第 11.1 节与变更记录；重新执行 `node build.mjs` 生成 `lib/client.js`。

### 验证与未执行项

- 前端 `node build.mjs` 构建通过，`lib/client.js` 已更新。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-24（待办提醒分类支持按用户本地配置）

### 前端（dsh-ccteamtask）

- 新增 `src/client/reminderCategories.ts`：待办提醒分类配置模型（内置四分类 + 自定义分类）、默认配置、唯一 id 生成与 `sanitizeReminderCategories` 清洗（补齐缺失内置分类、丢弃非法/空筛选自定义、保证 id 唯一）。
- `useTablePrefs` 新增 `reminderCategories` 与 `setReminderCategories`，随现有按用户隔离的 `dsh-ccteamtask:table-prefs` 持久化并参与切换用户重置/重载；不新增存储键，不改后端与同步。
- 新增 `src/client/views/ReminderCategoryModal.tsx`：草稿式分类配置弹窗。内置四分类支持改名、显示/隐藏、上移/下移与恢复默认（不可删除）；支持新增、编辑规则、删除自定义分类，名称必填，规则复用 `FilterPanel` 高级筛选条件并实时计算叶子任务命中数，校验未完成/无有效条件；保存后一次性写入偏好，取消不生效。
- `ReminderView` 按配置顺序渲染可见分类：内置规则保持不变，自定义分类经 `evaluateFilter` 命中个人与团队叶子任务（不限制状态、可重复命中、忽略父任务）；每个分类保留独立“计划完成”排序；隐藏分类不渲染，全部隐藏显示空状态；工具栏新增独立“分类设置”按钮，不改动现有“页面设置”。
- 补充中英文 `reminderCategory.*` 文案与分类弹窗样式；同步更新功能需求、架构、测试计划（新增 TC-UI-REMIND-03）、开发指南、设计方案第 11.1 节与变更记录；重新执行 `node build.mjs` 生成 `lib/client.js`。

### 验证与未执行项

- 前端 `node build.mjs` 构建通过，`lib/client.js` 首行模块 ID 为 `dsh-ccteamtask`；中英文词典键成对校验通过；临时纯逻辑自检通过（默认回退、内置补齐、非法/空规则自定义丢弃、叶子筛选命中）。
- 临时类型检查仅存在工作区既有无关错误（`TeamLedgerView.tsx` 的 `TeamDerived` 未定义、`TaskLedgerView.tsx` 参数类型），本次新增/修改文件无类型报错。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-24（待办提醒中团队任务支持编辑，复刻团队台账编辑功能）

### 前端（dsh-ccteamtask）

- 抽取 `src/client/team/useTeamTaskEdit.ts`：把 `TeamLedgerView` 的团队任务行内编辑（字段校验、`PATCH /tasks/:id` + `base_rev`、409 冲突刷新缓存并提示）与“已完成”补填弹窗逻辑提取为共用 hook，团队台账改为复用该 hook，行为保持不变。
- 待办提醒 `ReminderView` 接收 `identity` 与 `online`（由 `WorkbenchRoot` 传入），团队任务行按团队台账同口径开放编辑：在线且 `canModifyHint` 允许时，任务类型/任务ID/名称/状态/计划完成/实际完成/工时/进展/备注/交付物/任务标签行内编辑；状态改“已完成”弹窗补填实际完成与工时；任务名称列提供“＋/✎”按钮，按 `canCreateChildHint` 打开团队 `TaskDrawer` 新增子任务或编辑（复用团队任务类型 `kv.taskTypes`、用户目录、历史/指派/409 草稿与离线禁用）；负责人与最后更新仍只读。
- 无权限、离线或未登录时团队任务行只读展示；离线时显示与团队台账一致的只读提示条；个人任务原有编辑、完成弹窗、新增/编辑抽屉与排序逻辑保持不变。
- 同步更新功能需求、测试计划（TC-UI-REMIND-02）、开发指南、架构（新增 `useTeamTaskEdit` 模块说明）、设计方案第 11.1 节与变更记录；重新执行 `node build.mjs` 生成 `lib/client.js`。

### 验证与未执行项

- 前端 `node build.mjs` 构建通过。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-24（待办提醒聚合团队台账与个人台账并新增“任务来源”列）

### 前端（dsh-ccteamtask）

- `ReminderView` 数据范围由仅个人库扩展为个人库 `db.tasks` 与团队缓存 `getTeamDb().teamTasks` 的并集：复用 `TeamLedgerView` 导出的 `buildTeamRows`（关联团队用户目录显示负责人名）映射团队任务并派生叶子/延期字段，四个分类（本周待完成、下周待完成、已延期未完成、本周已完成）统一按原叶子与时间口径统计。
- 各分类表新增首列“任务来源”（中英文 `columns.source`），以徽标样式展示：团队任务为品牌色 `tl-chip tl-tone--brand` + “团队台账”，个人任务为中性色 `tl-chip tl-tone--neutral` + “个人台账”；复用提醒页独立的 `reminder.*` 列宽/显隐偏好与页面设置，默认可见。
- 团队任务在提醒页只读展示（任务类型、任务ID、名称、负责人、状态胶囊、日期、工时、进展/备注/交付物、标签 chips、最后更新均不提供编辑与新增/编辑按钮），写操作仍在团队台账通过服务端 API 完成；个人任务行内编辑、完成弹窗、新增/编辑抽屉与排序逻辑保持不变。
- 更新提醒范围提示文案（`reminder.scope`）与中英文词典；同步更新功能需求、测试计划（新增 TC-UI-REMIND-01）、开发指南、架构、设计方案第 11.1 节与变更记录；重新执行 `node build.mjs` 生成 `lib/client.js`。

### 验证与未执行项

- 前端 `node build.mjs` 构建通过。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-23（修复台账行内文本编辑不生效）

### 前端（dsh-ccteamtask）

- 修复 `EditableCell` 普通输入框（`text`/`number`/`date`）输入时只更新 `draft` 状态、未同步更新 `draftRef`，导致失焦/回车提交时 `draftRef.current === initial` 被判定为无变化而不触发 `onCommit` 的问题；现输入时同步更新 `draftRef`，团队台账任务ID、任务名称及其他文本类行内编辑（个人台账共用的 `EditableCell`）提交后正常生效。
- 重新执行 `node build.mjs` 生成 `lib/client.js`。

### 验证与未执行项

- 前端 `node build.mjs` 构建通过；源码确认修复普通输入框的 `draftRef` 同步。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-23（团队台账任务ID支持修改）

### 后端（ccteamtask）

- `TaskPatch` 新增可选 `code`（1–100 字符、去空白非空、显式 `null` 拒绝 422）；`patch_task` 在同一写事务内校验任务ID全局唯一（`SELECT ... WHERE code = ? AND id <> ?`，含已归档任务），重复返回 409 `task_code_exists`；实际变化时更新 `code`、推进 `rev` 并写入 `update` 审计（`changes.code=[旧, 新]`，`entityLabel` 为新 code），无变化不写审计；不级联修改子任务 `code`。
- 新增测试覆盖修改成功/裁剪空格/重复（含已归档）/非法值/无变化不增 rev/审计字段；更新原白名单测试不再将 `code` 视为非法字段。
- 同步更新 API 设计、功能需求、数据库设计、架构、开发指南、安全、测试计划、AI 编码规范、权威设计方案与根 README。

### 前端（dsh-ccteamtask）

- 团队台账行内编辑支持任务 ID（`taskId`）：校验必填与 ≤100 字符，经 `PATCH /tasks/{id}` 的 `code` 字段提交；重复时展示服务端 409 `task_code_exists` 提示。
- `TaskDrawer` 编辑模式任务 ID 改为可编辑输入框（上限 100、必填），保存时随 `PATCH` 提交 `code`；409 冲突仍保留草稿。
- 由最新 OpenAPI 重新生成 `src/client/api-types.ts`（`TaskPatch.code`）；同步更新前端功能需求、测试计划、架构与模块决策记录；重新执行 `node build.mjs` 生成 `lib/client.js`。

### 验证与未执行项

- 后端 `.venv\Scripts\python.exe -m pytest -q`：**75 项全部通过**（含新增任务ID修改用例）。
- 前端 `node build.mjs` 构建通过。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-23（导入预览支持树状展示、全部折叠/展开与折叠态勾选联动）

### 前端（dsh-ccteamtask）

- `ImportDialog` 第三步预览检查表格改为按批内父子关系树状展示：任务名称列按层级缩进并显示展开/折叠箭头，同级行沿用当前排序；新增“全部折叠 / 全部展开”按钮（复用 `actions.collapseAll` / `actions.expandAll`）。
- 折叠状态下勾选父任务时自动勾选其下所有子任务；取消勾选父任务仍联动取消全部后代；展开状态保持原勾选联动（勾选子行自动带选上级）。
- 同步更新功能需求与测试计划；重新执行 `node build.mjs` 生成 `lib/client.js`。

### 验证与未执行项

- 前端 `node build.mjs` 构建通过。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-23（待办提醒置为首页标签，打开插件默认展示待办提醒）

### 前端（dsh-ccteamtask）

- `WorkbenchRoot` 标签顺序调整为“待办提醒、团队台账、个人台账、同步、看板、归档、用户管理（仅系统管理员）”，并将默认标签由个人台账改为待办提醒；未登录/401/退出登录回到工作台时同样默认展示待办提醒。
- 同步更新功能需求、架构、开发指南、设计概览、部署指南、测试计划、安全设计、README、AI 规范与权威设计方案中的默认标签说明；重新执行 `node build.mjs` 生成 `lib/client.js`。

### 验证与未执行项

- 前端 `node build.mjs` 构建通过。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-23（移除“我的台账”Tab 页功能）

### 前端（dsh-ccteamtask）

- `WorkbenchRoot` 移除已登录时的“我的台账”标签、`mine` 视图分支及 `MyLedgerView` 引用；删除 `src/client/team/views/MyLedgerView.tsx`。
- `taskExt` 数据结构与既有本地缓存数据保留（不迁移、不删除、永不上传），仅不再提供界面查看/编辑。
- 同步更新功能需求、架构、开发指南、设计概览、部署指南、测试计划、安全设计、README、根目录文档索引与权威设计方案中的“我的台账”相关说明；重新执行 `node build.mjs` 生成 `lib/client.js`。

### 验证与未执行项

- 前端 `node build.mjs` 构建通过；源码与构建产物确认不含 `MyLedgerView` 引用，登录后标签栏仅保留 团队台账 / 个人台账 / 待办提醒 / 同步 / 看板 / 归档 / 用户管理（仅系统管理员）。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-23（导入预览支持任务ID / 负责人 / 计划完成排序）

### 前端（dsh-ccteamtask）

- `ImportDialog` 第三步预览检查表格的“任务ID”“负责人”“计划完成”表头新增排序按钮，交互与台账“计划完成”表头一致：点击在升序 / 降序 / 取消间循环（同时只生效一个排序字段），空值始终排在最后，相同值保持原行序；排序仅影响展示顺序，勾选状态与行号不变。
- 中英文词典新增 `import.sortCycle`；同步更新功能需求文档；重新执行 `node build.mjs` 生成 `lib/client.js`。

### 验证与未执行项

- 前端 `node build.mjs` 构建通过；中英文词典 JSON 校验通过且键数一致（各 508 项）。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-23（顶部提醒栏用户信息分行显示）

### 前端（dsh-ccteamtask）

- `WorkbenchRoot` 顶部提醒栏登录用户由“姓名（角色）”单行改为姓名在上、角色在下的两行竖排，角色不再带括号并降为次要字号与颜色（新增 `.tl-reminder-auth-name`、`.tl-reminder-auth-role` 样式）；同步更新功能需求文档说明并重新构建 `lib/client.js`。

### 验证与未执行项

- 前端 `node build.mjs` 构建通过。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-23（顶部提醒栏文案精简）

### 前端（dsh-ccteamtask）

- 精简 `ReminderBar` 第二行提醒分组标题与打卡按钮文案：分组标题改为“今日考勤 / 本周研发 / 站会周报 / 下周重点 / 下周议题”，按钮状态统一为“待X / 已X”并复用分组标题主语（如“待录入/已录入”“待梳理/已梳理”），同时修正“已上班打卡”为“上班已打卡”；中英文词典同步更新。
- 同步更新功能需求文档中的顶部提醒栏文案说明；重新执行 `node build.mjs` 生成 `lib/client.js`。

### 验证与未执行项

- 前端 `node build.mjs` 构建通过；中英文词典 JSON 校验通过且键数一致（各 507 项）；构建产物已包含新文案、不含旧文案。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-23（团队任务协办人多选、编辑抽屉统一与存量任务 ID 重排）

### 前端（dsh-ccteamtask）

- `TaskDrawer` 协办人由自由输入 + 常用人名改为下拉多选控件：候选用户与负责人一致（`active` 且非 `system_admin`），已选显示为可移除 chip，历史保留的非候选协办人名仍显示且可移除。
- `TaskDrawer` 统一新增/编辑表单布局与控件：任务名称旁编辑入口打开的编辑抽屉复用同一表单（任务类型下拉、任务标签 chip 多选、协办人下拉多选等），数据库主键/上级任务/任务 ID 只读禁用，负责人只读并保留“指派”按钮，历史页签、409 草稿与归档入口保持不变。
- 中英文词典新增 `team.drawer.selectCoOwners`、`team.drawer.noAssignable`。
- 修复协办人下拉多选显示异常：新增独立 `.tm-multiselect-*` 样式（全宽触发框、品牌色选中 chip、悬停高亮菜单项、复选框固定 14px 覆盖 `.tl-field input` 全宽规则），移除内联样式。

### 后端（ccteamtask）

- 新增只追加迁移 `003_recode_tasks.sql`：按前端个人台账任务ID规则一次性重排存量 `tasks.code`（根 `任务类型编码-两位序号`、子 `父任务ID-两位序号`；同类型/同父按 id 升序；旧格式 `名称(CODE)` 提取 CODE，空/无效类型回退 `X`；含归档任务），仅变更行写入新全局 `rev` 以触发前端增量同步，不改写历史审计。
- 新增 `tests/test_migrations.py` 覆盖 `003` 重排、`rev` 推进与 `user_version=3`；当前真实库（26 条任务）已应用迁移并更新为 `KR-01`、`KR-01-01` 等新编号。
- 同步更新设计方案、前后端功能需求、架构、数据库设计、开发指南、测试计划、README 与 CHANGELOG。

### 验证与未执行项

- 后端 `pytest -q` 74 passed；前端 `node build.mjs` 构建通过；中英文词典键数一致；本地后端已重启，`/health` 正常，真实库 `user_version=3`。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-23（团队任务 ID 改由前端按个人台账规则生成）

### 前端（dsh-ccteamtask）

- `teamStore.ts` 新增 `suggestTeamTaskId`：复用个人台账 `suggestTaskId` 规则（根任务 `任务类型编码-两位序号`，子任务 `父任务ID-两位序号`，同组取最小可用序号），基于团队缓存任务计算建议值。
- `TaskDrawer` 新增模式任务 ID 改为前端生成的可编辑输入框（默认按当前上级与任务类型生成建议值，切换上级或任务类型后重算），保存时校验必填并随 `POST /tasks` 作为 `code` 提交；数据库主键仍只读服务端生成。
- `teamImport.ts` 新增 `assignTeamTaskIds`：导入时复刻个人台账导入规则为空任务 ID 分配值（避开已有编号与批内显式任务 ID，按层处理父级先于子级），重复或已存在的显式任务 ID 标记为错误行；逐行创建时提交 `code`。
- 中英文词典新增 `team.import.duplicateTaskId`；`api-types.ts` 由后端 OpenAPI 重新生成（`TaskCreate.code` 必填）。

### 后端（ccteamtask）

- `TaskCreate` 新增必填 `code`（1–100 字符、去空白非空）；`task_service.create_task` 不再按 `root_seq`/`child_seq` 生成编号，改为保存前端提交的 `code` 并校验全局唯一，重复返回 409 `task_code_exists`（含已归档任务占用编号）。
- 移除 `db.next_root_seq`；`meta.root_seq` 与 `tasks.child_seq` 保留存量兼容，存量任务旧编号保持不变且不可编辑。
- 适配全部任务测试：校验前端提交 `code` 必填/空白 422/重复 409/成功保存提交值；后端 `pytest -q` 73 passed。
- 同步更新设计方案、AI 编码规范、前后端功能需求、架构、数据库、API、开发指南、测试计划与模块决策文档。

### 验证与未执行项

- 后端 `pytest -q` 73 passed；前端 `node build.mjs` 构建通过；中英文词典键数一致。
- 未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-23（团队页面设置任务类型增删改、显示排序与布局美化）

### 前端（dsh-ccteamtask）

- `teamStore.ts` 新增 `updateTeamTaskType(originalCode, {code?, name?})`：调用 `PATCH /api/v1/task-types/{code}`，成功后按 id 替换缓存 `kv.taskTypes` 并返回更新后 DTO。
- `TeamLedgerView`：页面设置 `typeManager` 新增 `onUpdate`，处理离线提示、服务端 409 错误提示与日志；修改编码成功或删除类型后同步修正本地显示排序 `saveTaskTypeOrder`。
- `PageSettingsModal`：任务类型列表支持行内编辑（编码+名称输入、保存/取消、Enter/Esc 快捷键、校验与错误提示）与显示排序（行号、编码徽标、↑↓ 上移/下移、恢复默认）；并重构为分类卡片布局——顶部标题与副标题、显示设置滑块卡片、列设置卡片（冻结列、显示列、已显示列数徽标）、任务类型卡片；个人台账与待办提醒复用同一弹窗时保持原有行为。
- `styles.ts` 新增页面设置卡片、滑块、列选择、类型行/操作按钮、空状态与窄屏响应式样式（均使用语义 token）；中英文词典新增/更新页面设置文案，504 键一致。
- 更新前端功能需求、架构、开发指南、测试计划与 README。
- 验证：`node build.mjs` 构建通过；未执行 DSH 宿主内界面手工验收与前后端联调。

### 收尾校验（后端与联调状态）

- 后端 `pytest -q`：73 passed（1 条 Starlette/httpx 弃用警告）；前端 `node build.mjs` 构建通过；中英文词典各 504 键且无缺键。
- 实际运行库 `PRAGMA user_version` 已由 1 升级至 2，`task_types` 表含 11 个预置类型；后端进程已重启运行最新代码，页面设置与新增任务抽屉使用全局任务类型。
- 未执行项：DSH 宿主内界面系统性手工验收。

## 2026-12-23（任务类型后端支持修改）

### 后端（ccteamtask）

- 新增 `PATCH /api/v1/task-types/{code}`（`TaskTypeUpdate` 模型 + `task_type_service.update_task_type`）：仅 `system_admin`/`task_admin` 可调用；支持修改 `name` 与/或 `code`（至少提供一个，禁止 null，编码规范化大写、名称去空白非空）；无实际变化直接返回不写审计；修改编码时校验目标编码重复（409 `task_type_exists`）及旧类型是否仍被未归档任务引用（409 `task_type_in_use` 附 `count`），仅改名称不受引用限制；有变化时在同一事务内更新、自增 `rev` 并写 `task_type.update` 审计（仅变化字段）。
- 预置 11 个默认类型经测试逐项核对与个人台账 `TASK_TYPE_PRESETS` 的编码和名称完全一致（DS 数据安全、PO 平台运维、PD 平台研发、DT 传输通道、PM 项目管理、SP 专项任务、OM 运营管理、TM 团队管理、CP 党建纪检、GA 综合事务、IM 个人事务）。
- 补充修改类型测试；后端 `pytest -q` 73 passed（新增 2 项）。前端 `api-types.ts` 依新 OpenAPI 重新生成（团队页面设置编辑入口已在后续迭代接入）。

## 2026-12-23（团队任务类型全局元数据与页面设置增删）

### 后端（ccteamtask）

- 新增迁移 `002_task_types.sql`：创建 `task_types` 表并预置个人台账同款 11 个类型（DS/PO/PD/DT/PM/SP/OM/TM/CP/GA/IM）；重建 `audit_log` 允许 `entity_type='task_type'` 并保留既有数据与索引。
- 新增 `task_type_service` 与 `/api/v1/task-types` 路由：`GET` 所有已认证用户可读；`POST` / `DELETE /{code}` 仅 `system_admin`/`task_admin`（`permissions.can_manage_task_types` + `require_task_type_manager`）；编码 1–4 位字母规范化大写且唯一（409 `task_type_exists`）；删除前检查未归档任务引用（code/name/旧格式 `名称(CODE)`），被引用返回 409 `task_type_in_use` 及 `count`，已归档任务不阻止；增删在同一事务内自增全局 `rev` 并写 `task_type.create`/`task_type.delete` 审计。
- 管理审计查询扩展 `entity_type=task_type`；新增 `tests/test_task_types.py` 并更新权限测试；后端 `pytest -q` 71 项通过。

### 前端（dsh-ccteamtask）

- `teamStore.ts`：新增 `TaskTypeSummary`、`kv.taskTypes` 缓存、`refreshTaskTypes()`（全量/增量同步时刷新）、`createTeamTaskType`/`deleteTeamTaskType`（成功后更新缓存）；重新由后端 OpenAPI 生成 `api-types.ts`。
- `PageSettingsModal` 支持可选 `typeManager`：团队台账页面设置新增任务类型新增（编码+名称）与逐行删除，内置编码/名称校验、确认、错误提示与忙碌状态；`task_owner` 只读提示；`TeamLedgerView` 以 `kv.taskTypes` 为任务类型来源并按角色传入增删处理（离线禁止、服务端错误提示）。
- `TaskDrawer` 新增抽屉移除任务类型新增/改名管理入口，改为全局任务类型下拉；历史任务未知类型值仅作为当前值回退显示；个人台账与本地任务类型目录保持不变。
- 补充中英文文案；更新前后端功能需求、架构、数据库、API、安全、开发指南、测试计划（TC-TYPE-01–03、TC-UI-TEAM-12）、模块决策记录与 README。
- 验证：后端 `pytest -q` 71 passed；前端 `node build.mjs` 构建通过，中英文词典 498 键一致。未执行：DSH 宿主内界面手工验收与前后端联调。

## 2026-12-23（团队新增任务抽屉复刻个人新增任务抽屉）

### 前端（dsh-ccteamtask）

- `TaskDrawer` 新增模式重写为复刻个人 `TaskDetailDrawer` 新增功能：字段顺序与 `tl-field` 布局一致，支持上级任务下拉（默认上下文父任务，可选根任务）、任务类型下拉与内联新增/改名（选项与个人台账共用 `options.ts` 目录，补充团队已出现的非编码类型）、任务标签 chip 多选/内联新增/逐任务 API 删除（成功/失败数提示，失败保留选项重试）、协办人常用人名快捷选择/新增/删除、任务 ID/任务编号/最后更新只读并提示由服务端生成/维护。
- 负责人按团队约束保持可指派用户下拉（系统管理员必选、其他角色默认本人）；姓名上限 200 与字段长度、工时非负等校验统一汇总提示；保存继续调用 `POST /tasks`、离线禁用，保留编辑模式的历史/指派/归档与 409 冲突处理。
- 补充中英文文案（团队抽屉只读提示、无根任务、标签删除反馈、字段超长等），并补齐英文词典缺失的 `validation.typeNameRequired`；更新功能需求、架构说明、测试计划（新增 TC-UI-TEAM-11）与 CHANGELOG。
- 验证：`node build.mjs` 构建通过并产出 `lib/client.js`；中英文词典键一致。未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-23（导入支持选择部分行）

### 前端（dsh-ccteamtask）

- `ImportDialog` 导入预览检查步骤新增逐行勾选与表头全选，默认勾选全部有效行；下一步仅展示已选行并支持返回调整，确认导入仅提交所选子集。
- `import.ts` 新增 `linkImportAnalysis`：建立批内父子依赖（按 id/taskId 匹配），勾选子行自动带选批内上级、取消上级联动取消后代；批内上级环与“上级行无效”自动传播到下级并禁止勾选，避免部分导入产生悬空父引用。
- 确认导入时对所选源行子集重新执行分析器校验（个人自动生成 ID、团队权限/负责人/上级校验与临时父引用均基于子集重算），子集校验失败时提示返回调整选择、不发起写入；个人与团队导入共用该行为。
- 补充中英文文案（已选行数、下一步已选、子集校验失败、上级无效/循环引用）；更新功能需求、开发指南、测试计划（新增 TC-UI-IMPORT-01/02）与模块决策记录。
- 验证：`node build.mjs` 构建通过；临时脚本校验 `linkImportAnalysis` 的父子依赖、环检测、无效父级传播及子集重算场景。未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-23（团队台账页复刻个人台账页全部功能）

### 前端（dsh-ccteamtask）

- `TeamLedgerView` 重写为复用个人台账页能力：18 列映射团队 DTO（`id`/`parentId`/`taskType`/`taskId`=code/`name`/`owner`=用户名/`coOwner`/`status`/`plannedDate`/`actualDate`/`delayDays`/`workload`/`progress`/`riskNext`/`deliverable`/`taskTag`/`isLeaf`/`lastUpdated`=updatedAt 日期）、树形虚拟表格、列宽拖拽、列显隐/冻结列/字号/行高/缩放页面设置、快速搜索、高级筛选（独立键 `dsh-ccteamtask:team-filter`）、计划完成与类型排序、全部展开/折叠、任务标签多选、行内编辑（`PATCH /tasks/:id` + `base_rev`、409 刷新提示）、“已完成”补填弹窗、权限只读提示、日志查看、导入导出与任务抽屉（历史/指派/归档）。
- 勾选批量删除按团队软删除语义实现为批量归档：仅归档最上层选中任务及其子树，调用归档 API 并处理 409/权限错误；不提供物理删除。
- 新增 `team/teamImport.ts`：复用 `ImportDialog` 并注入团队分析器，校验负责人/上级/长度/权限，逐行 `POST /tasks` 创建（父级先建、子任务复用返回 id，失败提示已成功条数）；导出按搜索/筛选命中范围生成 CSV/JSON。
- `ImportDialog` 支持注入自定义 `analyzer`；`filter.ts` 的 `loadFilter`/`saveFilter` 支持自定义存储键；`import.ts` 导出清洗辅助函数；`WorkbenchRoot` 向团队台账传入 `t`；`TaskDrawer` 支持新增子任务预填任务类型。
- 新增中英文文案（团队批量归档、导入校验、冲突提示等）；重新执行 `node build.mjs` 生成 `lib/client.js`。
- 记录模块决策 `dsh-ccteamtask/docs/decisions/0001-team-ledger-reuse-personal.md`，同步更新设计方案 1.4/11.1、前端模块文档、测试计划（TC-UI-TEAM-01–10）与根 README。
- 验证：`node build.mjs` 构建通过；临时脚本验证团队导入分析器正常/非法行、类型归一、负责人与根/子权限校验。未执行：DSH 宿主内界面手工验收、前端自动化测试（未配置）。

## 2026-12-23（后端离线生产发布与多载体部署文档）

### 后端（ccteamtask）

- 完善 `ccteamtask/docs/deployment-guide.md`：补充离线生产发布打包步骤（源码 `git archive`、Linux/Windows wheelhouse、`docker build/save` 镜像 tar、K8s 清单、`SHA256SUMS` 与归档）、本地部署（Linux systemd / Windows）、Docker 部署、Kubernetes 部署、部署验证、Python 标准库 `sqlite3` 在线备份、升级回滚与安全说明。
- 补充 `ccteamtask/docs/deployment-guide.md` 第 5 章“开发阶段部署与发布”：本机开发与联调、开发/测试服务器部署（本地/Docker/K8s）、开发阶段发布流程及开发/生产环境差异；原第 5–13 章顺延为第 6–14 章并同步章节引用与 `deploy/README.md`。
- 新增 `ccteamtask/Dockerfile`、`.dockerignore` 与 `ccteamtask/deploy/`（K8s `namespace/configmap/pvc/deployment/service` 清单、`local/ccteamtask.service` 模板与 `deploy/README.md`）。
- 新增模块决策 `ccteamtask/docs/decisions/0001-deployment-offline-release.md` 与 `ccteamtask/docs/decisions/README.md`：Docker/K8s 仅作为单进程单副本、本地持久卷的部署载体；同步修订设计方案、AGENTS.md、README、`docs/ai/coding-standards.md` 及后端架构/功能需求/设计概览/安全文档中的 Docker/K8s 排除表述。
- 已验证：离线 wheelhouse 下载（`win_amd64`、交叉下载 `manylinux2014_x86_64` cp312）、Windows 临时 venv 离线安装依赖、Python `sqlite3` 在线备份 API（临时 WAL 库）。未执行：Docker 镜像构建/导入/运行、K8s 部署、本地 Linux systemd 部署（本机无 Docker/kubectl/Linux 环境）。

## 2026-12-23（本周任务录入提醒增加研发关闭按钮）

### 前端（dsh-ccteamtask）

- `ReminderBar` 的“本周任务录入提醒”分组新增“研发待关闭/研发已关闭”切换按钮，按自然周重置并保存在本地 `kv.json` 的提醒打卡状态中；中英文词典同步新增文案。
- 重新执行 `node build.mjs` 生成 `lib/client.js`；同步更新功能需求文档说明。

## 2026-12-23（任务抽屉任务类型选择旁提供新增/修改按钮）

### 前端（dsh-ccteamtask）

- 任务抽屉的任务类型选择旁并排显示“新增”“修改”两个按钮：点击“新增”展开编码+名称录入，点击“修改”展开当前类型名称编辑（预置类型以自定义覆盖保存）；两种模式互斥展开。
- 重新执行 `node build.mjs` 生成 `lib/client.js`；同步更新测试计划说明。

## 2026-12-23（登录入口移至今日待办统计行）

### 前端（dsh-ccteamtask）

- `ReminderBar` 新增 `auth` 插槽，渲染在今日待办/本周待办/延期数量所在行右侧，以分隔线与日期/周历区域区分；未登录显示“未登录 + 登录”按钮，已登录显示当前用户（角色）、在线状态与退出登录按钮。
- 移除 `WorkbenchRoot` 顶部独立用户栏；团队台账页未登录提示中的登录按钮保留，点击同样弹出登录框。
- 重新执行 `node build.mjs` 生成 `lib/client.js`；同步更新前端文档、设计方案、规范与测试计划中的登录入口位置说明。

## 2026-12-23（任务类型支持修改，修复 GitLab 恢复后类型名称丢失）

### 前端（dsh-ccteamtask）

- 任务详情抽屉新增“修改类型”入口，可修改当前任务类型名称（预置类型以自定义覆盖方式保存）；`allTaskTypes` 支持自定义覆盖预置名称，新增选项变更订阅 `subscribeOptionsChange` / `useOptionsVersion`，台账、待办提醒与同步视图即时刷新类型名称。
- GitLab 同步文件新增 `taskTypes` 字段保存自定义任务类型定义；拉取、初始化同步与版本回滚时合并远端类型名称，修复恢复后自定义任务类型名称丢失的问题；共享数据清理展示时也使用远端类型名称。
- 重新执行 `node build.mjs` 生成 `lib/client.js`；同步更新前端文档、README 与测试计划。

## 2026-12-23（术语统一：任务台账改为个人台账）

### 前端（dsh-ccteamtask）

- 将界面与文案中的“任务台账”统一改为“个人台账”：标签页 `tabs.ledger`、日志崩溃标题、对话助手标题、工作区标题、提示词助手名称与 GitLab 同步提交信息；英文词典同步改为 Personal Ledger。
- 插件显示名“团队任务台账”保持不变；重新执行 `node build.mjs` 生成 `lib/client.js`，并同步更新前端文档与根 README 中的个人台账术语。

## 2026-12-23（未登录默认展示个人台账，登录改为按钮弹窗）

### 前端（dsh-ccteamtask）

- 未登录时打开保留本地命名空间 `users/u0/`（`kv.json` 中 `:u0` 键），首次打开默认展示个人台账且可直接读写；工作台默认标签改为个人台账，未登录时隐藏我的台账/归档/用户管理，个人台账、待办提醒、同步、看板可用。
- `LoginView` 改为弹窗表单；顶部栏与团队台账页提供“登录”按钮，仅点击按钮时才弹出登录框；未登录团队台账页显示登录提示。
- 退出登录 / 401 后关闭用户库、清理认证并重新打开本地 `u0` 库，回到未登录工作台；宿主存储路由允许 `userId = 0` 以读写 `users/u0/`。
- 重新执行 `node build.mjs` 生成 `lib/client.js`；同步更新前端文档、设计方案、规范与测试计划。

## 2026-12-23（首次打开无需登录，团队台账页提供登录入口）

### 前端（dsh-ccteamtask）

- `TeamRoot` 启动时无有效凭据直接进入工作台（未登录状态），不再强制显示独立登录页；退出登录与 401 也回到未登录工作台。
- `WorkbenchRoot` 支持未登录状态：仅显示团队台账标签并在其中嵌入 `LoginView` 登录入口；登录成功后恢复完整标签、提醒栏与对话区；未登录时不渲染依赖个人库的组件。
- 重新执行 `node build.mjs` 生成 `lib/client.js`；同步更新前端文档、设计方案与测试计划中的启动/登录/401 行为说明。

## 2026-12-23（前端标识由 task-ledger 统一更名为 ccteamtask）

### 前端（dsh-ccteamtask）

- 将 `src/client/` 中所有 `task-ledger` 标识替换为 `ccteamtask`：宿主 kv 键前缀（`dsh-ccteamtask:*`）、i18n 命名空间、槽位注册 id/key、日志与导出文件名、样式属性、控制台日志前缀、GitLab 同步默认文件路径与 schema、台账对话专用工作区目录（`~/.dsh/ccteamtask`）。
- 重新执行 `node build.mjs` 生成 `lib/client.js`；同步更新前端文档与设计方案中的键名与槽位 id 说明。

## 2026-12-22（前端持久化迁移到 DSH 家目录，后端默认数据库迁到 data/）

### 前端（dsh-ccteamtask）

- 宿主半边 `index.js` 通过 `connection.fetch.register` 注册 `POST /api/dsh-ccteamtask/storage`，读写 `$DSH_HOME/storages/dsh-ccteamtask/`（未设置 `DSH_HOME` 时为 `~/.dsh/storages/dsh-ccteamtask/`）下 JSON 文件，目录自动创建并采用临时文件 + rename 原子写入。
- 新增 `src/client/hostStorage.ts`：启动加载 `kv.json`、内存缓存与写队列、`dbLoad`/`dbSave` 路由调用。
- `db.ts` 改为内存表 + 整库文件持久化（`users/u<userId>/personal.json`、`team-cache.json`），保留 `db` facade 与事务回滚语义，以 `subscribeDbChange` 替代 Dexie liveQuery；移除 Dexie 依赖。
- `tokenStore.ts` 改为读写 `kv.json` 中全局 `dsh-ccteamtask:auth` / `identity`；`userStorage.ts` 保留 `dsh-task-ledger:*:u<userId>` 隔离并改经 `hostStorage.ts`；偏好、筛选、同步、日志、聊天缓存随之迁移。
- 浏览器 IndexedDB/localStorage 不再作为持久化介质；按用户要求旧数据不迁移、不读取、不删除。
- 更新登录页与中英文 locale 的 Token 存储提示。

### 后端（ccteamtask）

- `app/config.py` 默认 `DB_PATH` 改为 `ccteamtask/data/ccteamtask.db`（相对代码目录，与启动目录无关）；`app/db.py` 连接前自动创建父目录；`.env.example` 改为说明默认路径并注释示例覆盖；`.gitignore` 忽略 `ccteamtask/data/`。
- `tests/test_config.py` 更新默认路径断言并新增 `test_connect_creates_parent_directory`。

### 文档与验证

- 同步更新前后端模块文档、设计方案 V1.5、根 README、AGENTS、CONTRIBUTING、`docs/ai/` 规范与测试计划。
- 已验证：后端 `pytest -q` 67 passed；前端 `node build.mjs` 构建通过（`lib/client.js` 4062893 字节，产物无 Dexie/IndexedDB，包含存储路由调用）；使用 Node 模拟宿主路由验证 `init`/`kvSet`/`kvRemove`/`dbSave`/`dbLoad`、客户端内存库事务提交/回滚、按用户文件隔离与认证跨会话持久化；未执行 DSH 宿主界面手工验收。

## 2026-12-22（前端 localStorage 偏好按 userId 隔离）

### 代码

- 新增 `dsh-ccteamtask/src/client/userStorage.ts`：统一为 `dsh-task-ledger:*` 键追加 `:u<userId>` 后缀，按当前登录用户隔离；未登录时禁止读写；旧版未隔离键在首个用户登录时迁移到该用户命名空间并删除旧键；`dsh-ccteamtask:auth` 与 `identity` 保持全局登录态。
- `db.ts` 在打开用户两库时激活命名空间、关闭时停用；`store.ts`、`options.ts`、`filter.ts`、`sync.ts`、`logger.ts`、`chat/context.ts`、`ReminderBar.tsx`、`LedgerChatPanel.tsx` 改为经 `userStorage.ts` 读写偏好、GitLab 同步配置/状态、日志、聊天会话与快照缓存等。
- 未做偏好线上同步，未改动后端与认证/身份快照键。

### 文档与验证

- 同步更新前端 `architecture.md`、`security.md`、`functional-requirements.md`、`development-guide.md`、`test-plan.md`、`design-overview.md`、`README.md` 与 `docs/ai/coding-standards.md`。
- 已验证：`node build.mjs` 构建通过并产出 `lib/client.js`；使用模拟 localStorage 验证未登录读写为空、旧键迁移、用户 1/2 命名空间隔离、`auth` 保持全局；未执行 DSH 宿主界面手工验收。

## 2026-12-22（文档结构重构与模块文档完善收尾）

### 文档与验证

- 完成模块文档结构重构：后端与前端项目实例化文档分别迁移至 `ccteamtask/docs/` 与 `dsh-ccteamtask/docs/`，根目录 `docs/` 仅保留公共规范、决策与权威设计方案；移除指向已停止维护外部项目的引用。
- 完善前端模块文档：`functional-requirements.md`、`design-overview.md`、`architecture.md`、`security.md`、`development-guide.md`、`test-plan.md`、`deployment-guide.md`（原 `installation-guide.md` 更名）与 `README.md`。
- 完善后端模块文档：`functional-requirements.md`、`design-overview.md`、`architecture.md`、`security.md`、`api-design.md`、`database-design.md`、`development-guide.md`、`test-plan.md`、`deployment-guide.md` 与 `README.md`。
- 最终验证：后端 `pytest -q` 66 passed；前端 `node build.mjs` 构建通过；`npm pack --dry-run` 清单 16 个文件（含 `docs/*.md` 8 篇，不含 `node_modules`）；全部 41 个 Markdown 文件相对链接校验通过；locale JSON 解析通过。
- 未执行：DSH 宿主界面手工验收、npm 发布、DSH 插件安装/卸载、生产 HTTPS/反向代理与 `sqlite3` CLI 在线备份恢复。

## 2026-12-22（完善后端模块文档并补充 API/数据库设计）

### 文档

- 新增 `ccteamtask/docs/functional-requirements.md`（后端功能需求 v1）：服务配置、认证与 Token、用户管理、任务管理、归档恢复、审计、事务一致性、安全与验收要点。
- 新增 `ccteamtask/docs/architecture.md`（后端模块架构）：总体架构、启动运行、模块划分与依赖、请求/写事务/同步/归档/CLI 流程、部署架构与约束。
- 新增 `ccteamtask/docs/security.md`（后端安全设计）：信任边界、Token 安全、权限控制、输入校验、事务与审计安全、错误处理、传输/CORS/部署安全、安全验收与已知风险。
- 新增 `ccteamtask/docs/api-design.md`（API 设计）：认证与请求/响应约定、全部接口清单、错误码、权限矩阵、并发语义、示例与演进约定。
- 新增 `ccteamtask/docs/database-design.md`（数据库设计）：SQLite 表结构、字段约束、索引、写事务与版本规则、迁移、备份与保留。
- 重写 `ccteamtask/docs/design-overview.md` 为概览与文档导航（移除“初始化阶段/规划模块”等过期状态）；修正 `test-plan.md` 中过期的规划/未执行描述，同步 `development-guide.md`、`deployment-guide.md`、`ccteamtask/README.md` 与各索引文档。
- 同步更新 `docs/README.md`、`AGENTS.md`、`docs/ai/documentation-standards.md` 与根 `README.md` 的文档索引及说明。

## 2026-12-22（补充前端架构与安全文档）

### 文档

- 新增 `dsh-ccteamtask/docs/architecture.md`（前端模块架构）：总体架构图、插件加载与运行、模块划分与依赖、启动/登录/同步/写操作/409/离线/个人与我的台账数据流、IndexedDB 两库与 localStorage 存储、构建分发与架构约束。
- 新增 `dsh-ccteamtask/docs/security.md`（前端安全设计）：信任边界与资产、身份与 Token 安全、401/退出、权限提示边界、数据隔离与最小化、传输与跨域、渲染/依赖/构建安全、日志导出、管理操作与一次性 Token、数据保留、安全验收要点与已知风险。
- 精简 `dsh-ccteamtask/docs/design-overview.md` 为概览与文档导航，架构与安全细节分别由 `architecture.md`、`security.md` 维护，避免重复。
- 同步更新 `dsh-ccteamtask/docs/README.md`、`dsh-ccteamtask/README.md`、`dsh-ccteamtask/docs/` 相关文档、`docs/README.md`、`AGENTS.md`、`docs/ai/documentation-standards.md` 与根 `README.md` 的文档索引及说明。

## 2026-12-22（补充前端功能需求文档）

### 文档

- 新增 `dsh-ccteamtask/docs/functional-requirements.md`（前端功能需求 v1）：覆盖登录与认证、团队任务台账、任务抽屉与历史、指派/归档/恢复、用户管理、我的台账与 `taskExt`、保留的个人台账功能、数据存储与隔离、离线同步与并发、安全与权限、不在范围与验收要点。
- 同步更新 `dsh-ccteamtask/docs/README.md`、`dsh-ccteamtask/README.md`、`dsh-ccteamtask/docs/design-overview.md`、`docs/README.md`、`AGENTS.md`、`docs/ai/documentation-standards.md` 与根 `README.md` 的文档索引及说明。

## 2026-12-22（前端安装指南更名为部署指南）

### 文档

- 将 `dsh-ccteamtask/docs/installation-guide.md` 重命名为 `dsh-ccteamtask/docs/deployment-guide.md`，标题调整为“前端插件部署与 npm 发布指南（dsh-ccteamtask）”。
- 同步更新根 `README.md`、`AGENTS.md`、`CHANGELOG.md`、`docs/README.md`、`docs/ai/documentation-standards.md`、`ccteamtask/docs/deployment-guide.md`、`dsh-ccteamtask/README.md` 及 `dsh-ccteamtask/docs/` 中的全部文档链接与索引说明。

## 2026-12-22（文档清理：移除已停止维护的个人台账项目引用）

### 文档

- 移除项目文档中指向已停止维护的外部个人台账项目的链接及“基于外部项目构建”“替代安装/卸载旧插件”等表述；改为“独立插件安装”“基于既有个人台账能力/代码构建”，旧数据保护统一表述为“旧版个人台账遗留库不打开、不迁移、不删除”。
- 涉及文件：根 `README.md`、`CONTRIBUTING.md`、`CHANGELOG.md`、`docs/README.md`、`docs/ai/`（principles、coding-standards、testing-standards）、`docs/ccteamtask设计方案V1.5.md`、`dsh-ccteamtask/README.md` 及 `dsh-ccteamtask/docs/`（README、design-overview、development-guide、test-plan、installation-guide）。
- 未修改业务代码与既有 localStorage 键名，避免破坏既有本地数据。

## 2026-12-22（完善前端模块 README）

### 文档

- 重写 `dsh-ccteamtask/README.md`：补充当前状态、技术栈、环境要求、四种安装方式与卸载验证、团队协作与个人台账功能、技术要点、项目结构、构建与类型生成、相关文档索引；明确构建与打包校验已验证，DSH 界面验收、npm 发布与安装/卸载未执行。

## 2026-12-22（完善前端模块文档）

### 文档

- 完善 `dsh-ccteamtask/docs/`：
  - `design-overview.md`：更新为已实现状态；补充系统架构图、实际模块划分与依赖、启动/登录/同步/写操作/409/离线/我的台账数据流、IndexedDB 两库与 localStorage 存储模型、安全设计、决策索引与当前限制。
  - `development-guide.md`：补充 `npm pack --dry-run` 校验、验证方式、开发约束与易错点（Token、团队数据只走 API、用户隔离、`taskExt`、权限提示、插件 id、渲染安全、API 类型同步）。
  - `test-plan.md`：更新当前状态与测试执行方式（构建/打包校验已验证，手工用例均未执行），修正环境与风险说明。
- 同步更新 `dsh-ccteamtask/docs/README.md`、`dsh-ccteamtask/README.md`、`docs/README.md` 与根 `README.md` 的文档索引描述。
- 验证：文档相对链接校验通过；未执行业务代码变更或界面验收。

## 2026-12-22（完善前端安装与 npm 发布指南）

### 文档

- 完善 `dsh-ccteamtask/docs/deployment-guide.md`：补充插件基本信息、插件市场/npm 命令行/本地源码/tarball 四种安装方式、安装与卸载验证、npm 发布前检查、构建与打包校验、npm 登录/发布/后续版本/撤回回滚，以及验证限制与故障处理。
- 已验证：`node build.mjs` 构建、`lib/client.js` 模块 ID 为 `dsh-ccteamtask`、`npm pack --dry-run` 打包清单（当前 16 个文件，含 `docs/*.md`，不含 `node_modules`）。未执行：`npm login`/`npm publish`、DSH 安装/卸载与插件市场操作（本机未检测到 `dsh` 命令）。
- 同步更新 `dsh-ccteamtask/docs/README.md`、`docs/README.md` 与根 `README.md` 中的文档索引说明。

## 2026-12-22（模块文档迁入模块 docs 目录）

### 变更（文档结构）

- 在后端 `ccteamtask/` 与前端 `dsh-ccteamtask/` 下分别创建 `docs/` 目录，将模块实例化文档从根目录 `docs/` 迁入并扁平放置：
  - `ccteamtask/docs/`：`README.md`、`design-overview.md`、`development-guide.md`、`test-plan.md`、`deployment-guide.md`。
  - `dsh-ccteamtask/docs/`：`README.md`、`design-overview.md`、`development-guide.md`、`test-plan.md`、`deployment-guide.md`。
- 移除根目录 `docs/` 下空的分类目录 `design/`、`development/`、`testing/`、`deployment/` 及其公共 README。
- 权威设计方案保留在根目录 `docs/` 下，路径调整为 `docs/ccteamtask设计方案V1.5.md`（跨模块文档）。
- 同步更新根 `README.md`、`AGENTS.md`、`CONTRIBUTING.md`、`docs/README.md`、`docs/ai/` 规范、`docs/decisions/README.md`、两个模块 `README.md`、`dsh-ccteamtask/tests/README.md`、`dsh-ccteamtask/locale/` 元数据与 `.github/` 中的文档路径引用。

## 2026-12-22（CORS 默认放通）

### 修改

- `app/config.py`：`CORS_ORIGINS` 默认值由空（不启用跨域）改为 `*`（放通所有来源，仍保持 `allow_credentials=False`、允许 `Authorization`/`Content-Type` 头）；配置逗号分隔白名单时仍按白名单限制。
- `ccteamtask/.env.example` 与本地 `ccteamtask/.env`：`CORS_ORIGINS=*`。
- 测试：`tests/test_auth.py` 新增 `test_cors_default_allows_any_origin`（默认任意来源预检 200 且返回 `Access-Control-Allow-Origin: *`），`test_config.py` 默认值断言同步；`pytest -q` 结果为 66 passed。
- 文档同步更新根 `README.md`、`AGENTS.md`、`ccteamtask/README.md`、后端开发/部署指南、前端安装说明、后端测试计划与 `docs/ai/coding-standards.md`。安全提示：默认放通仅建议本地/可信内网使用，公网部署应在 `.env` 收紧为显式来源白名单或使用同源反向代理。

## 2026-12-22（配置统一到 .env）

### 新增

- 后端 `app/config.py`：启动时加载 `ccteamtask/.env`（简单 `KEY=VALUE` 解析，支持注释、`export` 前缀、成对引号），**进程环境变量优先**；新增 `HOST`（默认 `127.0.0.1`），`PORT`/`DB_PATH`/`CORS_ORIGINS` 保持原默认值。
- 后端 `app/__main__.py`：`python -m app` 按 `.env`/环境变量的 `HOST`、`PORT` 启动 uvicorn。
- `ccteamtask/.env.example` 配置模板（提交）；本地 `ccteamtask/.env`（已 gitignore，不提交），`.gitignore` 增加 `!.env.example`。
- `tests/test_config.py`（`.env` 解析、环境变量优先、配置默认值）；`test_http_smoke.py` 改用 `python -m app` 启动。`pytest -q` 结果为 65 passed。
- 同步更新根 `README.md`、`AGENTS.md`、`CHANGELOG.md`、`ccteamtask/README.md`、后端开发/部署指南、前端安装说明、后端测试计划（命令改为复制 `.env` 后 `python -m app`）。

## 2026-12-22（修复：登录跨域预检失败提示）

### 修改

- 前端 `src/client/api.ts`：网络失败错误提示补充“检查后端 `CORS_ORIGINS` 是否包含当前页面来源（`location.origin`）”，并重新构建 `lib/client.js`。
- 文档：在根 `README.md`、后端开发/部署指南、前端安装说明中补充 DSH 跨域需设置 `CORS_ORIGINS` 的说明与 `OPTIONS 405` 故障排查。

### 验证

- 已通过：后端真实 uvicorn CORS 冒烟测试（白名单来源预检返回 ACAO，非白名单无 ACAO）；前端 `node build.mjs` 构建通过。未执行：本机 DSH 界面联调（需用户按说明以 `CORS_ORIGINS` 重启后端后验证）。

## 2026-12-22（CLI 补充：delete-admin）

### 新增

- `app/cli.py` 新增 `delete-admin --name <名字>`：软删除系统管理员（`status='deleted'`，清空 `token_hash`/`token_prefix`，`token_status='none'`），旧 Token 立即失效，保留任务与审计；之后可执行 `init-admin --name <名字>` 重新创建管理员（原名或新名均可）。仅服务器执行。
- `tests/test_auth.py` 新增 `test_cli_delete_admin_then_reinit`；`pytest -q` 结果为 65 passed。
- 同步更新根 `README.md`、`AGENTS.md`、`ccteamtask/README.md`、后端开发/部署指南、后端测试计划与后端设计概览。

## 2026-12-22（M0–M7 实现）

### 新增（后端 `ccteamtask/`）

- FastAPI 后端：`app/main.py`（CORS 白名单、统一错误体 `{error:{code,message}}`、异常映射、启动迁移）、`app/config.py`（`PORT`/`DB_PATH`/`CORS_ORIGINS`）、`app/db.py`（WAL/foreign_keys 等 PRAGMA、`BEGIN IMMEDIATE` 写事务、`PRAGMA user_version` 只追加迁移）、`app/migrations/001_init.sql`（`meta`/`users`/`tasks`/`audit_log`）。
- 认证与用户：`app/auth.py`（`cct_` + 32 字节随机 Token、SHA-256 哈希、前缀、每请求实时校验）、`app/permissions.py`（唯一权限纯函数权威：own/under/isRoot、三级角色与整树判断）、`app/services/user_service.py`（创建/改名/改角色/禁用/删除、Token 重置/禁用/启用/删除、最后一个管理员保护、负责未归档任务时删除 409）、`app/cli.py`（`init-admin`、`reset-admin`，明文仅打印一次）。
- 任务：`app/services/task_service.py`（根/子任务 code、`child_seq` 不复用、`meta.rev` 全局递增、乐观锁、白名单 PATCH、`/assign`、整树归档 `delete_batch`、恢复与父任务仍删除 409、归档列表按权限过滤、历史查询）、`app/services/audit_service.py`（只追加审计、字段级 diff、审计列表）、路由 `me`/`users`/`tasks`/`archive`/`audit`。
- 测试：`tests/` 共 65 项 pytest（认证、Token、权限矩阵表驱动单测、任务/指派/审计/归档恢复/冲突/事务回滚、真实 uvicorn HTTP 冒烟与 CORS）。
- `pyproject.toml`（name `ccteamtask`，`requires-python >=3.12`）。

### 新增（前端 `dsh-ccteamtask/`）

- 将既有个人任务台账源码/构建链整理到 `dsh-ccteamtask/`（保留个人台账视图与功能）；插件 id/包名为 `dsh-ccteamtask`，显示名为“团队任务台账”（`cordis.patch.yml`、`index.js`、`build.mjs`、`locale/`、`__ModuleLoader__.load({id})` 一致）。
- `src/client/auth/tokenStore.ts`：唯一接触 Token 的文件（`dsh-ccteamtask:auth`、`dsh-ccteamtask:identity`、401 清理回调、退出清除）。
- `src/client/api.ts`：fetch 封装（Bearer、`credentials: 'omit'`、超时/网络错误映射、401 清 Token、登录校验 `verifyLogin`）。
- `src/client/db.ts`：按用户隔离两库 `dsh-ccteamtask:personal:u<userId>` 与 `dsh-ccteamtask:team:u<userId>`（`teamTasks`/`kv`/`taskExt`，`version(1)` 起步）；`db` facade 兼容个人台账视图；旧个人库不打开、不迁移、不删除。
- `src/client/teamStore.ts`：`since=0` 全量 / `since=lastRev` 增量同步、30s + focus 同步循环、写响应更新缓存、`taskExt` 本地扩展、用户目录缓存、Api 错误 401 处理。
- `src/client/api-types.ts`：由 FastAPI OpenAPI 经 `openapi-typescript` 生成。
- `src/client/team/`：`TeamRoot.tsx`（登录门禁、启动校验、离线只读、用户切换重挂载）、`perm.ts`（仅按钮提示）、`teamStyles.ts`、视图 `LoginView`、`TeamLedgerView`、`TaskDrawer`（详情/历史字段级对比/409 保留草稿）、`AssignModal`、`ArchiveView`、`UsersAdminView`（用户与 Token 生命周期、一次性 Token 弹窗、用户审计）、`MyLedgerView`（个人任务 + 我负责的团队任务、`taskExt`、失联标记与手动清理）。
- `WorkbenchRoot`/`index.ts`：新增团队标签页与用户栏；槽位注册切换到 `TeamRoot`；`lib/client.js` 已重新构建。
- 依赖锁文件使用 `package-lock.json`（npm 安装），未保留原 pnpm 锁文件。

### 文档

- 更新根 `README.md`、`AGENTS.md`、`CHANGELOG.md`、模块 `README.md`、前后端开发指南、部署/安装指南、测试计划执行情况，记录实现约定与设计澄清（任务字段映射、个人库模型、系统管理员创建负责人、已归档 404、响应包装）。

### 验证结果

- 已通过：后端 `pytest -q` 65 passed（含真实 uvicorn HTTP 冒烟与 CORS）；前端 `node build.mjs` 构建成功；`init-admin`/`reset-admin` CLI 行为测试通过。
- 未执行：DSH 宿主内界面手工验收（未修改本机 DSH profile 安装插件）；`sqlite3` CLI 在线备份实操（本机未检测到 `sqlite3` 命令）；前端自动化单测（无测试框架配置）。

## 2026-12-22

### 新增

- 完成项目文档初始化：
  - 根目录入口文件：`README.md`、`AGENTS.md`、`CONTRIBUTING.md`、`CHANGELOG.md`、`.gitignore`。
  - `docs/` 文档体系：`docs/README.md`、`docs/ai/` 项目级 AI 研发规范、`docs/design/`、`docs/development/`、`docs/testing/`、`docs/deployment/`、`docs/decisions/`。
  - 模块说明：`ccteamtask/README.md`、`dsh-ccteamtask/README.md`。
  - `.github/` Issue 与 Pull Request 模板。

### 变更（文档按模块拆分）

- 公共规范 `docs/ai/` 保持不按模块拆分，统一适用于前后端。
- 设计、开发、测试、部署/安装文档按后端 `ccteamtask/` 与前端 `dsh-ccteamtask/` 拆分为独立模块文档目录，并补充各模块子目录 `README.md`：
  - `docs/design/ccteamtask/`、`docs/design/dsh-ccteamtask/`
  - `docs/development/ccteamtask/`、`docs/development/dsh-ccteamtask/`
  - `docs/testing/ccteamtask/`、`docs/testing/dsh-ccteamtask/`
  - `docs/deployment/ccteamtask/`、`docs/deployment/dsh-ccteamtask/`
- 移除拆分前的通用混合文档：`docs/development/development-guide.md`、`docs/testing/test-plan.md`、`docs/deployment/deployment-guide.md`（内容已拆分迁入对应模块文档）。
- 更新 `docs/README.md`、`docs/design/README.md`、`docs/decisions/README.md`、根 `README.md`、`AGENTS.md`、`CONTRIBUTING.md` 及两个模块 `README.md` 的索引与模块文档约定；技术决策记录明确公共与模块专属归属规则。
- 同步文档路径：权威设计方案当前位于 `docs/design/ccteamtask设计方案V1.5.md`，各文档引用统一更新；移除对已不在仓库中的初始化参考材料（文档模板等）的链接依赖，改为通用模板结构说明。

### 说明

- 本次仅初始化与整理项目文档、目录说明与规范，未创建业务代码、依赖清单或构建脚本。
