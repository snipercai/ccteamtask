# ccteamtask — 团队任务台账

团队任务台账由 DSH 前端插件 `dsh-ccteamtask` 与独立后端 `ccteamtask` 组成，提供个人任务台账与团队协作能力。

- GitHub 仓库：<https://github.com/snipercai/ccteamtask>
- 项目设计方案（权威依据）：[ccteamtask设计方案V1.5.md](docs/ccteamtask设计方案V1.5.md)

## 当前状态（2026-12-29）

已按设计方案第十五章完成 M0–M6 代码开发与 M7 文档收尾；各阶段验证情况如下（区分已通过 / 未执行）：

| 阶段 | 内容 | 状态与验证 |
|---|---|---|
| M0 | 前端插件骨架可构建；后端 FastAPI `/health` 可启动；更新文档 | 已通过：`node build.mjs` 产出 `lib/client.js`（模块 id `dsh-ccteamtask`）；`GET /health` 200（pytest + 真实 uvicorn 冒烟） |
| M1 | 用户与认证：SQLite 迁移、`init-admin`/`reset-admin`/`delete-admin`、Token 生命周期、用户管理 API、审计 | 已通过：pytest（认证/Token/末尾管理员保护/删除管理员后重建等） |
| M2 | 权限矩阵、任务 CRUD、审计、归档恢复、历史、乐观锁、事务回滚 | 已通过：pytest（含表驱动权限单测、集成测试、真实 HTTP 冒烟） |
| M3 | 创建时指定负责人、`/assign` 权限与审计、409 冲突处理 | 已通过：pytest |
| 迭代 | 团队台账任务移动（编辑抽屉修改上级任务，服务端 `POST /api/v1/tasks/:id/move`） | 部分验证：后端 pytest 覆盖权限/审计/乐观锁/防环/归档/参数校验；前端构建通过、`api-types.ts` 已由 OpenAPI 重新生成；**DSH 宿主内的界面手工验收尚未执行** |
| M4–M6 | 前端登录、两库、团队台账、抽屉历史、增量同步、指派、归档、用户管理（“我的台账”Tab 已移除） | 部分验证：源码已实现且 `node build.mjs` 构建通过、`api-types.ts` 已由 OpenAPI 生成；**DSH 宿主内的界面手工验收尚未执行**（未将插件安装进当前 DSH profile） |
| M7 | 文档、CHANGELOG、备份说明、测试汇总 | 已完成文档同步；已新增系统管理员专属在线备份/恢复 API 与每日自动备份调度（pytest 覆盖），以及前端备份恢复页与 GitLab 数据迁移备份/恢复（后端 pytest 覆盖、前端构建通过；生产环境定时自动备份、真实 GitLab 仓库与 DSH 界面尚未验收） |
| 运维增强 | 数据库在线备份/恢复、离线上传备份、离线迁移快照、自动备份配置、操作记录与旧备份按天清理 | 已通过：pytest（备份权限、手工备份、离线上传与拒绝、恢复回滚、校验拒绝、旧版本迁移、失败记录、调度辅助与门控、超期清理与关闭清理）；生产部署待验证 |
| 功能迭代 | 帮助与反馈标签页（全局 Markdown 帮助文档、帮助文档本地缓存与打开时更新检查、反馈留言分页检索与作者编辑、系统管理员关闭/重开/删除） | 部分验证：后端 pytest 覆盖权限/校验/分页检索/审计/迁移 `005`；前端 `node build.mjs` 构建通过、`api-types.ts` 已重新生成；**DSH 宿主内界面手工验收尚未执行** |

后端自动化测试：**128 passed**（`python -m pytest -q`，含任务类型元数据接口、任务ID修改、团队任务移动、统一任务内部 ID 迁移、在线备份/恢复/离线备份上传/旧备份清理、GitLab 业务数据迁移快照导出/校验/恢复与离线快照、归档任务彻底删除、帮助文档与反馈留言、SQLite 连接跨线程使用回归与启动真实 uvicorn 的 HTTP 冒烟）。前端构建：**通过**（`node build.mjs`）。前端没有自动化单测，界面场景按[前端测试计划](dsh-ccteamtask/docs/test-plan.md)待 DSH 手工验收；真实 GitLab 仓库与浏览器端迁移备份/恢复尚未联调验收。

