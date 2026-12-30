# 前端开发指南（dsh-ccteamtask）

## 1. 文档概述与当前状态

本文档说明前端插件模块 `dsh-ccteamtask/` 的开发环境、实现现状、实际结构、构建、类型生成与调试方式，适用于前端开发人员与 AI。

**当前状态（2026-12-30）**：M0 已完成前端插件源码与构建链整理到本目录；M4–M6 团队功能、帮助与反馈标签页（含帮助文档本地缓存与打开时更新检查）源码已实现，`node build.mjs` 构建通过并产出 `lib/client.js`；`api-types.ts` 已由最新 OpenAPI 重新生成（含 `HelpUpdate`、`FeedbackCreate`、`FeedbackUpdate` 与帮助/反馈路径）。**DSH 宿主内界面手工验收尚未执行**（未修改本机 DSH profile 安装插件）；前端无自动化单测。

公共协作要求（分支、提交、PR、通用检查）见根目录 [`CONTRIBUTING.md`](../../CONTRIBUTING.md)，本文档仅覆盖前端插件模块。

## 2. 开发环境（实际验证）

| 项目 | 版本或要求 | 说明 |
|---|---|---|
| 操作系统 | Windows（本次开发环境） | — |
| Node.js / npm | v24.13.0 / 11.11.0 | `npm install --legacy-peer-deps` 安装依赖，`node build.mjs` 构建 |
| 前端技术栈 | React 18 + Zustand 5 + esbuild 0.24 | 依赖包括 `@tanstack/react-table`、`echarts`、`xlsx` 等；已移除 Dexie |
| DSH 宿主 | 本机有 DeepSeek Harness，但插件未安装到其 profile | 界面验收待执行 |
| 后端服务 | Python 后端（可选） | 生成 API 类型、联调登录/团队功能；仅使用个人台账需登录过一次获取 `userId` |
| Git | 已安装 | 仓库：<https://github.com/snipercai/ccteamtask> |

## 3. Fork 结果与实际项目结构

既有个人台账源码/构建/视图/计算/同步/聊天能力保留在 `dsh-ccteamtask/`，未大规模移动原有文件；插件 id 与包名为 `dsh-ccteamtask`，显示名“团队任务台账”。

| 路径 | 状态 | 说明 |
|---|---|---|
| `cordis.patch.yml`、`index.js`、`build.mjs`、`lib/client.js`、`locale/` | 改 | id/包名四处一致；`index.js` 注册 `/api/dsh-ccteamtask/storage` 宿主文件存储路由；locale 标题改为“团队任务台账” |
| `package.json` | 改 | name `dsh-ccteamtask`、version `0.1.0`；依赖沿用；锁文件使用 `package-lock.json`（npm） |
| `src/client/index.ts` | 改 | main 槽位组件改为 `team/TeamRoot.tsx`；保留 GitLab 同步调度与 sidebar 入口 |
| `src/client/views/WorkbenchRoot.tsx` | 改 | 新增用户栏（当前用户/在线状态/退出登录）与标签：待办提醒（首标签且为默认页）、团队台账、个人台账、同步、看板、归档、用户管理（仅系统管理员）；“我的台账”标签已移除 |
| `src/client/auth/tokenStore.ts` | 新增 | 唯一接触 Token 的文件 |
| `src/client/hostStorage.ts` | 新增 | 宿主存储路由客户端：`kv.json` 内存缓存与写队列、两库文件 `dbLoad`/`dbSave` |
| `src/client/userStorage.ts` | 新增 | 按 `userId` 隔离 `dsh-ccteamtask:*` 键与用户切换通知 |
| `src/client/api.ts` | 新增 | fetch 封装、`ApiRequestError`、401 清 Token、`verifyLogin` |
| `src/client/api-types.ts` | 新增 | `openapi-typescript` 生成的请求类型（响应 DTO 由服务端未声明 `response_model`，未生成） |
| `src/client/db.ts` | 重写 | 内存表 + 宿主文件持久化（按 `userId`）、`openUserDbs`/`closeUserDbs`、`db` facade（兼容个人台账视图）、`subscribeDbChange`、`nextTaskId`（统一 `T-YYYYMMDD-XXXXXXXX`）；个人库新增 `archive` 表与 `archivePersonalTasks`/`restorePersonalArchive`/`purgePersonalArchive`；团队任务类型 `TeamTaskDto.id/parentId` 为字符串；加载旧个人任务时缺失的 `history` 补空串（不主动写回），旧文件缺失 `archive` 按空数组兼容 |
| `src/client/taskHistory.ts` | 新增 | 个人任务历史信息：字段差异对比、精简文案（`YYYY-MM-DD HH:mm 修改 字段：旧→新`，空值显示「空」、超 12 字截断）、追加与解析；个人台账/待办提醒的个人任务修改统一经它记录，`history` 随 17 个持久化字段参与导入导出与个人 GitLab 同步 |
| `src/client/teamStore.ts` | 新增 | 同步、缓存写入、API 包装（含任务移动 `moveTeamTask`）、KV、`taskExt` |
| `src/client/team/TeamRoot.tsx` | 新增 | 启动门禁、登录、`GET /me` 校验、401/退出处理、离线降级、切换用户重挂载 |
| `src/client/team/perm.ts`、`teamStyles.ts` | 新增 | 前端按钮权限提示；团队视图样式（`--dsw-alias-*` token） |
| `src/client/team/useTeamTaskEdit.ts` | 新增 | 团队任务行内编辑与完成弹窗共用逻辑：字段校验、`PATCH /tasks/:id` + `base_rev`、409 冲突刷新缓存、完成弹窗提交；团队台账与待办提醒共用；`TeamEditableRow` 从 `teamRows.ts` 复用 |
| `src/client/team/teamRows.ts` | 新增 | 团队 DTO → 个人台账字段模型映射（`buildTeamRows`/`TeamEditableRow`），供团队台账、待办提醒、顶部提醒栏与台账助手复用 |
| `src/client/chat/teamActions.ts` | 新增 | 台账助手团队动作规划与执行：引用解析、字段/权限/防环/已完成校验、确认计划、按计划 `rev` 调用 `teamStore` API 并处理 409 与部分成功 |
| `src/client/team/views/` | 新增 | `LoginView`、`TeamLedgerView`（复刻个人台账页功能并映射团队 DTO）、`TaskDrawer`（新增抽屉复刻个人新增抽屉；编辑抽屉支持修改上级任务移动；含 `HistoryPanel`）、`AssignModal`、`ArchiveView`（合并团队与个人归档任务、任务来源列、恢复/历史/彻底删除）、`UsersAdminView` |
| `src/client/team/teamImport.ts` | 新增 | 团队导入分析器与逐行 `POST /tasks` 创建（父级先建、负责人匹配、权限行校验、失败返回已成功条数） |
| 其余原 `src/client/` 文件与 `views/` | 沿用 | 个人台账、看板、提醒、同步、台账助手等保持原有功能与交互；台账助手提示词允许使用宿主工具查询外部网页/GitHub，台账写入仍走确认动作块，审批交互通过可选 `uiSession` 桥接（见模块决策 `dsh-ccteamtask-0006`）；台账助手已扩展团队台账查询与任务操作（见模块决策 `dsh-ccteamtask-0010`）；`views/CompactHScroll.tsx` 为待办提醒、团队台账与个人台账共用的横向短滚动条容器 |

