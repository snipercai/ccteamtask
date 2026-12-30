# 前端模块架构（dsh-ccteamtask）

## 1. 范围与架构目标

本文档说明 `dsh-ccteamtask` 前端插件的运行架构、模块划分、依赖关系、数据流、本地存储与构建分发方式，是前端架构的实现依据；功能需求见 [`functional-requirements.md`](functional-requirements.md)，安全设计见 [`security.md`](security.md)，权威设计方案见 [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)。

**当前状态（2026-12-30）**：M0、M4–M6 前端源码与构建产物 `lib/client.js` 已落地（含帮助与反馈标签页、帮助文档本地缓存与更新检查、`api-types.ts` 重新生成），`node build.mjs` 构建通过，`npm pack --dry-run` 清单校验通过；DSH 宿主内界面手工验收尚未执行，前端未配置自动化测试，npm 发布与 DSH 安装/卸载均未执行。

架构目标：

- 作为独立 DSH 客户端插件运行，通过原生槽位注册侧栏入口与主面板，不引入独立前端服务或中转服务。
- 提供个人台账与团队协作视图；个人数据仅存本地，团队数据全部通过 `ccteamtask` 服务端 API 读写，服务端是团队数据的唯一权威。
- 本地个人库与团队缓存库均按 `userId` 隔离；团队服务不可用时个人台账仍可用，团队台账只读并提示数据可能过期。
- Token 与身份快照由专门模块集中管理；前端权限提示只改善交互，不构成安全边界。
- 以 esbuild 单 chunk 产出 `lib/client.js`，宿主依赖作为外部模块由 DSH 提供，便于独立分发与版本管理。

## 2. 总体架构

```mermaid
flowchart TB
  subgraph HOST["DeepSeek Harness 宿主"]
    HOSTHALF["index.js（apply）<br/>注册 /api/dsh-ccteamtask/storage 存储路由"]
    LOADER["window.__ModuleLoader__"]
    SLOTS["槽位系统<br/>sidebar.panellist / main"]
    LOCALE["locale 服务（可选）"]
    SESS["ctx.sessions / remote 等宿主服务"]
  end

  subgraph CLIENT["lib/client.js（esbuild 单 chunk）"]
    ENTRY["src/client/index.ts"]
    TEAMROOT["team/TeamRoot.tsx<br/>启动加载 / 登录入口 / 401 / 离线降级"]
    LOGIN["team/views/LoginView.tsx"]
    WORKBENCH["views/WorkbenchRoot.tsx<br/>标签栏 / 用户栏 / 提醒栏 / 对话区"]
    TEAMVIEWS["team/views/<br/>TeamLedgerView、TaskDrawer、<br/>AssignModal、ArchiveView、UsersAdminView、<br/>BackupAdminView、HelpFeedbackView"]
    PERSONAL["个人台账视图与逻辑<br/>TaskLedgerView、ReminderView、DashboardView、<br/>SyncView、LedgerChatPanel 等"]
    TEAMSTORE["teamStore.ts<br/>同步 / 缓存更新 / API 包装"]
    API["api.ts<br/>fetch 封装 / 401 处理"]
    TOKEN["auth/tokenStore.ts<br/>唯一接触 Token"]
    HOSTSTORAGE["hostStorage.ts<br/>宿主存储路由客户端"]
    USERSTORAGE["userStorage.ts<br/>按 userId 隔离键名"]
    PERM["team/perm.ts<br/>按钮权限提示"]
    DB["db.ts（内存表）<br/>个人库 + 团队缓存库"]
  end

  subgraph STORAGE["$DSH_HOME/storages/dsh-ccteamtask/"]
    KV[("kv.json<br/>auth / identity / 个人偏好 / 帮助缓存等")]
    PERSONAL[("users/u&lt;userId&gt;/personal.json<br/>个人库")]
    TEAMCACHE[("users/u&lt;userId&gt;/team-cache.json<br/>团队缓存库")]
  end

  subgraph BACKEND["ccteamtask 后端（独立服务）"]
    REST["/api/v1 REST API<br/>Access Token 认证 / 权限 / 审计"]
    SQLITE[("SQLite ccteamtask/data/ccteamtask.db")]
  end

  HOSTHALF --> LOADER
  LOADER --> ENTRY
  ENTRY -->|ctx.slots.register| SLOTS
  ENTRY -.-> LOCALE
  SLOTS --> TEAMROOT
  TEAMROOT --> LOGIN
  TEAMROOT --> WORKBENCH
  WORKBENCH --> TEAMVIEWS
  WORKBENCH --> PERSONAL
  TEAMVIEWS --> TEAMSTORE
  TEAMVIEWS --> PERM
  TEAMSTORE --> API
  TEAMSTORE --> DB
  API --> TOKEN
  API -->|HTTPS + Bearer Token| REST
  REST --> SQLITE
  DB -->|POST /api/dsh-ccteamtask/storage| HOSTSTORAGE
  TOKEN --> HOSTSTORAGE
  USERSTORAGE --> HOSTSTORAGE
  HOSTSTORAGE -->|宿主路由| HOSTHALF
  HOSTHALF --> KV
  HOSTHALF --> PERSONAL
  HOSTHALF --> TEAMCACHE
  TEAMROOT --> DB
  PERSONAL --> DB
  PERSONAL -.->|GitLab 同步（个人双向 / 团队单向备份）| HOSTSTORAGE
  TEAMCACHE -.->|GitLab 推送备份（只读）| HOSTSTORAGE
  PERSONAL -.->|宿主会话 / 附件 / 语音等| SESS
```

