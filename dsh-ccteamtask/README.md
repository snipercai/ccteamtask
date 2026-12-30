# dsh-ccteamtask

DeepSeek Harness 客户端插件「团队任务台账」（npm 包名 `dsh-ccteamtask`）：通过原生槽位注册左侧栏入口与主面板，提供个人任务台账与团队协作视图、认证与增量同步。前端全部持久化存于 `$DSH_HOME/storages/dsh-ccteamtask/`，团队数据以 `ccteamtask` 服务端 API 为唯一权威。

**当前状态（2026-12-30）**：已完成 M0、M4–M6 与帮助/反馈功能源码实现与构建（含帮助文档按用户本地缓存与打开帮助页时在线检查更新），`node build.mjs` 构建通过并产出 `lib/client.js`，`npm pack --dry-run` 打包清单校验通过。**DSH 宿主内界面手工验收尚未执行**；前端无自动化测试；npm 发布与 DSH 安装/卸载尚未执行（本机未检测到 `dsh` 命令）。

## 技术栈

- TypeScript + React 18，esbuild 打包为单 chunk
- DeepSeek Harness 插件体系（cordis 上下文、`ctx.slots`、`__ModuleLoader__`）
- Zustand 5、TanStack Table/Virtual、ECharts 5、xlsx 0.18；宿主文件存储（`$DSH_HOME/storages/dsh-ccteamtask/`）
- npm 管理依赖（`package-lock.json`）；团队功能依赖独立后端模块 [`../ccteamtask/`](../ccteamtask/README.md)（Python + FastAPI + SQLite）

## 环境要求

- DeepSeek Harness 宿主，`peerDependencies` 要求 `@deepseek-ai/dsh >= 0.2.2-rc.5`
- Node.js / npm：本次验证 v24.13.0 / 11.11.0（`esbuild` 0.24.x 要求 Node.js >= 18）
- 后端服务 `ccteamtask`：团队功能必需，需已启动并可访问；仅使用个人台账时可离线使用，但首次需登录获取 `userId`
- 浏览器：支持 `fetch` 与宿主存储路由；生产环境应通过 HTTPS 访问
- 存储目录：`$DSH_HOME/storages/dsh-ccteamtask/`（未设置 `DSH_HOME` 时为 `~/.dsh/storages/dsh-ccteamtask/`），由宿主路由自动创建

## 安装

任选一种方式安装（以下 DSH 安装命令未在本项目实际执行，以所用 DSH 版本为准）：

1. **插件市场**：在 Harness 的 **Plugins → Discover** 中搜索 `dsh-ccteamtask` 并点击安装（需已配置包含该包的索引源）。
2. **npm 命令行**：执行 `dsh plugin add dsh-ccteamtask`；指定 profile 时执行 `dsh plugin --profile <profile-name> add dsh-ccteamtask`。
3. **本地目录**：在 `dsh-ccteamtask/` 目录执行 `npm install --legacy-peer-deps`、`node build.mjs` 后，执行 `dsh plugin add .`。
4. **离线 tarball**：执行 `node build.mjs && npm pack` 生成 `dsh-ccteamtask-<version>.tgz`，再执行 `dsh plugin add ./dsh-ccteamtask-<version>.tgz`。

团队版作为独立 DSH 插件安装，不依赖其他任务台账插件；浏览器旧版个人台账遗留库与旧 localStorage 数据不读取、不迁移、不删除。完整安装、卸载、升级与 npm 发布步骤见 [docs/deployment-guide.md](docs/deployment-guide.md)。

## 功能

### 团队协作