## 主要功能（已实现）

- **个人台账**：提供个人台账功能与交互（含修改历史信息字段与只读列、看板、提醒、筛选、GitLab 同步等）；任务持久化 `history` 记录精简修改动作（`时间 修改 字段：旧→新`），个人台账最右新增只读「历史信息」列并在编辑抽屉展示完整历史，随导入导出与个人 GitLab 同步传输，团队台账与待办提醒列结构不变；GitLab 同步支持按台账独立配置（个人台账双向同步、团队台账单向推送备份到独立文件，默认仅同步个人台账）；个人库位于 `$DSH_HOME/storages/dsh-ccteamtask/users/u<userId>/personal.json`，个人任务删除移入本地 `archive` 归档表，可在归档页恢复或彻底删除；归档页合并展示团队归档与个人归档任务并按“任务来源”区分；旧浏览器数据与旧版个人台账遗留库不读取、不迁移、不删除。
- **台账助手（双台账）**：底部对话助手在保留个人台账查询/修改的基础上，支持查询/统计团队台账并确认执行创建、字段修改、批量修改、指派负责人、移动上级与归档（软删除）；团队动作带 `ledger:"team"`，确认后经服务端 API 执行并受权限/409 校验；需登录且在线，离线只读；不提供恢复/彻底删除、任务类型与用户管理；属于设计方案 §1.4 “对话助手”排除项的局部例外，详见前端模块决策 `dsh-ccteamtask-0010`。
- **团队任务台账**：集中式后端存储（FastAPI + SQLite），支持任务树、创建、修改、移动任务（修改上级，专用 `POST /api/v1/tasks/:id/move`，权限/防环/归档校验/审计/乐观锁）、指派负责人、归档（软删除整棵子树）与恢复、操作历史与字段级对比、全局任务类型元数据（`task_types`，预置与个人台账一致的 11 类，接口与页面设置按角色增删改）；前端团队台账页复刻个人台账页功能（18 列树形虚拟表格、行内编辑、编辑抽屉支持修改上级任务移动、高级筛选、页面设置含任务类型增删改、显示排序与分类卡片布局、任务标签、批量归档、导入导出与日志），写操作全部经服务端 API 并处理 409 冲突；待办提醒支持按当前用户本地配置分类（内置分类改名/显隐/排序与自定义筛选分类）。
- **身份与权限**：个人 Access Token 认证；系统管理员 / 任务管理员 / 任务负责人三级固定角色；权限判断仅在 `ccteamtask/app/permissions.py` 实现。
- **审计与并发**：审计只追加；乐观锁 `rev` 防止并发覆盖，409 返回最新行。
- **数据库备份与恢复**：仅系统管理员可通过 `/api/v1/admin/backups*` 手工备份、上传离线 `.db` 备份文件、选择备份整库恢复并查看备份/恢复操作明细；备份恢复页同时支持读取本地迁移快照 JSON 进行离线校验预览与恢复；默认每日 04:00 自动备份到数据库同级 `backup/YYYY-MM/`，可通过 `.env` 的 `BACKUP_ENABLED`/`BACKUP_TIME`/`BACKUP_DIR`/`BACKUP_RETENTION_DAYS` 配置；旧备份默认保留 30 天，在成功自动/手工备份后清理超期备份（始终保留最新至少 1 份，设为 0 关闭）；恢复前自动生成安全备份，恢复期间请求短暂等待且无需重启进程；备份/恢复历史独立保存，不会被整库恢复覆盖。
- **备份恢复页与 GitLab 数据迁移**：前端新增仅系统管理员可见的“备份恢复”标签页，提供数据库手工备份/恢复、上传离线 `.db` 备份文件与操作详情，以及通过浏览器连接 GitLab 固定文件/提交历史的团队业务数据迁移备份/恢复；同时支持选择本地离线迁移快照 JSON 直接校验预览与恢复（无需连接 GitLab）；快照包含用户资料（不含 Token 凭据）、任务（含归档）、任务类型与审计日志，支持完全覆盖、合并导入、选择覆盖（用户资料/任务与任务类型/审计日志）、校验预览、本机安全备份与缺失用户拒绝；GitLab 配置与 Token 仅保存在当前管理员本地。设计见 [`docs/decisions/0002-gitlab-team-data-migration.md`](docs/decisions/0002-gitlab-team-data-migration.md) 与 [`docs/decisions/0003-offline-backup-upload.md`](docs/decisions/0003-offline-backup-upload.md)。
- **数据隔离与离线**：个人库与团队缓存库按 `userId` 隔离；团队服务不可用时个人台账仍可用、团队台账只读并提示数据可能过期。
- **帮助与反馈**：工作台最后一个标签页，含“帮助”“反馈”子页；帮助为单个全局 Markdown 文档（`MarkdownText` 安全渲染，系统管理员可上传 `.md` 到编辑区预览后保存或手工编辑，其他用户只读），文档按登录用户本地缓存（`kv.json` 键 `dsh-ccteamtask:help-doc:u<userId>`），每次打开帮助子页先展示缓存并在在线时检查更新、有变化才刷新，离线或请求失败展示上次缓存；反馈支持提交标题/正文、分页查看全部留言、按关键字/提出人/日期/状态检索、作者修改自己的留言，系统管理员可关闭/重新打开/删除；后端新增 `help_document`/`feedback` 表与 `005_help_feedback.sql`，反馈软删除并写审计，帮助/反馈不进入 GitLab 迁移快照。