## 3. 插件加载与运行

- **Host 半边**：`index.js` 导出 `id` 与 `apply(ctx)`，启动时确保 `~/.dsh/ccteamtask` 目录存在（供台账助手会话创建/归属“团队台账”工作区），注入 `connection` 后注册 `POST /api/dsh-ccteamtask/storage`，负责读写 `$DSH_HOME/storages/dsh-ccteamtask/` 下的 JSON 文件；`cordis.patch.yml` 声明插件 id、入口与注入关系。实际渲染由客户端模块 `lib/client.js` 完成。
- **客户端模块**：`build.mjs` 以 `src/client/index.ts` 为入口，输出单 chunk `lib/client.js`，通过 `window.__ModuleLoader__.load({ id: "dsh-ccteamtask", factory })` 注册。
- **槽位注册**：`src/client/index.ts` 的 `apply(ctx)` 安装日志器、i18n、宿主可选能力桥接与 GitLab 同步调度，并注册 `sidebar.panellist` 与 `main` 槽位；`main` 槽位组件为 `team/TeamRoot.tsx`，槽位注册 id 为 `ccteamtask`。
- **外部模块**：`react`、`react-dom`、`cordis`、`@deepseek-ai/*` 作为外部模块由宿主提供，避免双实例；其余依赖打包进 chunk。
- **插件 id 一致性**：`dsh-ccteamtask` 在 `cordis.patch.yml`、`index.js`、`build.mjs`、`lib/client.js` 四处一致。
- **类型生成**：API 请求类型由 `openapi-typescript` 从后端 OpenAPI 生成到 `src/client/api-types.ts`，不手写共享类型。

## 4. 模块划分与依赖关系