- **登录与身份**：首次打开默认展示待办提醒（本地数据使用 `u0` 命名空间），不自动弹出登录框；点击顶部提醒栏统计行（今日待办数量所在行）或团队台账页的“登录”按钮才弹出登录框。Access Token 登录（输入框 `type=password`，提供显示/隐藏与清除），`GET /me` 校验身份；Token 与身份快照由 `auth/tokenStore.ts` 统一管理；401 自动清理凭据并回到未登录工作台。
- **顶部统计与提醒**：可在待办提醒页“页面设置”的“顶部统计与提醒”区按当前用户本地配置；统计项 16 项多选（双台账叶子任务口径，含按实际完成日期汇总的周期工时合计），支持 ↑ ↓ 调整显示顺序；提醒头标题 ≤10 字，每组可配置多个提示按钮（待办/完成文字、日/周/月/季度/年度重置周期），支持增删、排序与恢复默认；配置区为紧凑单页布局（统计项 4 列网格、提醒头默认折叠点击 ▸ 展开按钮、恢复默认/保存按钮置于配置区标题栏右侧）；配置随 `table-prefs` 按 `userId` 隔离持久化，勾选状态按周期自动重置并兼容旧版日/周状态；顶部统计跟随待办提醒页“团队 / 本人”筛选范围同步变化。
- **团队台账**：复刻个人台账页全部功能：18 列映射团队字段、树形虚拟表格、列宽/显隐/冻结列/页面设置（分类卡片布局：显示设置/列设置/任务类型；全局任务类型支持新增、编辑、删除与显示排序，仅 `system_admin`/`task_admin` 可增删改，删除被未归档任务引用时服务端 409 阻止）、搜索、高级筛选（独立持久化键）、计划完成与类型排序、行内编辑（走 `PATCH /tasks/:id` + `base_rev`，409 刷新提示）、状态改“已完成”补填弹窗、任务标签多选、任务抽屉（详情/历史/指派/归档；新增抽屉复刻个人抽屉但从全局类型下拉选择且无类型管理）、勾选批量归档（勾选父任务自动勾选其下全部可勾选后代，取消同理）、导入导出与日志查看；“刷新”成功/失败反馈就近显示在刷新按钮之后（文案精简为“已同步”）；表格横向滚动与待办提醒一致：隐藏全宽原生滚动条，仅在内容超出时于右下角显示短滚动条；离线只读，负责人只读经指派变更，服务端为权限唯一权威；导入逐行调用 `POST /tasks`（父级先建、负责人按目录匹配、受权限限制），导出按命中范围生成本地缓存行 CSV/JSON。
- **任务抽屉与历史**：编辑白名单业务字段；编辑模式下上级任务可在有权限时改为其他上级或根任务（选择新上级后自动同步任务类型并重算任务 ID 输入框建议值，选根保留当前类型按根规则重算；保存时先调用 `/move` 再 PATCH，不自动改任务 ID、不级联子任务 ID）；负责人只读，需通过“指派”弹窗变更；历史页签按字段级前后对比展示操作人、时间与变更值（上级变更显示字段「上级任务」）。
- **任务移动**：`POST /api/v1/tasks/:id/move`（`{base_rev, parent_id}`，`parent_id=null` 移到根）在服务端校验任务修改权限、新上级可建子任务/可建根权限、防环（自身/后代）、上级未归档与乐观锁，成功写 `update` 审计 `{"parent_id":[旧,新]}`；前端编辑抽屉上级选项排除自身/后代及无权限上级，失败显示服务端错误，409 刷新缓存并保留草稿。
- **指派**：下拉来源 `GET /users?assignable=true`，提交 `/assign`；遇到 `rev_conflict` 时用最新行刷新缓存并保留草稿供重提。
- **归档与恢复**：归档视图展示已删除任务、历史与恢复入口；恢复调用 `/restore` 并处理父任务仍归档（409 `parent_deleted`）等错误。
- **用户管理**：仅 `system_admin` 可见；支持创建用户、修改姓名/角色/状态、禁用/删除用户、Token 重置/禁用/启用/删除与用户审计；新建/重置 Token 仅一次性弹窗展示明文；页面采用与备份恢复页一致的“创建用户”“用户列表”“用户管理审计”卡片布局，角色/状态/Token 状态使用语义徽标，操作按钮单行紧凑排列，审计表限高滚动。
- **备份恢复与 GitLab 数据迁移**：仅 `system_admin` 可见；页面按“1. 数据库备份与恢复”“2. GitLab 数据迁移备份/恢复”两场景分区，共用的备份与恢复操作记录置于两场景之后，列表按页面宽度自适应并限高滚动，操作结果在顶部固定反馈区以淡绿（成功）/红色（错误）提示条醒目展示；数据库场景提供手工备份/恢复、“上传备份文件”（本地 `.db` 经服务端校验后保存为 `upload-*.db` 并进入列表）及恢复后团队缓存立即全量刷新；GitLab 迁移场景支持配置/测试连接/备份到 GitLab/历史提交恢复，进入页面按本地已保存的完整配置自动刷新历史备份（无需手工点击“刷新历史”），并支持“选择离线快照文件”读取本地快照 JSON（裸快照或导出接口响应）直接校验预览与恢复，无需连接 GitLab；恢复后刷新备份列表、操作记录与团队缓存。
- **待办提醒**：聚合团队台账与个人台账的叶子任务，分类可在工具栏独立“分类设置”弹窗按当前用户本地配置（内置四分类可改名/显隐/排序/恢复默认且不可删除；自定义分类复用高级筛选条件，仅命中双台账叶子任务并可重复命中；配置随 `table-prefs` 按 `userId` 隔离持久化）；四个分类表（本周待完成/下周待完成/已延期未完成/本周已完成）首列“任务来源”以徽标区分团队台账与个人台账；工具栏统计口径提示语前提供“团队 / 本人”单选筛选（默认团队=负责人为所有人，本人=负责人为当前登录用户），提示语靠左显示；各分类表格隐藏全宽滚动条，仅在内容超出时于分区右下角显示短滚动条；团队任务复用团队台账编辑能力（在线且有权限时行内编辑、完成弹窗、团队任务抽屉新增子任务/编辑，写操作经 `PATCH /tasks/:id` + `base_rev` 并处理 409，无权限或离线只读），个人任务保持原有行内编辑、排序、列设置与页面设置。
- **离线与同步**：登录后全量同步 `since=0`，之后每 30s 与窗口 `focus` 增量同步；团队服务不可用时个人台账可读写、团队台账只读并提示数据可能过期。
- **帮助与反馈**：工作台最后一个标签页，含“帮助”“反馈”子页；帮助为单个全局 Markdown 文档（`MarkdownText` 安全渲染，系统管理员可上传 `.md` 到编辑区预览后保存或手工编辑，其他用户只读），按登录用户本地缓存到 `kv.json` 键 `dsh-ccteamtask:help-doc:u<userId>`：每次进入帮助子页先展示缓存，在线时调用 `GET /api/v1/help` 比较更新时间/标题/正文/更新人，有变化才刷新缓存与展示，离线或请求失败展示上次缓存并提示（无缓存时显示提示），保存成功后同步更新缓存；反馈支持提交标题/正文、分页查看全部留言、按关键字/提出人/日期/状态检索、作者行内修改自己的留言，系统管理员可关闭/重新打开/删除（删除二次确认）；离线时禁用写操作。