## 技术栈（实际）

| 模块 | 技术栈 |
|---|---|
| 后端 `ccteamtask/` | Python（`requires-python = ">=3.12"`，本次验证环境 Python 3.12.4）、FastAPI 0.168.4、Pydantic 2.14.4、标准库 `sqlite3`（同步）、uvicorn 0.58.0、python-multipart 0.0.26（备份上传表单解析）、pytest 9.2.0 + httpx 0.29.0；原生 SQL，不使用 ORM |
| 前端 `dsh-ccteamtask/` | DSH 插件，React 18 + Zustand 5 + esbuild 0.24（已移除 Dexie）；开发环境 Node v24.13.0、npm 11.11.0 |
| 数据存储 | 服务端 SQLite 单文件（WAL，默认 `ccteamtask/data/ccteamtask.db`）；前端持久化位于 `$DSH_HOME/storages/dsh-ccteamtask/`（`kv.json` 与按 `userId` 的两库 JSON 文件） |

不引入 SQLAlchemy、Alembic、Redis、Celery、消息队列、微服务、多节点高可用、依赖编排系统的多副本/水平扩容架构、`aiosqlite` 等（详见设计方案第四章）；Docker/K8s 仅作为单进程单副本部署载体（模块决策 `ccteamtask-0001`）。

## 目录结构（实际）

```text
ccteamtask/                        # 仓库根
├── README.md
├── AGENTS.md
├── CONTRIBUTING.md
├── CHANGELOG.md
├── ccteamtask/                    # 后端（FastAPI + SQLite）
│   ├── app/                       # main/config/db/models/auth/permissions/errors/cli/routes/services/migrations
│   ├── deploy/                    # 部署资源（K8s 清单、systemd 模板与说明）
│   ├── tests/                     # pytest（128 用例）
│   ├── docs/                      # 后端模块文档（功能需求/设计概览/架构/安全/API 设计/数据库设计/开发指南/测试计划/部署指南/模块决策）
│   ├── Dockerfile / .dockerignore # 后端镜像构建
│   ├── pyproject.toml
│   └── README.md
├── dsh-ccteamtask/                # 前端 DSH 插件
│   ├── index.js / cordis.patch.yml / build.mjs / package.json / package-lock.json
│   ├── lib/client.js              # 构建产物（提交）
│   ├── src/client/                # 个人台账视图 + api.ts / auth/tokenStore.ts / teamStore.ts / api-types.ts / team/
│   ├── docs/                      # 前端模块文档（设计概览/开发指南/测试计划/部署指南）
│   ├── locale/ / icon.svg
│   └── README.md
└── docs/                          # 公共与跨模块文档（AI 规范、决策、权威设计方案）
```