| 模块 | 职责 | 主要依赖 |
|---|---|---|
| `index.js`、`cordis.patch.yml` | Host 半边入口、插件声明与宿主文件存储路由（`$DSH_HOME/storages/dsh-ccteamtask/`） | 宿主加载、connection |
| `build.mjs`、`lib/client.js` | 构建脚本与单 chunk 产物 | esbuild |
| `src/client/index.ts` | 安装日志与 i18n、注册槽位、保留 GitLab 同步调度与宿主可选能力桥接（含语音、技能、模型目录注入桥接与就绪订阅、`uiSession` 审批交互） | 视图、i18n、logger |
| `src/client/team/TeamRoot.tsx` | 启动加载（boot/app）、未登录打开本地 `u0` 库并进入工作台、登录成功入口、用户两库打开、`GET /me` 校验、401 清理与离线状态 | api、tokenStore、db、teamStore、WorkbenchRoot |
| `src/client/team/views/LoginView.tsx` | 登录弹窗表单：服务地址与 Token 输入（`type=password`、显示/隐藏与清除），调用 `verifyLogin` 验证后回调登录 | api |
| `src/client/views/WorkbenchRoot.tsx` | 顶层容器：提醒栏（登录入口/当前用户/在线状态/退出登录通过 `auth` 插槽渲染在今日待办统计行）、标签页、错误边界、底部对话区（透传 `identity`/`online`/`sessions`/`fileUpload`/`modelDirectories`/`uiSession`/`speech`/`skills`/`sessionHome` 到 `LedgerChatPanel`）；标签顺序以待办提醒为首，默认展示待办提醒，未登录时隐藏团队标签、用户管理与备份恢复，点击登录按钮才弹出 `LoginView` 弹窗；`system_admin` 在“用户管理”后看到“备份恢复”；“帮助与反馈”始终追加在所有标签最后，未登录时显示登录提示 | 各视图、LoginView、ReminderBar、LedgerChatPanel |
| `src/client/team/views/TeamLedgerView.tsx` | 团队台账：复用个人台账页的树形虚拟表格、列偏好/页面设置（含全局任务类型增删改与显示排序）、筛选、排序、行内编辑、完成弹窗、标签、批量归档、导入导出与日志；18 列映射团队 DTO，写操作经 `teamStore` API 并处理 409 | teamStore、perm、teamImport、useTeamTaskEdit、个人台账共享组件（FilterPanel/EditableCell/TagSelect/PageSettingsModal/CompleteTaskDialog/ResizeGuide/import/export）与 TaskDrawer |
| `src/client/team/useTeamTaskEdit.ts` | 团队任务行内编辑与完成弹窗共用逻辑：字段校验、`PATCH /tasks/:id` + `base_rev`、409 冲突刷新缓存并提示、状态改“已完成”补填实际完成与工时；从 `teamRows.ts` 复用 `TeamEditableRow` | api、db、teamStore、CompleteTaskDialog、teamRows |
| `src/client/team/teamRows.ts` | 团队任务 DTO → 个人台账字段模型映射与派生字段（延期/叶子/负责人名），供团队台账、待办提醒、顶部提醒栏与台账助手快照/动作规划复用 | compute、db、teamStore、types |
| `src/client/views/PageSettingsModal.tsx` | 页面设置弹窗（台账与待办提醒复用）：分类卡片布局（标题/副标题、显示设置滑块卡片、列设置卡片含冻结列与显示列计数、任务类型卡片）；类型列表支持上移/下移与恢复默认；可选 `typeManager` 为团队台账提供全局任务类型新增、行内编辑（编码+名称、保存/取消、Enter/Esc）与删除（权限提示、错误提示、确认）；可选 `topBarSettings` 在待办提醒页显示“顶部统计与提醒”配置区 | useTablePrefs、types、TopBarSettingsSection |
| `src/client/views/ReminderView.tsx` | 待办提醒：聚合个人库 `db.tasks` 与团队缓存 `getTeamDb().teamTasks` 的叶子任务（复用 `teamRows.ts` 的 `buildTeamRows` 映射团队 DTO 与用户目录），按用户本地分类配置顺序渲染可见分区（内置四分类 + 自定义筛选分类，隐藏不渲染、全部隐藏空状态），工具栏提供“团队 / 本人”负责人范围单选筛选（状态提升至 `WorkbenchRoot`，默认团队=负责人为所有人，本人=负责人为当前登录用户，作用于全部分类并同步驱动顶部提醒栏统计）与独立“分类设置”入口；各分类表新增首列“任务来源”徽标区分团队台账与个人台账；团队任务复刻团队台账编辑（复用 `useTeamTaskEdit` 与团队 `TaskDrawer`，权限提示与离线只读），各分类表头支持按任务ID/负责人/计划完成/实际完成/延期/工时排序（默认计划完成升序、各分类独立），个人任务保持行内编辑、列偏好与页面设置；打开页面设置时传入 `topBarSettings` 显示顶部栏配置区 | db、teamStore、perm、useTeamTaskEdit、TaskDrawer、teamRows、PageSettingsModal、ReminderCategoryModal、reminderCategories、filter 等 |
| `src/client/reminderCategories.ts` | 待办提醒分类配置模型与清洗：内置四分类默认配置、自定义分类（名称/显隐/筛选条件）、`sanitizeReminderCategories`（补齐缺失内置、丢弃非法或空规则自定义、保证 id 唯一） | filter |
| `src/client/views/ReminderCategoryModal.tsx` | 待办提醒分类配置弹窗：草稿式管理内置分类改名/显隐/上移下移/恢复默认（不可删除），新增/编辑/删除自定义分类；自定义规则嵌入 `FilterPanel` 并实时统计叶子任务命中数，保存后一次性写入 `useTablePrefs` | filter、reminderCategories、FilterPanel、types |
| `src/client/views/ReminderBar.tsx` | 顶部提醒栏：聚合个人库与团队缓存的叶子任务计算 16 项可选统计（按 `topBarConfig` 多选展示，并接收工作台传入的 `ownerScope` 与 `identity` 同步按“团队 / 本人”负责人范围统计）；按 `topBarConfig.groups` 渲染可配置提醒头与提示按钮；勾选状态使用 `dsh-ccteamtask:reminder-checks` v2 结构（兼容旧版按日/周迁移）并按按钮所选周期键自动重置 | db、teamStore、teamRows、store、reminderBarConfig、userStorage |
| `src/client/reminderBarConfig.ts` | 顶部统计与提醒配置模型：16 项统计清单、默认 3 项统计与 5 组/8 按钮默认配置、`resolveTopBarConfig` 清洗（保留统计项、提醒头与按钮的已配置顺序）、唯一 id 生成、`periodKeyFor` 日/周/月/季度/年度周期键 | i18n、compute |
| `src/client/views/TopBarSettingsSection.tsx` | 内嵌页面设置弹窗的顶部栏配置区（紧凑单页布局）：标题栏右侧固定“恢复默认/保存顶部栏配置”，校验错误显示在其下；统计项以 4 列紧凑网格展示复选框多选与 ↑ ↓ 顺序调整；提醒头单列折叠列表（显示标题输入、字数、按钮数量与 ↑ ↓/删除，默认折叠，点击 ▸ 展开编辑按钮与新增按钮）；保存写入 `useTablePrefs.topBarConfig` | store、reminderBarConfig |
| `src/client/team/teamImport.ts` | 团队导入行校验分析与逐行创建：负责人按用户目录匹配、父级先建、受角色/权限限制，失败返回已成功条数 | import、teamStore、perm |
| `src/client/team/views/TaskDrawer.tsx` | 任务抽屉：新增与编辑模式共用同一表单布局与控件（上级选择、全局任务类型下拉、标签 chip 多选/新增/删除、协办人下拉多选、任务 ID 按个人台账规则生成并可编辑、字段校验、历史页签、负责人只读与指派弹窗、409 冲突刷新与保留草稿）；编辑模式任务 ID 可编辑，上级任务在有修改权限时为下拉（候选排除自身与后代并受 `canCreateChildHint` 过滤，当前上级始终保留，根选项按 `canCreateRootHint` 或当前已是根显示），选择新上级后同步任务类型并重算任务ID输入框建议值（选根保留当前类型按根规则重算），保存时上级变化先调用 `moveTeamTask` 再以新 `base_rev` 调用 `patchTeamTask`；主键只读；不包含任务类型管理 | teamStore、perm、options、types |
| `src/client/team/views/AssignModal.tsx` | 指派弹窗：`GET /users?assignable=true` 下拉，提交 `/assign`，处理 409 与错误 | teamStore |
| `src/client/team/views/ArchiveView.tsx` | 归档视图：合并展示团队归档（`GET /archive`）与个人归档（`db.archive`），任务来源列徽标区分；团队支持历史、`/restore` 与 `DELETE /archive/{id}` 彻底删除并处理 409；个人支持按 `archiveBatch` 恢复与递归彻底删除；离线时仅展示/操作个人归档 | teamStore、db、hooks |
| `src/client/team/views/UsersAdminView.tsx` | 用户管理（仅 `system_admin` 可见）：用户与 Token 生命周期、一次性 Token 弹窗、用户审计 | api、teamStore |
| `src/client/team/views/BackupAdminView.tsx` | 备份恢复（仅 `system_admin` 可见）：页面按“1. 数据库备份与恢复”“2. GitLab 数据迁移备份/恢复”两场景卡片布局，共用操作记录置后；备份列表/操作记录/GitLab 历史备份采用固定表格百分比列宽与限高滚动；顶部固定反馈区以 `tm-alert` 醒目展示操作结果（成功淡绿、错误红）；数据库手工备份/离线上传 `.db` 备份/恢复与操作详情；GitLab 迁移配置、测试连接、备份到 GitLab、进入页面按本地已保存完整配置自动静默刷新历史、历史快照详情、选择离线快照文件（本地 JSON 读取后复用校验预览/恢复，来源与 GitLab 互斥）、三种恢复模式预览/确认与结果展示；当前管理员恢复后 Token 失效提示 | api、teamStore、gitlabMigration |
| `src/client/userDisplay.ts` | 统一展示名称：系统管理员角色返回“系统管理员”，其他角色返回原姓名；供工作台顶部、团队/归档/用户管理/备份恢复/分配/助手等视图复用 | — |
| `src/client/team/views/HelpFeedbackView.tsx` | “帮助与反馈”容器（始终位于标签栏最后）：顶部工具栏、在线/离线提示、“帮助”“反馈”子标签切换 | HelpPanel、FeedbackPanel |
| `src/client/team/views/HelpPanel.tsx` | 帮助子页：进入时先展示本地缓存，在线时 `GET /api/v1/help` 检查更新（比较更新时间/标题/正文/更新人，有变化才刷新缓存与展示），离线或请求失败展示上次缓存并提示；`MarkdownText` 渲染；系统管理员上传本地 `.md`/`.markdown` 到编辑区预览后保存（同步更新缓存）、手工编辑；非管理员只读；离线禁用写操作 | api、MarkdownText、helpCache、userStorage |
| `src/client/team/helpCache.ts` | 帮助文档本地缓存：`HelpDoc` 类型、缓存解析校验（非法视为无缓存）、按用户键 `dsh-ccteamtask:help-doc` 读写/清除与新旧文档差异判断 | userStorage |
| `src/client/team/views/FeedbackPanel.tsx` | 反馈子页：提交标题/正文、分页列表、关键字/提出人/日期/状态筛选、作者行内编辑、系统管理员关闭/重新打开/删除（二次确认） | api |
| `src/client/team/gitlabMigration.ts` | 浏览器端 GitLab 迁移客户端：按用户隔离的本地配置（`dsh-ccteamtask:gitlab-migration`）、项目/分支/用户校验、固定文件读写、`last_commit_id` 并发重试、`queryToken` 兼容、提交历史与按提交读取快照；`readOfflineMigrationSnapshot` 解析本地快照 JSON 并兼容导出接口 `{snapshot}` 包装 | userStorage、fetch |
| `src/client/team/perm.ts` | 前端按钮权限提示：按服务端同口径计算创建/修改提示，**非安全边界** | tokenStore、db |
| `src/client/team/teamStyles.ts` | 团队视图样式（使用宿主 `--dsw-alias-*` token）；含帮助/反馈子标签、编辑器、反馈卡片与分页样式 | — |
| `src/client/api.ts` | fetch 封装：Bearer 头、`credentials: 'omit'`、统一 `ApiRequestError`、401 清理并回调、`verifyLogin`；`api.upload` 以 `FormData`（`multipart/form-data` 的 `file` 字段）上传文件 | tokenStore、api-types |
| `src/client/auth/tokenStore.ts` | `auth` 与 `identity` 快照存取、401/退出清理，**唯一接触 Token 的文件** | hostStorage |
| `src/client/hostStorage.ts` | 启动时加载 `kv.json`、写队列与 `dbLoad`/`dbSave` 宿主路由调用 | 宿主存储路由 |
| `src/client/userStorage.ts` | 按 `userId` 隔离 `dsh-ccteamtask:*` 键、用户切换通知 | hostStorage |
| `src/client/db.ts` | 内存表 + 宿主文件持久化、按 `userId` 打开/关闭、`db` facade、`nextTaskId`（统一 `T-YYYYMMDD-XXXXXXXX`，`crypto.getRandomValues` 生成并避让已有 ID）、变更订阅；`validateTask` 同时接受新格式与个人历史 `T-YYYYMMDD-NNN`；加载旧任务时为缺失的 `history` 补空串 | hostStorage、types、compute、userStorage |
| `src/client/taskHistory.ts` | 个人任务历史信息：按 `FIELD_ORDER`（除 `id/history`）对比字段差异、生成精简文案（`时间 修改 字段：旧→新`，空值显示「空」、超 12 字截断）、追加与解析（历史行/最新一条）；供行内编辑、抽屉、删除标签与对话助手复用 | types、import（`FIELD_ORDER`）、i18n |
| `src/client/teamStore.ts` | 全量/增量同步、30s + focus 同步循环、写响应更新缓存、用户目录与全局任务类型缓存（`kv.taskTypes`）、任务类型新增/修改/删除 API 封装（`createTeamTaskType`/`updateTeamTaskType`/`deleteTeamTaskType`）、任务移动封装（`moveTeamTask` → `POST /api/v1/tasks/:id/move`）、API 包装、`kv.lastRev`、`kv.taskCacheVersion`（版本不匹配时强制全量刷新以清理旧数字任务 ID 缓存；整库恢复等服务端 rev 回退时自动全量重建缓存，`lastRev` 以服务端 rev 为准）；任务 ID 类型为字符串 | api、db |
| `src/client/api-types.ts` | 后端 OpenAPI 生成的请求类型（响应 DTO 由本地接口补充） | 生成产物 |
| `src/client/chat/context.ts` | 台账快照与提示词组装：全量摘要常驻（含今天/本周/下周计划完成口径与未完成数）、意图识别（字段/状态/延期/日期/列表/统计/修改）、相关任务详细行（≤3000 字符/20 行）、核心字段清单（≤3500 字符/60 行）、最近更新兜底（8 行）、条件匹配摘要、增量变化字段级（`new` 核心行 / `changed` 仅 `chg` / `deleted`，≤2000 字符）与缓存 `v2`（保存上次发送行用于计算变化字段；增量截断时未发送的新任务下一轮继续提示）；支持 `scope: personal/team` 隔离缓存键、`summaryOnly` 仅摘要模式（不读写缓存）与双台账提示词（`ledger` 字段、团队 assign/move/归档/权限/离线规则） | compute、dashboard、types、userStorage |
| `src/client/chat/teamActions.ts` | 团队动作规划与执行：解析任务引用、归一化字段、校验长度/日期/工时/状态/已完成规则/任务ID唯一性/负责人可指派/上级防环/权限提示/无变化；生成确认计划；执行时按计划 `rev` 作为 `base_rev` 逐条调用 `teamStore` API，409 刷新缓存并停止，返回部分成功数量 | teamStore、perm、teamRows、compute、types |
| `src/client/views/LedgerChatPanel.tsx` | 底部台账助手面板：读取个人库与团队缓存（`teamTasks`/`users`/`taskTypes`）生成双台账快照；按台账意图选择 `summaryOnly`；解析 `ledger-actions` 并按 `ledger` 路由到个人 `actions.ts` 或团队 `teamActions.ts`；确认弹窗展示台账来源、字段前后值、归档后代数与阻塞问题，执行期间禁用按钮；展开态顶部拖拽条支持指针拖动与 ↑/↓ 键调整高度（160px 至主容器高度 - 160px）并按用户持久化 `dsh-ccteamtask:chat-height` | chat/context、chat/protocol、chat/actions、chat/teamActions、teamRows、db、hooks |
| `src/client/views/ModelMenu.tsx` | 台账助手原生样式模型选择器：复用宿主 `modelDirectories` 会话目录，根菜单（模型/推理等级）、模型列表（提供方分组、搜索、推理档位过滤、失败提供方重试、加载/空/错误态）、选择中等待态与失败提示；打开时刷新目录 | chat/model、i18n |
| `src/client/views/MarkdownText.tsx` | 助手回复轻量安全 Markdown 渲染（标题、列表、引用、代码块、行内代码、表格、链接、分隔线），React 节点输出不使用 HTML 注入 | react |
| `src/client/views/ChatIcons.tsx` | 助手输入卡片图标（附件加号、发送箭头、停止方块、麦克风） | react |
| `src/client/views/`、`compute.ts`、`filter.ts`、`options.ts`、`store.ts`、`sync.ts`、`merge.ts`、`dashboard.ts`、`import.ts`、`export.ts`、`chat/`、`i18n.ts`、`logger.ts` 等 | 个人台账视图、计算、筛选、导入导出、GitLab 同步（按台账独立配置：个人双向同步；团队台账只读缓存映射后单向推送备份）、对话助手（提示词允许宿主工具查询外部信息、台账写入仍需动作块确认、订阅 `uiSession` 审批交互并显示活跃工具名）、日志等（保留） | 个人库、团队缓存库、宿主能力 |