## 4. 本地存储与配置

- 前端全部持久化位于 `$DSH_HOME/storages/dsh-ccteamtask/`（未设置 `DSH_HOME` 时为 `~/.dsh/storages/dsh-ccteamtask/`），由 Host 半边 `index.js` 的 `POST /api/dsh-ccteamtask/storage` 读写 JSON 文件；浏览器 IndexedDB 与 localStorage 不再作为持久化介质。
- `kv.json`：认证信息 `dsh-ccteamtask:auth = {baseUrl, token}` 与身份快照 `dsh-ccteamtask:identity = {userId, name, role, baseUrl}` 由 `src/client/auth/tokenStore.ts` 唯一管理，不写入仓库配置文件。
- 个人台账键（列偏好、待办提醒分类配置（随 `table-prefs`）、筛选、自定义类型/标签、常用人名、类型排序、提醒打卡、GitLab 同步启用台账与按台账独立配置/状态、日志、聊天会话与快照缓存、对话区高度 `dsh-ccteamtask:chat-height`、帮助文档缓存 `dsh-ccteamtask:help-doc` 等）由 `src/client/userStorage.ts` 统一追加 `:u<userId>` 后缀，按当前登录用户隔离；未登录时使用保留命名空间 `u0`；不做线上同步。GitLab 同步键包括 `dsh-ccteamtask:gitlab-sync-ledgers`（启用台账，默认仅 `personal`）、个人台账 `dsh-ccteamtask:gitlab-sync` / `dsh-ccteamtask:gitlab-sync-state`、团队台账 `dsh-ccteamtask:gitlab-sync:team` / `dsh-ccteamtask:gitlab-sync-state:team`。台账助手快照缓存分个人键 `dsh-ccteamtask:chat-snapshot:<sessionId>` 与团队键 `dsh-ccteamtask:chat-snapshot-team:<sessionId>`，清理时同时移除两边。
- 两库 JSON 文件（均按 `userId` 隔离）：
  - `users/u<userId>/personal.json`：表 `tasks`（沿用个人版 `TaskRecord` 字段模型）、`sync`（个人台账 GitLab 同步基准）与 `archive`（`ArchivedPersonalTask { task, archivedAt, archiveBatch }`，本地归档任务，不参与 GitLab 同步）。
  - `users/u<userId>/team-cache.json`：表 `teamTasks`（只读缓存，主键为字符串任务 ID）、`kv`（`lastRev`、`taskCacheVersion`、`users`、`usersFetchedAt`、`me`）、`taskExt`（`teamTaskId/note/nextAction/personalStatus/updatedAt`，仅保留兼容既有文件、界面不再展示，永不上传；旧数字键不迁移不删除）。
- 任务内部 ID 规则：`T-YYYYMMDD-XXXXXXXX`，首字符 `A-Z`、后 7 位 `A-Z2-7`；个人台账新建/导入/聊天创建由 `nextTaskId` 在本地生成并与已有 ID 避让；`validateTask` 兼容历史个人格式 `T-YYYYMMDD-NNN`（不重编码，避免破坏本地引用与 GitLab 双向同步）。团队缓存版本升级时 `syncNow` 自动触发全量同步，替换旧数字 ID 缓存。
- 启动时 `hostStorage.ts` 先加载 `kv.json`；`openUserDbs` 加载当前用户两份文件到内存表，写操作按队列整库原子写入（临时文件 + rename）。切换用户时关闭旧内存库并加载新用户文件，不删除旧文件。
- **旧浏览器 IndexedDB/localStorage 数据不读取、不迁移、不删除**；旧版个人台账遗留库同样不访问。