## 环境要求

| 项目 | 要求 | 说明 |
|---|---|---|
| Python | >= 3.12（本次验证 3.13.2） | 后端运行与测试 |
| Node.js / npm | Node 24 / npm 11（本次验证 v24.13.0 / 11.11.0） | 前端构建（`esbuild`） |
| SQLite CLI | 可选 | 仅作为应急离线备份手段；日常备份/恢复已由后端内置服务提供，无需安装 `sqlite3` CLI |
| DSH 宿主 | 需可加载本地插件 | 用于前端界面手工验收；本次未安装到宿主配置 |

## 安装、构建与运行（已验证或说明）

```powershell
# 后端（在 ccteamtask/ 目录）
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install fastapi uvicorn python-multipart pytest httpx   # 或 pip install -e ".[dev]"
Copy-Item .env.example .env                                            # 统一配置：HOST/PORT/DB_PATH/CORS_ORIGINS（.env 不提交）
.\.venv\Scripts\python.exe -m app.cli init-admin --name admin           # 打印 Token 一次，请立即保存
.\.venv\Scripts\python.exe -m app                                       # 按 .env 启动（等价 uvicorn app.main:app，使用 HOST/PORT）
# 健康检查：GET http://127.0.0.1:8000/health -> 200 {"status":"ok"}
.\.venv\Scripts\python.exe -m pytest -q                                # 128 passed

# 前端（在 dsh-ccteamtask/ 目录）
npm install --legacy-peer-deps
node build.mjs                                                         # 产出 lib/client.js
# API 类型（后端运行后）：npx openapi-typescript http://localhost:8000/openapi.json -o src/client/api-types.ts
```

环境配置统一放在 `ccteamtask/.env`（模板见 `ccteamtask/.env.example`，`.env` 已 gitignore，不提交）：

| 配置项 | 默认值 | 说明 |
|---|---|---|
| `HOST` | `127.0.0.1` | `python -m app` 监听地址 |
| `PORT` | `8000` | `python -m app` 监听端口 |
| `DB_PATH` | `ccteamtask/data/ccteamtask.db` | SQLite 文件路径（相对代码目录，启动时自动创建 `data/`；可覆盖为绝对路径） |
| `CORS_ORIGINS` | `*` | 默认 `*` 放通所有来源（`allow_credentials=False`，允许 `Authorization`/`Content-Type` 头）；如需收紧，改为逗号分隔的来源白名单（如 `http://127.0.0.1:<DSH端口>,http://localhost:<DSH端口>`） |
| `BACKUP_ENABLED` | `true` | 每日自动备份开关 |
| `BACKUP_TIME` | `04:00` | 每日自动备份时间（服务器本地时间，`HH:MM`） |
| `BACKUP_DIR` | 数据库文件同级 `backup/` | 备份根目录，自动按月创建 `YYYY-MM/` 子目录；备份含 Token 哈希，需限制访问权限 |
| `BACKUP_RETENTION_DAYS` | `30` | 旧备份保留天数；成功自动/手工备份后清理超期备份并保留最新至少 1 份，`0` 关闭清理 |

进程环境变量优先于 `.env`（例如 `$env:CORS_ORIGINS="..."`、`$env:DB_PATH="..."` 会覆盖 `.env` 中的同名项）；`python -m uvicorn app.main:app --host ... --port ...` 仍可显式指定监听地址与端口。公网部署建议通过 HTTPS 同源反向代理并在 `.env` 中收紧 `CORS_ORIGINS` 白名单。`reset-admin --name <名字>` 与 `delete-admin --name <名字>` 仅允许在服务器执行；`delete-admin` 软删除管理员并清空其 Token（保留任务与审计），之后可重新执行 `init-admin --name <名字>`。

## 实现约定与设计澄清（开发中确认）