依赖原则：

- 团队视图只通过 `teamStore` 读写团队数据；`db.ts` 不依赖视图；`perm.ts` 只做按钮提示。
- 个人台账逻辑保持独立，不直接触碰团队缓存库。
- 团队数据写入必须经过 `api.ts`/`teamStore.ts` 调用服务端 API，不在本地伪造或覆盖团队缓存。

## 5. 数据流

### 5.1 启动、登录与退出

1. 宿主加载插件并执行 `src/client/index.ts` 的 `apply(ctx)`：安装日志器、i18n、可选宿主能力桥接、GitLab 同步调度与槽位注册；`TeamRoot` 挂载后先调用宿主存储路由加载 `kv.json`。
2. `TeamRoot` 进入 `boot`：若 `kv.json` 存在 `auth` 与 `identity`（且 `userId` 有效），打开该用户的两库文件并进入 `app`，渲染本地缓存（个人台账 + 团队缓存只读），同时异步调用 `GET /api/v1/me` 校验身份；若不存在有效凭据，打开保留的本地命名空间 `users/u0/` 并进入 `app` 的未登录状态。
3. 校验成功：更新 `identity` 快照与 `kv.me`，执行同步（无 `lastRev` 全量，否则增量），启动 30s 定时 + 窗口 `focus` 增量同步循环。
4. 校验失败：401 由 `api.ts` 调用 `handleUnauthorized` 清理 `auth`/`identity` 并触发 `TeamRoot` 关闭用户库、打开本地 `u0` 库并回到未登录工作台；网络失败则设置离线状态，保留个人台账与团队缓存只读可用，顶部提示“服务不可用 · 团队数据只读（可能过期）”。
5. 登录：未登录时工作台默认展示待办提醒，顶部提醒栏统计行（今日待办数量所在行）与团队台账页提供“登录”按钮，点击后才弹出 `LoginView` 弹窗；`LoginView` 用显式服务地址与 Token 调用 `verifyLogin`（`GET /me`，验证前不持久化），成功后保存 `auth`/`identity` 到 `kv.json`、打开 `users/u<userId>/` 两库并激活该用户的键命名空间，再强制全量同步，工作台切换为已登录标签与数据。
6. 退出登录 / 401：停止同步循环、关闭两库（不删文件）、停用键命名空间、清理 `auth` 与 `identity`、打开本地 `u0` 库并回到未登录工作台（默认待办提醒）。