## 5. 构建、类型生成与安装（已验证/待执行）

| 操作 | 命令 / 方式 | 目录 | 状态 |
|---|---|---|---|
| 安装依赖 | `npm install --legacy-peer-deps` | `dsh-ccteamtask/` | 已验证 |
| 构建插件 | `node build.mjs` → `lib/client.js`（构建产物提交） | `dsh-ccteamtask/` | 已验证（构建通过） |
| 生成 API 类型 | 后端启动后 `npx openapi-typescript http://localhost:8000/openapi.json -o src/client/api-types.ts`（或传入导出的 openapi.json 文件） | `dsh-ccteamtask/` | 已验证 |
| 打包清单校验 | `npm pack --dry-run`（当前 27 个文件，含 `docs/` 下 19 篇文档与决策记录，不含 `node_modules`） | `dsh-ccteamtask/` | 已验证 |
| 前端自动化单测 | 无测试框架配置 | — | 未配置 |
| 插件安装调试 | 按[部署与 npm 发布指南](deployment-guide.md)独立安装 | — | 待执行（本机 DSH profile 未被修改，本机未检测到 `dsh` 命令） |
| 界面手工验收 | 按[前端测试计划](test-plan.md)逐项验收 | DSH 宿主 | 未执行 |

验证方式：每次改动后执行 `node build.mjs`，并确认 `lib/client.js` 首行为 `window.__ModuleLoader__.load({ id: "dsh-ccteamtask", ...`；交付或发布前执行 `npm pack --dry-run` 核对包清单；涉及界面、交互、同步、离线、登录/401/409 等变更时，按[前端测试计划](test-plan.md)在 DSH 宿主手工验证并如实记录结果。当前没有前端自动化测试框架与单测。

## 6. 已实现的启动与同步行为

- **启动**：若 `auth` 与 `identity` 存在，先打开两库并渲染本地缓存（个人台账 + 团队缓存只读），同时异步 `GET /api/v1/me` 校验身份；校验成功记录 `me` 并执行同步（无 `lastRev` 全量，否则增量）；401 由 `api.ts` 清 `auth`/`identity`、关闭两库、打开本地 `u0` 库并回到未登录工作台；网络失败保留个人台账可用，团队台账只读并在顶部提示“服务不可用 · 团队数据只读（可能过期）”。无有效凭据时打开本地 `u0` 库并进入未登录工作台，默认展示待办提醒，不自动弹出登录框；点击顶部提醒栏统计行（今日待办数量所在行）或团队台账页的“登录”按钮才弹出登录框。
- **登录**：`LoginView` 使用 `verifyLogin`（Bearer + `credentials: 'omit'`，验证前不持久化）验证 `GET /me`，成功后保存 `auth`/`identity` 到 `kv.json`、加载 `users/u<userId>/` 两库文件、全量同步 `since=0`，并启动 30s 定时 + 窗口 focus 增量同步。
- **退出登录**：关闭两库连接（不清库）、清 `auth`/`identity`、打开本地 `u0` 库并回到未登录工作台（默认待办提醒，团队台账页显示登录提示）。
- **同步**：`GET /tasks?since=lastRev`；已删除墓碑从 `teamTasks` 移除，`kv.lastRev` 取 max 推进；团队台账“刷新”按钮调用 `syncNow(true)` 强制全量同步重建缓存；写操作成功后用响应 DTO 更新缓存，归档与彻底删除额外移除缓存中目标及其全部后代（`removeCachedSubtree`），恢复成功后执行 `fullSync()` 带回同批子任务；归档/删除任务不删 `taskExt`。
- **409 冲突**：抽屉保存（含先移动再修改）、指派弹窗、归档恢复与彻底删除遇到 `rev_conflict` 时用响应 `task` 刷新缓存与 `base_rev`，保留表单/选择草稿并提示重试，不自动合并。
- **个人归档**：个人台账批量删除与对话助手删除通过 `archivePersonalTasks` 移入 `archive` 表（同批共享 `archiveBatch`）；归档页按批次恢复（父任务仍归档时拒绝）或递归彻底删除；活跃视图仅读 `tasks`，归档不参与 GitLab 同步。
- **Token 安全**：输入框 `type=password`，提供显示/隐藏与“清除”（同时清理本地凭据）；Token 不进入 URL query、`console.log`、错误上报或 fetch query 参数。
- **权限提示**：`team/perm.ts` 仅按服务端同口径计算按钮显隐；真实权限以服务端 `permissions.py` 为准。
- **我的台账（已移除）**：原“我的台账”Tab 页与 `MyLedgerView` 已删除；`taskExt` 数据结构与既有本地数据保留（不迁移、不删除、永不上传），不再提供界面查看/编辑。
- **渲染安全**：不使用 `dangerouslySetInnerHTML`，依赖 React 默认转义。

## 7. 开发约束与易错点