### 保留的个人台账

- **个人台账**：提供 18 列树形台账并新增只读「历史信息」列（第 19 列）、行内编辑、筛选、排序、页面设置、列偏好、待办提醒、顶部提醒栏、看板、导入导出与 GitLab 同步等个人功能；表格横向滚动与待办提醒一致（右下角短滚动条）；勾选父任务自动勾选其下全部后代任务，取消同理；任务持久化 `history` 字段记录精简修改历史（`时间 修改 字段：旧→新`，空值显示「空」、文本超 12 字截断），覆盖行内编辑、完成弹窗、抽屉保存、删除标签联动与对话助手修改，编辑抽屉底部展示完整历史列表，随导入导出与个人 GitLab 同步传输；任务类型支持新增与修改名称（可覆盖预置名称），GitLab 同步文件会携带 `taskTypes` 并在拉取/回滚时恢复类型名称；GitLab 同步页支持选择同步的台账种类（个人台账/团队台账，可多选，默认仅个人台账），每个台账的连接、文件路径、范围与自动周期独立配置，团队台账仅支持单向推送备份到独立文件；个人数据源使用独立命名的本地个人库，旧版个人台账遗留库不访问。
- **台账助手（原对话助手）**：底部常驻可折叠对话区（展开态顶部可拖拽调整高度，支持指针拖动与 ↑/↓ 方向键，按用户保存到 `dsh-ccteamtask:chat-height`），样式与交互对齐 DSH 原生对话框（圆角输入卡片、用户气泡、助手 Markdown 渲染、原生审批卡片与技能菜单）；通过注入桥接订阅宿主 `modelDirectories` 服务提供原生模型选择器（提供方分组、模型搜索、推理等级、刷新与失败重试）；提示词采用全量摘要常驻与按需裁剪明细（相关任务/核心字段清单/条件匹配摘要/最近更新兜底，会话增量仅发送新任务与变化字段），不默认提交全量台账明细；支持双台账：个人台账确认后写入本地个人库，团队台账可查询并确认执行创建/字段修改/批量修改/指派负责人/移动上级/归档（软删除），团队写操作需登录且在线、确认后经 `teamStore` 服务端 API 执行并受权限与 409 校验；未登录不读取/发送团队缓存，离线团队只读；恢复/彻底删除、任务类型与用户管理不在助手范围；复用 DSH 宿主会话、模型、附件与宿主工具能力（可调用 `web_search`/`web_fetch`/`pwsh` 等查询外部网页、GitHub 等信息，需授权时在对话区显示审批条）；会话存储在名为“团队台账”的宿主工作区（`~/.dsh/ccteamtask`，宿主启动时确保目录存在），不使用“未分组”；禁止工具直接修改台账。
- **数据隔离**：个人库 `users/u<userId>/personal.json`、团队缓存库 `users/u<userId>/team-cache.json` 与 `kv.json` 中个人台账键 `dsh-ccteamtask:*:u<userId>` 均按 `userId` 隔离；未登录时个人台账使用保留命名空间 `u0`；个人数据与历史本地 `taskExt` 永不上传；`teamTasks` 只读，团队写操作必须经过服务端 API。