### 5.2 同步与写操作

- **全量同步**：`GET /tasks?since=0`，在单个本地事务中清空并写入未删除任务，`kv.lastRev` 取 `max(当前值, 响应 rev)`，随后刷新用户目录；事务提交后整库写入 `team-cache.json`。
- **增量同步**：`GET /tasks?since=lastRev`，按响应写入/移除 `teamTasks`（`deletedAt` 非空视为墓碑并删除缓存行），推进 `kv.lastRev`；30s 定时器在页面隐藏时跳过，窗口 `focus` 时触发。团队任务 ID 统一为字符串后，`kv.taskCacheVersion` 缺失或不是 `2` 时首次同步自动执行 `fullSync()`，清空旧数字 ID 缓存后全量加载。
- **写操作**：创建、修改、移动、指派、归档、恢复、彻底删除均通过 `teamStore` 调用服务端 API；成功写操作使用响应 DTO 更新 `teamTasks` 并推进 `lastRev`；归档响应为墓碑时移除缓存中目标任务及全部后代；恢复按 `delete_batch` 整批生效，成功后执行全量同步带回同批子任务；彻底删除移除缓存中目标子树，归档页成功后重新拉取归档列表；归档/删除任务不删除本地 `taskExt`。
- **刷新按钮**：团队台账页“刷新”调用 `syncNow(true)` 强制全量同步，清空并重建本地团队缓存，确保已归档/彻底删除任务不再残留。
- **409 冲突**：抽屉保存、指派、归档页恢复与彻底删除遇到 `rev_conflict` 时，用响应附带的最新 `task` 刷新缓存与 `base_rev`，保留表单/选择草稿并提示重试，不自动合并。
- **离线**：团队写操作要求在线；离线时团队台账只读，个人台账仍可读写；不提供离线写队列。