- **Token 只走 `auth/tokenStore.ts`**：组件与业务代码不要直接读写 `kv.json` 中的 `dsh-ccteamtask:auth`；`api.ts` 统一加 Bearer 头、处理 401；不得把 Token 放入 URL query、`console.log`、错误上报或 `fetch` query 参数。
- **团队数据只走服务端 API**：团队写操作统一调用 `teamStore.ts` 的包装函数；`teamTasks` 是只读缓存，写成功后用响应 DTO 更新缓存并推进 `kv.lastRev`，不要在本地伪造或覆盖团队数据。
- **409 冲突处理**：遇到 `rev_conflict` 时用响应 `task` 刷新缓存与 `base_rev`，保留表单/选择草稿并提示重试，不自动合并。
- **用户数据隔离**：两库文件位于 `users/u<userId>/`；个人台账键统一经 `userStorage.ts` 追加 `:u<userId>` 后缀，禁止绕过它直接读写 `dsh-ccteamtask:*`（`auth/tokenStore.ts` 管理的 `dsh-ccteamtask:auth`/`identity` 除外）；切换用户时先关闭旧内存库再加载新用户文件并切换命名空间；`WorkbenchRoot` 以 `identity.userId` 为 `key` 重挂载。旧浏览器数据不得读取、迁移或删除。
- **宿主存储路由**：所有持久化必须经 `hostStorage.ts` 调用 `/api/dsh-ccteamtask/storage`；不要在客户端直接使用 `localStorage`/`indexedDB`，也不要绕过路由直接拼文件路径。
- **`taskExt` 永不上传**：“我的台账”Tab 已移除，`taskExt` 仅保留既有本地数据以兼容缓存文件，不清理、不上传；个人库数据同样不上传。
- **权限仅做按钮提示**：`team/perm.ts` 只按服务端同口径计算按钮显隐，真实授权以服务端 `ccteamtask/app/permissions.py` 为准，不要在前端把提示当安全边界。
- **台账助手团队动作**：动作块必须显式 `ledger:"team"`；团队负责人只走 `assign`、上级只走 `move`、`delete` 表示归档；确认前由 `chat/teamActions.ts` 校验，确认后经 `teamStore` API 执行，禁止直接改团队缓存；执行使用计划阶段 `rev` 作为 `base_rev`，409 刷新缓存并停止，不自动合并；多动作逐条执行并如实提示部分成功；未登录/离线禁止团队写操作；快照提示词只发必要字段与用户姓名，不得发送 Token 或用户敏感字段。
- **插件 id 与构建产物**：`dsh-ccteamtask` 在 `cordis.patch.yml`、`index.js`、`build.mjs`、`lib/client.js` 四处一致；槽位注册 id 为 `ccteamtask`。修改源码后必须重新执行 `node build.mjs` 并提交 `lib/client.js`。
- **渲染安全与文案**：不使用 `dangerouslySetInnerHTML`；界面文案走 i18n，中英文词典保持一致；`locale/*.json` 的 `meta.detail` 指向根目录 `docs/ccteamtask设计方案V1.5.md`，移动文档时需同步更新。
- **API 类型同步**：后端请求模型变化后，在后端运行状态下重新执行 `npx openapi-typescript http://localhost:8000/openapi.json -o src/client/api-types.ts`，不要手写共享类型。

## 8. 常见问题与设计约定