- **任务业务字段**：设计方案 6.1 注释要求“以个人版任务模型为准映射为 snake_case”，且 18.1 要求“以真实代码为准，不按本文档猜字段”。实际个人版模型无 `remark` 字段；团队任务业务字段映射为：`name`、`task_type`、`task_tag`、`status`、`planned_date`、`actual_date`、`workload`、`co_owners`（对应个人版 `coOwner`）、`progress`、`risk_next`、`deliverable`；任务 ID 使用 `code`（由前端按个人台账任务ID规则生成并随创建请求提交，创建后可通过 `PATCH /tasks/:id` 修改，校验去空白非空、≤100 字符与全局唯一，含已归档任务），负责人使用 `owner_id`，最后更新时间使用服务端 `updated_at`。未引入 `remark`。
- **个人库模型**：个人库为 `$DSH_HOME/storages/dsh-ccteamtask/users/u<userId>/personal.json`（含 `tasks` 与 `sync`）；为复用个人台账视图/计算/同步且不重写个人台账模块，任务记录仍沿用个人版 `TaskRecord` 字段模型（含字符串主键与 `taskId`，新增本地修改历史字段 `history`，旧文件缺失按空串兼容），不含团队字段；团队任务映射记录不含修改历史（固定空串），团队任务历史仍走服务端审计。
- **系统管理员创建任务**：默认 `owner_id = 创建者` 与“系统管理员不得被指派为任务负责人”冲突；实现为系统管理员创建时未显式指定 `owner_id` 返回 422 `invalid_owner`。
- **已归档任务普通操作**：除恢复与查询历史/归档列表外，返回 404 `task_not_found`（对应 8.5“已删除除恢复外 404/403”）。
- **响应包装**：`GET /tasks`、`GET /archive`、`GET /users`、`GET /admin/audit` 返回对象包装（如 `{rev, tasks}`、`{tasks}`、`{users}`、`{audit}`）；用户管理写接口返回 `{user}`，创建/重置 Token 额外返回一次性 `token`；`GET /me` 返回 `{id,name,role}`。
- **`api-types.ts`**：由 FastAPI OpenAPI 生成，当前覆盖请求模型（响应 DTO 未在服务端声明 `response_model`，响应结构见 [后端 API 设计](ccteamtask/docs/api-design.md)）。

## 重要说明

- **前端存储位置**：前端持久化位于 `$DSH_HOME/storages/dsh-ccteamtask/`（未设置 `DSH_HOME` 时为 `~/.dsh`）：`kv.json` 存认证/身份与按 `userId` 隔离的偏好；`users/u<userId>/personal.json` 与 `team-cache.json` 存个人库与团队缓存库。浏览器 IndexedDB/localStorage 旧数据不读取、不删除、不迁移。
- **独立安装**：团队版作为独立 DSH 插件安装，不依赖其他任务台账插件。
- **配置与凭据**：真实 Token、密钥、数据库文件不提交到仓库；`.gitignore` 已忽略 `.venv/`、`node_modules/`、`*.db` 等。
- **文档模块划分**：根目录 `docs/` 存放公共与跨模块文档（`docs/ai/`、`docs/decisions/`、权威设计方案）；模块实例化文档分别放在 `ccteamtask/docs/`（后端）与 `dsh-ccteamtask/docs/`（前端），详见 [docs/README.md](docs/README.md)。

## 文档入口