### 5.3 个人台账

- 个人台账视图通过 `db.ts` 的 `db` facade 访问当前用户的个人库；个人库字段沿用个人版 `TaskRecord` 模型，以便复用既有视图、计算与 GitLab 同步。
- 个人删除归档：`db.ts` 的 `PersonalDB` 新增 `archive` 表（`ArchivedPersonalTask { task, archivedAt, archiveBatch }`），个人台账批量删除与 `chat/actions.ts` 删除改为调用 `archivePersonalTasks` 移入归档表；`restorePersonalArchive` 按 `archiveBatch` 整批恢复（父任务仍归档时拒绝），`purgePersonalArchive` 递归删除该归档任务及全部归档后代；活跃视图仍只读 `tasks`，GitLab 同步不读写 `archive` 表，旧 `personal.json` 缺少 `archive` 按空数组兼容。
- 任务新增持久化字段 `history`（多行文本）：行内编辑（`useTaskInlineEdit`）、完成补填弹窗、抽屉保存（`TaskLedgerView`/`ReminderView`）、删除标签联动（`TaskDetailDrawer.removeTag`）与对话助手确认修改（`chat/actions.ts`）写入成功后通过 `taskHistory.ts` 追加一条精简历史；个人台账表格新增只读列「历史信息」（`PERSONAL_COLUMN_IDS`，团队台账仍用 18 列 `COLUMN_IDS`），抽屉底部展示完整历史；`history` 纳入 `FIELD_ORDER` 随导入导出与个人 GitLab 同步传输，团队映射记录固定为空串。
- “我的台账”Tab 页及 `MyLedgerView` 视图已移除；`taskExt` 表结构与既有本地数据保留（不迁移、不删除、永不上传），仅不再提供界面查看/编辑。