## 技术要点

- 侧栏 `sidebar.panellist` 与主面板 `main` 通过 `ctx.slots.inject()` 注册，`main` 槽位组件为 `team/TeamRoot.tsx`；保留原 GitLab 同步调度与宿主可选能力（locale、会话、附件、语音、模型目录等）注入。
- 客户端为单 chunk `window.__ModuleLoader__.load({ id: "dsh-ccteamtask", factory })`，React/cordis/`@deepseek-ai/*` 作为外部模块由宿主提供。
- 插件 id `dsh-ccteamtask` 在 `cordis.patch.yml`、`index.js`、`build.mjs`、`lib/client.js` 四处一致；槽位注册 id 为 `ccteamtask`。
- `index.js` 通过 `connection.fetch.register` 提供 `POST /api/dsh-ccteamtask/storage`，读写 `$DSH_HOME/storages/dsh-ccteamtask/` 下 `kv.json` 与 `users/u<userId>/personal.json`、`team-cache.json`（临时文件 + rename 原子写入）。
- `TeamRoot` 负责启动加载：先加载 `kv.json`，存在 `auth` + `identity` 时加载当前用户两库并渲染本地缓存，再异步 `GET /me` 校验；校验成功后同步并启动 30s + focus 增量同步循环；不存在有效凭据时打开本地 `u0` 库并进入未登录工作台（默认展示待办提醒，不自动弹出登录框）；401 回到未登录工作台；网络失败降级为离线只读。
- `hostStorage.ts` 负责宿主存储路由调用、`kv.json` 内存缓存与写队列；`db.ts` 使用内存表 + 整库文件持久化，以 `db` facade 兼容个人台账视图，并以变更订阅替代 Dexie liveQuery；`userStorage.ts` 将 `dsh-ccteamtask:*` 键按 `userId` 追加 `:u<userId>` 后缀；切换用户时关闭旧内存库、切换命名空间并加载新用户文件，避免命中旧用户数据。
- `teamStore.ts` 负责全量/增量同步、写响应更新缓存与 `kv.lastRev` 推进，并同步/缓存后端全局任务类型（`kv.taskTypes`）及提供 `/api/v1/task-types` 新增、修改（`PATCH`）与删除封装及任务移动 `moveTeamTask`（`POST /api/v1/tasks/:id/move`）；`deletedAt` 墓碑从 `teamTasks` 移除但不删除本地 `taskExt`（“我的台账”Tab 已移除，`taskExt` 仅保留既有本地数据）；写操作统一走 API 包装函数。
- `team/teamImport.ts` 复用 `ImportDialog` 平台提供团队导入分析器与逐行创建（父级先建、子任务复用返回 `id`、失败返回已成功条数）；团队台账复用 `FilterPanel`、`EditableCell`、`TagSelect`、`PageSettingsModal`、`CompleteTaskDialog`、`ResizeGuide`、`LogViewer` 等个人台账共享组件与 `useTablePrefs` 列偏好；团队筛选使用独立键 `dsh-ccteamtask:team-filter`，模块决策见 `docs/decisions/0001-team-ledger-reuse-personal.md`。
- `team/teamRows.ts` 统一团队 DTO 映射；`chat/teamActions.ts` 负责团队动作规划、确认前校验与按计划 `rev` 逐条调用 `teamStore` API（409 刷新停止、部分成功提示）；`chat/context.ts` 按 `personal`/`team` 隔离快照缓存并支持 `summaryOnly`；台账助手双台账模块决策见 `docs/decisions/0010-assistant-team-ledger.md`。
- `api.ts` 统一处理 Bearer 头、`credentials: 'omit'`、错误体解析与 401 清理；`auth/tokenStore.ts` 是唯一接触 Token 的文件，Token 不得进入 URL query、`console.log`、错误上报或 `fetch` query 参数。
- `team/perm.ts` 仅按服务端同口径计算按钮显隐，真实授权以 `ccteamtask/app/permissions.py` 为准；不使用 `dangerouslySetInnerHTML`，依赖 React 默认转义。
- API 请求类型由 `openapi-typescript` 从后端 OpenAPI 生成到 `src/client/api-types.ts`，不手写共享类型。