| 问题 | 说明 |
|---|---|
| 升级后旧个人台账数据为何看不到？ | 前端持久化已迁移到 `$DSH_HOME/storages/dsh-ccteamtask/`；旧浏览器 IndexedDB/localStorage 不读取、不删除、不迁移（设计方案 6.4、6.6、D03/D25/D27） |
| 团队服务不可用时能否使用个人台账？ | 可以。登录过一次后 `identity` 保存在 `kv.json`，离线可打开两库文件；个人台账可读写，团队台账只读并提示数据可能过期 |
| 修改时提示 409 是什么？ | 乐观锁冲突；用最新行刷新缓存，保留草稿供重提，v1 不自动合并 |
| 团队缓存能否本地直接改？ | 不能。`teamTasks` 只读，写操作必须通过服务端 API，成功后用响应更新缓存 |
| 团队任务归档后本地 `taskExt` 还在吗？ | 在。不物理删除；“我的台账”Tab 已移除，不再提供界面查看/清理，既有数据仅保留且永不上传 |
| 切换 Token 会看到上一用户数据吗？ | 不会。`users/u<userId>/` 两库文件与 `kv.json` 中 `dsh-ccteamtask:*:u<userId>` 键均按 `userId` 隔离；退出/401 停用旧命名空间，换用户加载另一组文件并以 `key={userId}` 重挂载工作台 |
| 存储目录可以改吗？ | 通过环境变量 `DSH_HOME` 指定 DSH 家目录即可；未设置时为 `~/.dsh`，插件目录固定为 `storages/dsh-ccteamtask/` |
| 升级后之前的列偏好/同步配置在哪？ | 位于 `$DSH_HOME/storages/dsh-ccteamtask/kv.json` 的 `dsh-ccteamtask:*:u<userId>` 键；旧浏览器 localStorage 数据不再读取 |
| 团队台账与个人台账的列/筛选/编辑关系？ | 团队台账复刻个人台账页功能：18 列映射团队 DTO，共用 `useTablePrefs` 列偏好/页面设置与筛选/编辑组件；筛选使用独立键 `dsh-ccteamtask:team-filter`。团队工时为服务端存储值，负责人只读经指派变更，上级任务在编辑抽屉通过 `/move` 移动，勾选批量操作为批量归档（软删除），详见模块决策 `dsh-ccteamtask-0001` |
| 团队任务如何修改上级或移动？ | 在团队任务编辑抽屉中修改“上级任务”并保存：选择新上级后自动按新上级同步任务类型并重算任务 ID 输入框建议值（选根保留当前类型按根规则重算，仍可手动修改）；若上级变化先调用 `moveTeamTask`（`POST /api/v1/tasks/:id/move`，`parent_id=null` 为根）再以新 `base_rev` 调用 PATCH 保存其余字段；候选项排除自身与后代并按 `canCreateChildHint` 过滤，根选项仅在 `canCreateRootHint` 或当前已是根任务时显示；移动不自动改任务 ID、不级联子任务 ID，权限/防环/已归档校验与审计均由服务端完成 |
| 团队任务类型如何管理？ | 后端全局元数据表 `task_types`，`GET /api/v1/task-types` 同步到团队 `kv.taskTypes`；团队台账“页面设置”（分类卡片布局：显示设置/列设置/任务类型）支持类型显示排序与新增、行内编辑、删除（仅 `system_admin`/`task_admin`，`task_owner` 只读）；修改编码被未归档任务引用/重复或删除仍被引用返回 409 提示引用数；团队新增任务抽屉只从全局列表选择，不提供类型管理；个人台账本地类型目录独立不变 |
| 台账助手能否操作团队台账？ | 可以。同一助手支持查询/统计团队台账并确认执行创建、字段修改、批量修改、指派负责人、移动上级、归档（软删除）；团队动作带 `ledger:"team"`，确认后经 `teamStore` 服务端 API 执行并受权限/409 校验；需登录且在线，离线只读；恢复/彻底删除、任务类型与用户管理不在助手范围；详见模块决策 `dsh-ccteamtask-0010` |
| 待办提醒的数据范围与任务来源？ | 待办提醒同时读取个人库 `db.tasks` 与团队缓存 `getTeamDb().teamTasks`（经 `TeamLedgerView` 导出的 `buildTeamRows` 映射并关联用户目录显示负责人名），按同一叶子/时间口径聚合；四个分类表新增首列“任务来源”（默认显示，复用提醒页 `reminder.*` 列偏好与页面设置），团队任务使用品牌色徽标、个人任务使用中性色徽标；未登录或团队缓存为空时仅展示个人任务 |
| 待办提醒中团队任务如何编辑？ | 复刻团队台账页：团队行复用 `useTeamTaskEdit`（行内编辑校验、`PATCH /tasks/:id` + `base_rev`、409 冲突刷新缓存并提示、状态改“已完成”弹窗补填实际完成与工时）与团队 `TaskDrawer`（任务名称旁 “＋/✎” 新增子任务或编辑，保留历史/指派/归档入口）；权限由 `team/perm.ts` 提示（`canModifyHint`/`canCreateChildHint`），无权限或离线只读并显示离线只读提示，离线时新增子任务按钮禁用；写操作仍统一走服务端 API，不在本地改写团队缓存 |
| 待办提醒分类如何配置？ | 提醒页工具栏独立“分类设置”打开 `ReminderCategoryModal`：内置四分类可改名/显隐/上移下移/恢复默认（不可删除，规则固定）；自定义分类复用 `FilterPanel` 高级筛选条件，仅命中个人与团队叶子任务且可重复命中；弹窗内为草稿式编辑，保存后写入按用户隔离的 `dsh-ccteamtask:table-prefs:u<userId>`（`reminderCategories` 字段，经 `sanitizeReminderCategories` 兜底），仅本地生效、不参与同步、不改后端 |
| 顶部统计与提醒如何配置？ | 待办提醒页“页面设置”内的“顶部统计与提醒”区（`TopBarSettingsSection`）：统计项 16 项多选并合并个人/团队叶子任务（含按实际完成日期汇总的周期工时合计），已选统计项与提醒头/按钮均支持 ↑ ↓ 调整显示顺序；提醒头标题 ≤10 字、每组可配多个按钮（待办/完成文字、日/周/月/季度/年度重置周期），支持增删与恢复默认；草稿保存后写入 `useTablePrefs.topBarConfig`（`dsh-ccteamtask:table-prefs:u<userId>`），勾选状态写入 `dsh-ccteamtask:reminder-checks:u<userId>` v2 结构并兼容旧版日/周状态；仅本地生效、不参与同步、不改后端 |
| 个人台账历史信息如何记录与展示？ | `TaskRecord.history` 为多行文本，由 `taskHistory.ts` 统一生成：行内编辑、完成补填弹窗、抽屉保存、删除标签联动、对话助手确认修改成功后按字段变更追加一条 `YYYY-MM-DD HH:mm 修改 字段：旧→新；…`（仅列实际变更，空值显示「空」，文本超 12 字截断）；新建不记录；个人台账最右只读列「历史信息」显示最新一条、悬停看全部，编辑抽屉底部展示完整列表（最新在前）；`history` 纳入 `FIELD_ORDER` 随导入导出与个人 GitLab 同步传输，团队台账/待办提醒列不变；旧文件缺少 `history` 按空串兼容；修改不自动更新 `lastUpdated` |
| 团队导入导出如何工作？ | 经用户确认纳入：导出按当前搜索/筛选命中范围生成本地缓存行 CSV/JSON；导入经 `ImportDialog` 注入团队分析器，预览表格按批内父子关系树状展示并支持全部折叠/展开（折叠态勾选父任务自动勾选其下所有子任务），支持在预览步骤勾选部分行（展开态子行自动带选批内上级、取消上级联动取消后代、批内非法上级/环传播为无效），确认时仅对所选子集重新校验并逐行调用 `POST /tasks`，父级先建、负责人按用户目录匹配，受角色与权限限制，失败时提示已成功条数 |