### 5.4 台账助手（双台账）

1. `LedgerChatPanel` 读取个人库 `db.tasks` 与团队缓存 `getTeamDb().teamTasks`、`kv.users`、`kv.taskTypes`；个人行用 `deriveAll()`、团队行用 `teamRows.ts` 的 `buildTeamRows()` 生成，复用同一套快照裁剪逻辑。
2. 发送前按用户文本判断显式台账：仅提到团队时个人快照 `summaryOnly`，仅提到个人时团队快照 `summaryOnly`，否则两边完整生成；未登录不生成团队快照，离线时团队快照标注只读；团队快照只附加任务类型与可指派用户姓名，不发送 Token 或用户敏感字段。
3. 助手输出 `ledger-actions` 动作块：根对象 `ledger` 省略按 `personal`；`personal` 走 `chat/actions.ts` 的本地规划与事务执行；`team` 先检查登录/在线，再由 `chat/teamActions.ts` 生成确认计划（含 `base_rev`），确认后逐条调用 `teamStore` API；个人台账不直接触碰团队缓存，团队台账不直接写本地缓存。
4. 团队确认弹窗显示台账来源、字段前后值、指派/移动目标与归档后代数量；阻塞问题存在或执行期间禁用确认；取消不产生写入。
5. 团队执行遇到 409 时使用响应任务刷新缓存并中止，提示用户重试；多动作逐条执行，失败时返回已成功数量，由面板提示部分成功；归档子树后代缓存由后续增量同步清理，与团队批量归档一致。

## 6. 本地存储架构

前端持久化全部位于 DSH 家目录：`$DSH_HOME/storages/dsh-ccteamtask/`（未设置 `DSH_HOME` 时为 `~/.dsh/storages/dsh-ccteamtask/`）。浏览器 IndexedDB 与 localStorage 不再作为持久化介质；旧数据不读取、不迁移、不删除。

### 6.1 宿主存储路由

- Host 半边 `index.js` 通过 `ctx.inject(['connection'])` 注册 `POST /api/dsh-ccteamtask/storage`，负责 JSON 文件读写、目录自动创建与临时文件 + rename 原子写入。
- 客户端 `hostStorage.ts` 启动时调用 `init` 一次性加载 `kv.json` 到内存；之后所有键值读取同步命中内存，写入按队列调用 `kvSet`/`kvRemove`。
- 两库文件通过 `dbLoad`/`dbSave` 按用户与类型（`personal` / `team-cache`）读写；写入按队列串行，失败返回错误响应，客户端记录日志。

### 6.2 文件与数据（均按 `userId` 隔离）

| 文件 | 内容 | 说明 |
|---|---|---|
| `kv.json` | 全局键 `dsh-ccteamtask:auth`（`{ baseUrl, token }`）、`dsh-ccteamtask:identity`（`{ userId, name, role, baseUrl }`）；按用户键 `dsh-ccteamtask:*:u<userId>`（列偏好、待办提醒分类配置（随 `table-prefs`）、筛选、自定义类型/标签、常用人名、类型排序、提醒打卡、GitLab 同步启用台账 `gitlab-sync-ledgers`、个人/团队台账各自独立的同步配置与状态 `gitlab-sync` / `gitlab-sync:team` 及对应 state、日志、聊天会话与快照缓存、对话区高度 `dsh-ccteamtask:chat-height`、帮助文档缓存 `help-doc` 等） | 认证/身份全局；其余键统一追加 `:u<userId>` 后缀 |
| `users/u<userId>/personal.json` | `tasks`（主键 `id`）、`sync`（主键 `key`）、`archive`（主键 `task.id`，含 `archivedAt`/`archiveBatch`） | 个人独立任务、GitLab 同步基准与本地归档任务；不含团队字段；未登录时使用保留命名空间 `users/u0/personal.json` |
| `users/u<userId>/team-cache.json` | `teamTasks`（主键 `id`）、`kv`（主键 `key`）、`taskExt`（主键 `teamTaskId`） | 团队任务只读缓存、同步/用户目录元数据、历史本地扩展（仅保留数据，界面已不再展示） |