| 文档 | 用途 |
|---|---|
| [plugin-development-guide.md](plugin-development-guide.md) | 插件开发指南（基于 ccteamtask 后端）：数据模型、接口规范、权限、台账与任务类型业务字段需求，供自定义插件开发者与 AI 编程助手使用 |
| [docs/README.md](docs/README.md) | 文档体系索引、分类与命名规则 |
| [设计方案 V1.5](docs/ccteamtask设计方案V1.5.md) | 产品需求、技术设计、数据模型、API、测试场景与决策 |
| [docs/ai/README.md](docs/ai/README.md) | AI 研发规范目录与阅读顺序（公共规范） |
| [ccteamtask/docs/README.md](ccteamtask/docs/README.md) | 后端模块文档说明 |
| [ccteamtask/docs/functional-requirements.md](ccteamtask/docs/functional-requirements.md) | 后端功能需求（v1）：认证与 Token、用户管理、任务管理、归档恢复、审计与验收要点 |
| [ccteamtask/docs/design-overview.md](ccteamtask/docs/design-overview.md) | 后端模块设计概览（定位、目标、文档导航与限制） |
| [ccteamtask/docs/architecture.md](ccteamtask/docs/architecture.md) | 后端模块架构（总体架构、模块划分、写事务、同步与归档数据流） |
| [ccteamtask/docs/security.md](ccteamtask/docs/security.md) | 后端安全设计（Token、权限控制、输入校验、事务审计与部署安全） |
| [ccteamtask/docs/api-design.md](ccteamtask/docs/api-design.md) | API 设计（接口清单、错误码、权限矩阵、并发语义与示例） |
| [ccteamtask/docs/database-design.md](ccteamtask/docs/database-design.md) | 数据库设计（SQLite 表结构、索引、事务版本规则与迁移） |
| [ccteamtask/docs/development-guide.md](ccteamtask/docs/development-guide.md) | 后端开发指南（环境、结构、已验证命令、API 速查与调试约定） |
| [ccteamtask/docs/test-plan.md](ccteamtask/docs/test-plan.md) | 后端测试计划与执行情况 |
| [ccteamtask/docs/deployment-guide.md](ccteamtask/docs/deployment-guide.md) | 后端离线打包、本地/Docker/K8s 部署、备份与运维说明 |
| [ccteamtask/docs/decisions/README.md](ccteamtask/docs/decisions/README.md) | 后端模块技术决策记录（`0001` 部署载体与离线发布、`0002` 在线备份恢复与离线上传、`0003` 全局任务类型、`0004` 客户端生成展示编号） |
| [dsh-ccteamtask/docs/README.md](dsh-ccteamtask/docs/README.md) | 前端模块文档说明 |
| [dsh-ccteamtask/docs/functional-requirements.md](dsh-ccteamtask/docs/functional-requirements.md) | 前端功能需求（v1）：团队协作、用户管理、个人台账与验收要点 |
| [dsh-ccteamtask/docs/design-overview.md](dsh-ccteamtask/docs/design-overview.md) | 前端模块设计概览（定位、目标、文档导航与限制） |
| [dsh-ccteamtask/docs/architecture.md](dsh-ccteamtask/docs/architecture.md) | 前端模块架构（总体架构、模块划分、数据流、本地存储与构建分发） |
| [dsh-ccteamtask/docs/security.md](dsh-ccteamtask/docs/security.md) | 前端安全设计（Token、权限提示、数据隔离、传输、渲染与安全验收） |
| [dsh-ccteamtask/docs/development-guide.md](dsh-ccteamtask/docs/development-guide.md) | 前端开发指南（结构、构建与打包校验、启动/同步行为、开发约束） |
| [dsh-ccteamtask/docs/test-plan.md](dsh-ccteamtask/docs/test-plan.md) | 前端测试计划（构建/打包校验已通过，界面手工验收待执行） |
| [dsh-ccteamtask/docs/deployment-guide.md](dsh-ccteamtask/docs/deployment-guide.md) | 前端插件部署与 npm 发布指南（含安装、升级回滚） |
| [dsh-ccteamtask/docs/decisions/README.md](dsh-ccteamtask/docs/decisions/README.md) | 前端模块技术决策记录（`0001` 团队台账复用、`0002` 提醒双台账编辑、`0003` GitLab 分台账同步、`0004` 提醒分类、`0005` 顶部统计与提醒、`0006` 台账助手宿主工具、`0007` 备份恢复页离线上传与缓存同步、`0008` 助手原生对话框、`0009` 助手快照裁剪、`0010` 台账助手扩展团队台账操作） |
| [docs/decisions/README.md](docs/decisions/README.md) | 技术决策记录约定与公共决策（`0001` 统一任务 ID、`0002` GitLab 团队数据迁移、`0003` 离线备份上传与离线迁移快照恢复） |
| [CHANGELOG.md](CHANGELOG.md) | 变更记录 |