## 9. 参考资料

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)
- [`design-overview.md`](design-overview.md)
- [`architecture.md`](architecture.md)
- [`security.md`](security.md)
- [`functional-requirements.md`](functional-requirements.md)
- [`../../docs/ai/coding-standards.md`](../../docs/ai/coding-standards.md)
- [`../../docs/ai/security-standards.md`](../../docs/ai/security-standards.md)
- [`test-plan.md`](test-plan.md)
- [`deployment-guide.md`](deployment-guide.md)

## 10. 变更记录

| 日期 | 变更内容 |
|---|---|
| 2026-12-22 | 初始创建：按模块拆分自原通用开发指南，整理前端开发环境与规划构建方式（代码尚未实现） |
| 2026-12-22 | M0、M4–M6 实现后同步：记录实现现状、实际结构、两库模型、已验证构建命令、启动/同步/冲突行为与未执行的界面验收 |
| 2026-12-22 | 完善：补充打包清单校验、验证方式、开发约束与易错点，并同步部署指南链接 |
| 2026-12-22 | 文档清理：移除外部项目引用，统一为独立插件说明 |
| 2026-12-22 | 补充架构、安全与功能需求文档，并同步参考资料索引 |
| 2026-12-23 | 团队台账复刻个人台账页全部功能（18 列映射、行内编辑、筛选、列偏好/页面设置、批量归档、导入导出与日志）；记录模块决策 `dsh-ccteamtask-0001` 并更新常见问题与结构说明 |
| 2026-12-23 | 团队任务类型改为后端全局元数据（`task_types` + `/api/v1/task-types`），团队页面设置支持增删类型，新增任务抽屉移除类型管理并改用全局类型列表；更新 API 类型、常见问题与测试计划 |
| 2026-12-23 | 团队页面设置接入全局任务类型编辑（PATCH）并调整布局为分类卡片（显示设置/列设置/任务类型），类型行内编辑、行号与编码徽标、显示排序箭头、编辑/删除操作；修改编码后同步本地显示排序 |
| 2026-12-24 | 待办提醒聚合团队台账与个人台账的叶子任务，四个分类表新增首列“任务来源”徽标区分来源；团队任务在提醒页复刻团队台账编辑（行内编辑、完成弹窗、团队任务抽屉、权限与离线只读提示），个人任务保持原有行内编辑、排序、列设置与页面设置 |
| 2026-12-24 | 待办提醒分类支持按用户本地配置：新增 `reminderCategories.ts` 与 `ReminderCategoryModal.tsx`，内置分类可改名/显隐/排序/恢复默认，自定义分类复用高级筛选条件命中双台账叶子任务并可重复命中；配置随 `useTablePrefs` 的 `reminderCategories` 持久化，提醒页工具栏新增独立“分类设置”入口 |
| 2026-12-24 | 顶部统计与提醒可配置：新增 `reminderBarConfig.ts` 与 `TopBarSettingsSection.tsx`，统计项 16 项多选并合并个人/团队叶子任务（含周期工时合计）；提醒头 ≤10 字、每组多按钮可配待办/完成文字与日/周/月/季度/年度重置周期，支持增删与恢复默认；配置随 `useTablePrefs.topBarConfig` 持久化，入口并入待办提醒页“页面设置” |
| 2026-12-24 | 待办提醒页面设置“顶部统计与提醒”区改为紧凑单页布局：统计项 16 项改为 4 列紧凑网格；提醒头改为单列折叠列表（默认折叠、显示按钮数量徽标、点击 ▸ 展开编辑按钮与新增按钮）；恢复默认/保存顶部栏配置移至配置区标题栏右侧，校验错误显示在标题栏下方；不改变 `topBarConfig` 数据结构与保存逻辑 |
| 2026-12-24 | 个人台账、团队台账与待办提醒表头排序扩展：`compute.ts` 新增 `compareByTaskSort`（空值最后、相同值由视图按类型顺序→任务ID 兜底）；三视图“任务ID、负责人、计划完成、实际完成、延期、工时”列头统一显示排序按钮，点击在升序/降序/取消间切换（同时只生效一个字段），待办提醒各分类默认计划完成升序且状态独立；中英文 `sort.cycleField` 按列名提示 |
| 2026-12-24 | GitLab 同步支持按台账独立配置：同步页新增同步台账多选（个人台账/团队台账，默认仅个人台账），每个台账独立的连接/文件路径/范围/自动同步周期/状态与结果；个人台账保留拉取、三向合并、历史与清理；团队台账仅单向推送备份（`sync.ts` 新增 `getTeamLedgerSyncSnapshot` / `mapTeamTasksToRecords` / `pushTeamBackup`，映射任务记录格式写入默认 `data/ccteamtask-team.json`，未登录或缓存为空跳过），自动调度按已启用台账逐个执行 |
| 2026-12-24 | 个人台账任务新增持久化字段 `history`（历史信息）：新增 `taskHistory.ts` 统一生成精简修改记录（`时间 修改 字段：旧→新`）；接入行内编辑、完成弹窗、抽屉保存、删除标签联动与对话助手修改；个人台账新增只读「历史信息」列（显示最新一条、悬停看全部）与抽屉完整历史区；`history` 纳入导入导出与个人 GitLab 同步，旧文件缺失按空串兼容；团队台账与待办提醒列不变 |
| 2026-12-24 | 统一任务内部 ID：`nextTaskId` 改为 `T-YYYYMMDD-XXXXXXXX`（`crypto.getRandomValues`，避让已有 ID），导入自动生成复用；`validateTask` 接受新格式与个人历史 `T-YYYYMMDD-NNN`；团队任务 DTO/缓存/API 全链路改字符串 ID，新增 `kv.taskCacheVersion=2` 触发旧缓存全量刷新，`api-types.ts` 同步字符串 `task_id`/`parent_id` |
| 2026-12-24 | 备份恢复页交互修复：补全危险按钮悬停样式避免恢复按钮悬停“消失”；快照详情“恢复模式”移除 `.tl-field` 错位样式并约束单选按钮宽度；页面挂载时始终发起真实请求并以结果维护可达状态，不再被过期 `online` 标记阻断，刷新按钮仅在加载中禁用 |
| 2026-12-24 | 归档页支持双台账与彻底删除：`db.ts` 新增 `archive` 表与归档/恢复/彻底删除操作，个人台账与对话助手删除改为移入归档；`teamStore.purgeTeamTask` 调用 `DELETE /api/v1/archive/:id`；`ArchiveView` 合并团队/个人归档、新增“任务来源”列与恢复/历史/彻底删除，离线仅个人归档可用；`api-types.ts` 重新生成；中英文删除提示文案同步更新 |
| 2026-12-24 | 整库恢复后团队台账刷新修复：`teamStore.fullSync` 将 `lastRev` 设为服务端 `rev`，`incrementalSync` 检测到服务端 `rev` 回退时改为全量同步；`BackupAdminView` 整库恢复成功后立即执行 `syncNow(true)` |
| 2026-12-24 | 备份恢复页支持离线上传：`api.ts` 新增 `api.upload`（`FormData` 的 `file` 字段上传）；`BackupAdminView` 数据库区新增“上传备份文件”调用 `POST /api/v1/admin/backups/upload` 并刷新列表；`gitlabMigration.readOfflineMigrationSnapshot` 解析本地快照 JSON，`BackupAdminView` 新增“选择离线快照文件”复用快照详情/校验预览/恢复，操作记录触发方式新增“离线上传” |
| 2026-12-29 | 新增“帮助与反馈”标签页（始终最后）：`HelpFeedbackView`/`HelpPanel`/`FeedbackPanel`；帮助为单个全局 Markdown 文档（`MarkdownText` 渲染，系统管理员上传 `.md` 到编辑区预览后保存或手工编辑）；反馈支持提交、分页、关键字/提出人/日期/状态检索、作者行内编辑、系统管理员关闭/重新打开/删除；`WorkbenchRoot` 接线与 `teamStyles` 样式补充，`api-types.ts` 重新生成 |
| 2026-12-25 | 团队任务移动：`teamStore` 新增 `moveTeamTask`（`POST /api/v1/tasks/:id/move`）；`TaskDrawer` 编辑模式上级任务改为可选（排除自身/后代与无权限上级，当前上级保留，根选项按可建根或当前为根显示），保存时若上级变化先移动再 PATCH 其余字段，不自动改任务 ID；`api-types.ts` 由 OpenAPI 重新生成（新增 `TaskMoveBody` 与 `/move`）；任务历史 `parent_id` 显示为「上级任务」 |
| 2026-12-25 | 编辑抽屉切换上级自动同步：`TaskDrawer` 编辑模式上级下拉变更时，按所选新上级的 `taskType` 同步任务类型，并用 `suggestTeamTaskId(新类型, 新上级ID, tasks, 当前任务ID)` 重算任务 ID 输入框建议值；选择“无（根任务）”时保留当前任务类型并按根任务规则重算任务 ID；仅更新表单草稿，仍可手动修改后保存 |
| 2026-12-25 | 编辑抽屉保存结果处理：`TaskDrawer` 编辑模式保存修改成功后调用 `onClose()` 关闭抽屉；保存失败（校验/权限/父任务异常/409 冲突/服务不可用）不关闭抽屉并展示错误或冲突提示，保留草稿 |
| 2026-12-28 | 台账助手扩展团队台账：动作块支持 `ledger` 字段与团队 `assign`/`move`；新增 `chat/teamActions.ts`（规划/校验/逐条执行、计划 `rev`、409 刷新停止、部分成功）；快照缓存分个人/团队键并支持 `summaryOnly` 意图裁剪；提取 `team/teamRows.ts`；面板确认弹窗显示台账来源/归档后代/指派移动变化；更新隐私提示、设计文档例外说明与模块决策 `dsh-ccteamtask-0010` |
| 2026-12-29 | 修复台账助手发送消息立即弹出历史确认弹窗：`LedgerChatPanel` 在 `send()` 调用 `prompt` 前记录当前会话最后一个 `turn/end` 的 `seq` 作为 `handledTurnRef` 基线，轮次解析只处理 `seq` 大于基线的轮次，避免恢复历史会话后把历史动作块当成本次结果弹出 |
| 2026-12-24 | 备份恢复页布局与反馈优化：`BackupAdminView` 改为“1. 数据库备份与恢复”“2. GitLab 数据迁移备份/恢复”两场景卡片，共用操作记录移至两场景之后；备份列表、操作记录、GitLab 历史备份使用固定表格布局百分比列宽与 `tm-list-scroll` 限高滚动（表头吸顶）；顶部工具栏与反馈区固定，操作结果使用 `tm-alert` 醒目提示条（成功淡绿、错误红、预览中性）且跨场景可见；页面挂载时按本地已保存的完整 GitLab 配置自动静默刷新一次历史备份（`useEffect` 仅执行一次，配置不完整静默跳过） |
| 2026-12-24 | 个人台账助手迭代：修复模型无法选择（`index.ts` 新增 `modelDirectories` 注入桥接与就绪订阅，`LedgerChatPanel` 在服务就绪/会话恢复后补绑模型目录）；新增 `views/ModelMenu.tsx` 对齐 DSH 原生模型菜单（根菜单、提供方分组、搜索、推理等级、刷新/加载/失败重试、选中态与失败提示），扩展 `chat/model.ts` 搜索/分组/推理档位投影；`LedgerChatPanel.tsx` 改为原生对话框风格（圆角输入卡片、附件/语音/模型/圆形发送停止按钮、自适应输入框、用户气泡、`MarkdownText.tsx` 安全 Markdown 渲染、原生审批卡片与技能菜单），`styles.ts` 与中英文词典同步更新 |
| 2026-12-24 | 个人台账助手提示词与快照裁剪：`chat/context.ts` 取消默认全量明细与每 6 轮全量重发，改为全量摘要（新增今天/本周/下周计划完成口径）+ 按意图选择相关任务详细行（≤3000 字符/20 行）或核心字段清单（≤3500 字符/60 行）+ 统计类条件匹配摘要 + 模糊问题最近更新 8 行；增量仅发送新任务核心行、变化字段 `chg` 与删除任务ID（≤2000 字符）；截断时提示匹配/总数并约束批量操作先缩小范围；快照缓存升级 `v2`（见 `dsh-ccteamtask-0009`） |
| 2026-12-24 | 团队/个人台账勾选父任务时级联勾选/取消全部后代（团队台账跳过不可勾选与筛选禁用行）；`index.js` 宿主启动确保 `~/.dsh/ccteamtask` 目录存在修复助手会话落入“未分组”，`chat.workspaceTitle` 改为“团队台账”并在复用工作区时校正标题；待办提醒工具栏口径提示语靠左且`views/CompactHScroll.tsx` 统一封装隐藏原生横向滚动条与右下角短滚动条（内容超出时显示、可拖动/点击定位），待办提醒各分类、团队台账与个人台账共用（台账模式保留纵向滚动条并移除表格容器多余的 240px 占位宽度）；`UsersAdminView` 改为卡片布局（创建用户/用户列表/用户管理审计、语义徽标、单行紧凑操作列、`tm-actions-grid`）；团队台账刷新反馈移至刷新按钮后就近显示并精简为“已同步” |
| 2026-12-30 | 修复团队台账归档彻底删除问题：`teamStore` 新增 `removeCachedSubtree`，归档/彻底删除成功后移除缓存中目标及其全部后代，恢复成功后执行 `fullSync()` 带回同批子任务；`TeamLedgerView` 刷新按钮改为 `syncNow(true)` 强制全量同步 |
| 2026-12-24 | 待办提醒工具栏提示语前新增“团队 / 本人”单选筛选按钮：`ownerScope`（默认 `team`）状态提升至 `WorkbenchRoot`，团队=负责人为所有人（不过滤），本人=负责人等于当前登录用户 `identity.name`（未登录为空）；`ReminderView` 按筛选后的叶子任务渲染内置与自定义分类，`ReminderBar` 加载团队用户目录并同步按同一范围计算顶部统计；中英文词典新增 `reminder.filter.team` / `reminder.filter.personal` |
| 2026-12-30 | 帮助文档本地缓存：新增 `team/helpCache.ts`（缓存解析校验、按用户键 `dsh-ccteamtask:help-doc` 读写/清除、新旧文档差异判断）；`HelpPanel` 打开时先展示本地缓存，在线时调用 `GET /api/v1/help` 比较更新时间/标题/正文/更新人，有变化才刷新缓存与展示，离线或请求失败展示上次缓存并提示；系统管理员保存成功后同步更新缓存 |
| 2026-12-30 | 台账助手对话区支持拖拽调整高度：`LedgerChatPanel` 展开态顶部新增拖拽条，支持鼠标/触摸指针拖拽实时调整高度，聚焦拖拽条后按 ↑/↓ 键每次调整 24px；高度钳制在 160px 至“主容器高度 - 160px”，按用户保存到 `dsh-ccteamtask:chat-height`；折叠态隐藏拖拽条并保持原高度，`styles.ts` 用 `--tl-chat-height` 自定义属性与 `max-height: calc(100% - 120px)` 兜底，中英文词典新增 `chat.resize` |