- 团队缓存 `kv` 键：`lastRev`、`taskCacheVersion`（当前 `2`）、`users`、`usersFetchedAt`、`me`。
- 台账助手快照缓存：个人键 `dsh-ccteamtask:chat-snapshot:<sessionId>`，团队键 `dsh-ccteamtask:chat-snapshot-team:<sessionId>`；均按 `userId` 隔离，`clearSnapshotCache()` 同时清理两边。
- 帮助文档缓存：键 `dsh-ccteamtask:help-doc`（按 `userId` 隔离为 `:u<userId>`），保存最近一次成功读取或系统管理员保存的 `HelpDoc`（`title/content/updatedBy/updatedByName/updatedAt`）；服务端返回无文档时清除缓存。
- `taskExt` 字段：`teamTaskId`、`note`、`nextAction`、`personalStatus`、`updatedAt`；随“我的台账”Tab 页移除不再提供界面读写，仅保留以兼容既有本地缓存文件，永不上传。
- `userStorage.ts` 在打开用户两库时激活当前 `userId` 命名空间、在关闭两库时停用；未登录时打开保留命名空间 `u0`，个人台账与偏好写入 `:u0` 键，不读写任何真实用户数据。
- 切换用户时先关闭旧用户内存库再加载新用户文件，不删除旧用户文件；`WorkbenchRoot` 以 `key={identity.userId}` 重新挂载，避免命中旧用户状态。
- 备份恢复：`BackupAdminView` 在已登录且 `system_admin` 时展示；数据库备份/恢复直接调用 `/api/v1/admin/backups*`，GitLab 迁移由 `gitlabMigration.ts` 在浏览器端读写固定文件（默认 `data/ccteamtask-server-backup.json`，与个人/团队同步文件分开）并调用 `/api/v1/admin/migrations/export|preview|restore`；GitLab 配置与 Token 仅存本地 `dsh-ccteamtask:gitlab-migration`（按 userId 隔离）；恢复成功后若 `actorActive=true` 触发 `syncNow(true)` 刷新团队缓存，否则提示当前 Token 失效。
- 本模块不做偏好线上同步；`kv.json` 与两库文件仅存本机 DSH 家目录。

## 7. 构建与分发架构

- 技术栈：React 18、Zustand 5、esbuild 0.24（`@tanstack/react-table`、`@tanstack/react-virtual`、`echarts`、`xlsx` 等依赖）；不再依赖 Dexie。
- 构建产物：`lib/client.js` 单 chunk，随仓库提交；修改源码后必须重新执行 `node build.mjs`。
- 打包清单：`package.json` 的 `files` 包含 `index.js`、`lib/client.js`、`cordis.patch.yml`、`locale/*.json`、`docs`、`icon.svg`；`README.md` 与 `package.json` 自动包含。
- 宿主依赖：`peerDependencies` 声明 `@deepseek-ai/dsh >=0.2.2-rc.5`；`dsh plugin add dsh-ccteamtask` 等方式安装（详见 [`deployment-guide.md`](deployment-guide.md)）。
- 主题与国际化：团队视图样式引用宿主 `--dsw-alias-*` 语义 token；界面文案通过 i18n 管理，中英文词典保持一致。

## 8. 架构约束

- 不引入新的后端、中转服务或前端服务端渲染；团队数据访问统一走 `ccteamtask` REST API。
- 前端不实现独立认证、不修改宿主鉴权、不做服务端权限判断；权限提示仅用于按钮显隐。
- 个人数据与历史本地 `taskExt` 永不上传；`teamTasks` 是只读缓存；前端持久化仅写入 `$DSH_HOME/storages/dsh-ccteamtask/`，不读写浏览器 IndexedDB/localStorage 旧数据；个人台账键按 `userId` 隔离且不做线上同步。
- 不引入设计方案明确排除的流程或技术（待签收/签收/拒绝、团队任务下的个人子任务、离线团队写队列、实时推送等）。
- 团队台账复刻个人台账页全部功能并复用列偏好/筛选/页面设置组件；团队写操作仍只经 `api.ts`/`teamStore.ts` 调用服务端 API，不在本地伪造团队缓存。团队导入导出经用户确认纳入（见 [`decisions/0001-team-ledger-reuse-personal.md`](decisions/0001-team-ledger-reuse-personal.md)），导入逐行调用 `POST /tasks`，导出仅基于本地缓存行。团队任务类型为后端全局元数据（`task_types` 表，`/api/v1/task-types`）：前端缓存于 `kv.taskTypes` 并随同步刷新；页面设置按角色提示增删，新增抽屉仅选择不管理；个人台账本地任务类型目录（`options.ts`）不受影响。

## 9. 相关文档

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) — 权威设计方案
- [`functional-requirements.md`](functional-requirements.md) — 前端功能需求（v1）
- [`security.md`](security.md) — 前端安全设计
- [`design-overview.md`](design-overview.md) — 前端模块设计概览
- [`development-guide.md`](development-guide.md) — 前端开发指南
- [`test-plan.md`](test-plan.md) — 前端测试计划
- [`deployment-guide.md`](deployment-guide.md) — 前端插件部署与 npm 发布指南
- [`decisions/README.md`](decisions/README.md) — 前端模块技术决策记录索引（`0001`–`0010`）
- [`../../ccteamtask/docs/design-overview.md`](../../ccteamtask/docs/design-overview.md) — 后端模块设计概览