## 项目结构

```text
dsh-ccteamtask/
├── index.js                # Host 半边入口与宿主文件存储路由
├── cordis.patch.yml        # 插件注入清单
├── build.mjs               # esbuild 构建脚本
├── package.json            # 包名、版本、依赖与发布文件清单
├── package-lock.json       # npm 锁文件
├── src/client/             # 客户端源码
│   ├── index.ts            # 槽位注册与宿主能力桥接
│   ├── api.ts              # fetch 封装、401 处理、verifyLogin
│   ├── api-types.ts        # OpenAPI 生成的请求类型
│   ├── auth/tokenStore.ts  # 唯一接触 Token 的模块
│   ├── hostStorage.ts      # 宿主存储路由客户端（kv.json 与两库文件）
│   ├── userStorage.ts      # 按 userId 隔离 dsh-ccteamtask:* 键
│   ├── db.ts               # 内存表 + 个人库/团队缓存库文件持久化
│   ├── teamStore.ts        # 同步、缓存更新、API 包装
│   ├── team/               # TeamRoot、perm.ts、teamRows.ts、teamImport.ts、teamStyles.ts 与团队视图
│   ├── views/              # 个人台账视图与 LedgerChatPanel 等（保留）
│   └── compute.ts / filter.ts / sync.ts / chat/ 等 # 个人台账逻辑与台账助手（保留）
├── locale/                 # 插件市场展示元数据（zh/en）
├── lib/client.js           # 构建产物（随仓库提交）
├── docs/                   # 前端模块文档（索引见 docs/README.md）
├── tests/                  # 测试目录（当前仅目录说明，未接入自动化测试）
└── README.md
```

仓库级公共文档与规范位于根目录：`README.md`、`AGENTS.md`、`CONTRIBUTING.md`、`CHANGELOG.md`、`docs/`（AI 规范、决策与权威设计方案）。当前未配置前端自动化测试、lint 与 typecheck 脚本，代码改动后至少执行构建并按测试计划在 DSH 宿主人工验证受影响路径。

## 构建与类型生成

```powershell
# 在 dsh-ccteamtask/ 目录执行
npm install --legacy-peer-deps
node build.mjs      # 产出 lib/client.js
npm pack --dry-run  # 校验发布包清单

# API 类型（后端运行后，在 dsh-ccteamtask/ 目录执行）
npx openapi-typescript http://localhost:8000/openapi.json -o src/client/api-types.ts
```

- 修改源码后必须重新执行 `node build.mjs` 并提交 `lib/client.js`。
- 依赖锁文件为 `package-lock.json`（npm）；`package.json` 的 `files` 包含 `docs`，模块文档随包发布。

## 相关文档

- [项目总入口](../README.md)
- [AI 指令入口](../AGENTS.md)
- [贡献指南](../CONTRIBUTING.md)
- [变更记录](../CHANGELOG.md)
- [文档体系索引](../docs/README.md)
- [AI 研发规范](../docs/ai/README.md)
- [权威设计方案](../docs/ccteamtask设计方案V1.5.md)
- [技术决策记录约定](../docs/decisions/README.md)
- [前端模块文档说明](docs/README.md)
- [前端功能需求（v1）](docs/functional-requirements.md)
- [前端设计概览](docs/design-overview.md)
- [前端模块架构](docs/architecture.md)
- [前端安全设计](docs/security.md)
- [前端开发指南](docs/development-guide.md)
- [前端测试计划](docs/test-plan.md)
- [前端模块决策记录](docs/decisions/README.md)
- [前端插件部署与 npm 发布指南](docs/deployment-guide.md)
- [后端模块文档说明](../ccteamtask/docs/README.md)
- [后端部署指南](../ccteamtask/docs/deployment-guide.md)
