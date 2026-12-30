# 团队任务台账插件设计方案 V1.5

- 文档版本：V1.5
- 文档性质：产品需求与技术设计、AI 编程开发依据
- 前端插件 id：`dsh-ccteamtask`
- 后端程序名：`ccteamtask`
- 插件显示名：团队任务台账

---

## 第一章 项目概述

### 1.1 项目背景

既有个人任务台账能力面向个人使用，具备任务记录、树形结构、进度管理能力。本项目在此基础上增加团队协作能力，开发支持多人使用的团队任务台账插件。

团队任务采用集中式存储，团队成员通过个人 Access Token 接入，共享任务数据，按角色与任务责任范围执行任务管理。个人任务台账保留原有功能与交互，但本地数据库全新设计，不迁移、不读取旧个人库数据。

### 1.2 核心目标

1. 保留现有个人任务台账的**功能与交互**；个人库全新设计，不迁移旧数据。
2. 新增集中式团队任务台账，独立后端集中存储。
3. 基于 Access Token 的用户身份认证。
4. 系统管理员 / 任务管理员 / 任务负责人三级固定角色。
5. 基于任务责任范围的权限控制。
6. 团队任务创建、修改、指派、归档、恢复。
7. 操作历史与字段级修改前后对比。
8. 软删除归档与恢复，整棵子树操作。
9. 个人台账与团队台账数据隔离，两个本地库均按 `userId` 隔离。

### 1.3 核心设计原则

1. **架构简单**：只实现明确提出的功能，不引入微服务、消息队列、Redis、多节点高可用。
2. **最大限度复用现有项目**：以现有个人插件为基础，优先复用任务模型、树形结构、前端组件、状态管理、个人任务逻辑。团队功能新增数据访问层和服务端模块。
3. **团队数据集中管理**：服务端数据库为唯一权威数据源，所有团队写操作必须通过服务端 API。
4. **个人与团队数据隔离**：个人本地数据可关联团队任务，不得反向覆盖团队数据。
5. **服务端负责安全**：身份认证、角色判断、责任范围判断、写入与审计全部由服务端负责；前端权限控制仅改善交互，不作为安全边界。
6. **关键操作可追溯**：创建、修改、指派、归档、恢复必须保留操作记录；普通业务操作不得修改或删除审计记录。

### 1.4 明确不做（v1 非目标）

实时推送、邮件/IM 通知、评论、附件、甘特图、团队看板、对话助手、GitLab 同步、多团队/多租户、SSO/LDAP、自定义角色、物理删除未归档任务（已归档任务仅按 9.6 彻底删除）、复杂审批、消息队列、Redis、微服务、多节点高可用、依赖编排系统的多副本/水平扩容架构。

> 2026-12-23 更新：经用户确认，团队台账页复刻个人台账页全部功能并纳入团队导入导出（逐行经 `POST /tasks` 创建、导出本地缓存行），作为本排除项的局部例外，详见前端模块决策 `dsh-ccteamtask-0001`（`dsh-ccteamtask/docs/decisions/0001-team-ledger-reuse-personal.md`）。
>
> 2026-12-24 更新：经用户确认，GitLab 同步扩展为按台账独立配置（支持个人台账/团队台账多选，默认仅个人台账）：个人台账保持原有双向同步；团队台账仅支持客户端单向推送备份（将团队缓存映射为任务记录格式 JSON 写入独立文件，不拉取、不覆盖服务端数据），作为本排除项的局部例外，不实现团队 GitLab 双向同步或服务端 GitLab 集成。
>
> 2026-12-24 补充：经用户确认，系统管理员“备份恢复”页新增 GitLab 团队业务数据迁移备份/恢复，由浏览器端调用 GitLab 固定文件与提交历史，后端只提供业务快照导出/校验/恢复接口，不集成 GitLab、不保存 GitLab Token；快照不含 Token 凭据。详见公共决策 `docs/decisions/0002-gitlab-team-data-migration.md`。
>
> 2026-12-25 更新：经用户确认放开原排除项“任务移动改 parent”，团队台账通过任务编辑抽屉修改上级任务实现移动，服务端新增专用端点 `POST /api/v1/tasks/:id/move`（见 9.4.1）；不自动修改任务 ID、不级联子任务 ID。详见公共决策 `docs/decisions/0004-task-move.md`。
>
> 2026-12-28 更新：经用户确认，前端台账助手由“个人台账助手”扩展为双台账助手：可查询团队台账并执行团队任务操作（创建、字段修改、批量修改、指派负责人、移动上级、归档），写操作先经用户确认再通过现有服务端 API 执行并受服务端权限与审计约束；不涉及恢复/彻底删除、任务类型/用户管理，也不实现 §14.2 排除的服务端 AI Agent。作为 §1.4 “对话助手”排除项的局部例外，详见前端模块决策 `dsh-ccteamtask-0010`（`dsh-ccteamtask/docs/decisions/0010-assistant-team-ledger.md`）。
>
> 2026-12-29 更新：经用户确认，工作台新增“帮助与反馈”标签页（始终位于现有标签最后），作为 §1.4 “评论”等排除项的局部迭代：帮助为单个全局 Markdown 文档（系统管理员上传/编辑，其他用户只读），反馈为简化留言板（提交、分页与关键字/提出人/日期/状态检索、作者编辑自己的留言、系统管理员关闭/重新打开/软删除）；不含评论回复、附件、标签、点赞或文档版本历史。

**部署载体说明**：Docker/K8s 仅作为单进程、单副本、本地持久卷的部署载体，不引入编排型架构能力（见 4.2 与模块决策 `ccteamtask-0001`）。

**特别说明**：当前版本**不做分发、签收、拒绝流程**。无待签收状态、无蓝字计划时间、无拒绝原因、无重新分发。负责人通过创建时指定或指派接口变更。

个人台账原有功能（含看板、提醒、筛选等）保留；旧个人库数据不迁移。

---

## 第二章 命名规范

| 对象 | 名称 |
|---|---|
| 项目工作区根 | `<repo-root>` |
| 前端目录 | `dsh-ccteamtask/` |
| 后端目录 | `ccteamtask/` |
| 前端 package name | `dsh-ccteamtask` |
| DSH 插件 id | `dsh-ccteamtask`（`cordis.patch.yml`、`index.js`、`build.mjs`、`__ModuleLoader__.load({id})` 四处一致） |
| 插件显示名 | **团队任务台账** |
| 前端存储根目录 | `$DSH_HOME/storages/dsh-ccteamtask/`（未设置 `DSH_HOME` 时为 `~/.dsh`） |
| 个人库文件 | `users/u<userId>/personal.json` |
| 团队缓存库文件 | `users/u<userId>/team-cache.json` |
| 前端键值文件（认证/身份/偏好） | `kv.json`，含 `dsh-ccteamtask:auth`、`dsh-ccteamtask:identity` 与 `dsh-ccteamtask:*:u<userId>` |
| 后端程序名 | `ccteamtask` |
| 后端 pyproject name | `ccteamtask` |
| FastAPI title / OpenAPI | `CCTeamTask API` |
| SQLite 文件 | `ccteamtask/data/ccteamtask.db` |
| Token 前缀 | `cct_` |
| 文档 | 总文档 `docs/ccteamtask-design-v1.5.md`；前端 `dsh-ccteamtask`；后端 `ccteamtask` |

前端两库文件与 `kv.json` 中 `dsh-ccteamtask:*:u<userId>` 键均按 `userId` 隔离，未登录时个人台账使用保留命名空间 `u0`；前端持久化全部位于 `$DSH_HOME/storages/dsh-ccteamtask/`，浏览器 IndexedDB/localStorage 旧数据不读取、不迁移、不删除。

---

## 第三章 项目结构

```text
<repo-root>/
├─ dsh-ccteamtask/                   # 前端模块（DSH 插件）
│  ├─ index.js                       # DSH 插件入口与宿主文件存储路由
│  ├─ cordis.patch.yml               # 插件 id 改为 dsh-ccteamtask
│  ├─ build.mjs                      # esbuild 单 chunk，沿用
│  ├─ lib/client.js                  # 构建产物，提交
│  ├─ package.json                   # name: dsh-ccteamtask
│  ├─ src/client/
│  │  ├─ index.ts                    # 槽位注册，沿用
│  │  ├─ api.ts                      # 新增：fetch 封装，Bearer、错误码、401 清 Token
│  │  ├─ auth/tokenStore.ts          # 新增：auth + identity 存取，唯一接触 Token 的文件
│  │  ├─ hostStorage.ts              # 新增：宿主存储路由客户端（kv.json 与两库文件）
│  │  ├─ userStorage.ts              # 新增：按 userId 隔离 dsh-ccteamtask:* 键
│  │  ├─ teamStore.ts                # 新增：增量拉取，写入团队缓存库
│  │  ├─ api-types.ts                # 新增：openapi-typescript 生成
│  │  ├─ db.ts                       # 新增：内存表 + 个人库/团队缓存库文件持久化
│  │  ├─ compute.ts filter.ts options.ts i18n.ts locales/   # 沿用
│  │  ├─ team/                       # 新增团队模块，不移动原有文件
│  │  │  ├─ views/LoginView.tsx
│  │  │  ├─ views/TeamLedgerView.tsx
│  │  │  ├─ views/TaskDrawer.tsx
│  │  │  ├─ views/AssignModal.tsx
│  │  │  ├─ views/ArchiveView.tsx
│  │  │  └─ views/UsersAdminView.tsx
│  │  └─ views/                      # 原有个人台账视图保留
│  ├─ docs/ AGENTS.md CLAUDE.md CHANGELOG.md
│  └─ README.md
├─ ccteamtask/                       # 后端模块，独立程序 ccteamtask
│  ├─ app/
│  │  ├─ main.py                     # FastAPI app、CORS、异常映射
│  │  ├─ config.py                   # PORT、DB_PATH、CORS_ORIGINS
│  │  ├─ db.py                       # sqlite3 连接、PRAGMA、user_version 迁移
│  │  ├─ migrations/                 # 只追加 SQL
│  │  ├─ models.py                   # Pydantic v2 请求/响应模型
│  │  ├─ auth.py                     # Token 生成/哈希/校验、依赖注入
│  │  ├─ permissions.py              # 权限纯函数，唯一权威
│  │  ├─ routes/{me,users,tasks,archive,audit}.py
│  │  ├─ services/{task_service,user_service,audit_service}.py
│  │  └─ cli.py                      # init-admin / reset-admin
│  ├─ data/                          # 默认 SQLite 目录（自动创建，gitignore）
│  ├─ tests/
│  ├─ pyproject.toml                 # name: ccteamtask
│  └─ README.md
├─ docs/
│  └─ ccteamtask-design-v1.5.md
├─ AGENTS.md
└─ README.md
```

**前端实现要求**：在 `dsh-ccteamtask/` 保留既有个人台账的构建、槽位注册、个人台账功能与视图；团队功能只新增 `src/client/team/`、`api.ts`、`auth/tokenStore.ts`、`teamStore.ts`、`api-types.ts`，不大规模移动原有文件。`db.ts` 按第六章重写为两个新库定义。

**安装方式**：团队版作为独立 DSH 插件安装，不依赖其他任务台账插件。README 写明。

**后端运行方式**：在 `ccteamtask/` 目录执行 `uvicorn app.main:app --host 0.0.0.0 --port 8000`；SQLite 文件默认 `ccteamtask/data/ccteamtask.db`（相对代码目录，自动创建 `data/`），可由 `DB_PATH` 覆盖。

---

## 第四章 架构与技术选型

### 4.1 架构

```text
DSH 插件前端（dsh-ccteamtask，React 18）
  ├─ 团队台账视图 ── fetch(Bearer) ──► 独立后端 ccteamtask
  └─ 个人台账等本地视图 ── 宿主存储路由 /api/dsh-ccteamtask/storage ──► $DSH_HOME/storages/dsh-ccteamtask/
        ├─ kv.json（auth / identity / 按 userId 隔离的偏好）
        └─ users/u<userId>/personal.json 与 team-cache.json
后端 ccteamtask：Python 3.12 + FastAPI + Pydantic v2 + sqlite3（同步）+ uvicorn
SQLite 单文件 ccteamtask/data/ccteamtask.db（WAL），单进程，本地磁盘
```

### 4.2 技术选型

| 项 | 决策 |
|---|---|
| 运行时 | Python 3.12 |
| Web 框架 | FastAPI |
| 参数校验 | Pydantic v2 |
| 数据库驱动 | 标准库 `sqlite3`（同步） |
| HTTP 服务器 | uvicorn |
| 文件上传解析 | `python-multipart`（仅用于备份上传 `multipart/form-data` 表单解析，纯 Python 依赖，见公共决策 `0003`） |
| 测试 | pytest |
| 认证 | 自定义 Access Token（Bearer） |
| 查询层 | 原生 SQL，不引入 ORM |
| 迁移 | `PRAGMA user_version`，只追加 |
| 部署 | 单进程 uvicorn，支持本地/Docker/K8s 单副本部署载体，TLS 由反向代理或 Ingress 终结 |
| 前端 | React 18 + Zustand + esbuild（沿用现有插件，已移除 Dexie） |

**不引入**：SQLAlchemy、Alembic、Redis、Celery、消息队列、微服务、多节点高可用、依赖编排系统的多副本/水平扩容架构。Docker/K8s 仅作为单进程、单副本、本地持久卷的部署载体，不改变服务端架构与数据流（见模块决策 `ccteamtask-0001`）。

### 4.3 后端技术约束

- 路由使用**同步 `def`**，不用 `async def`；SQLite 用标准库 `sqlite3` 同步驱动，FastAPI 自动放线程池。**不要用 `aiosqlite`**。
- 每请求独立连接或线程本地连接；连接初始化执行：
  `PRAGMA journal_mode=WAL`、`synchronous=NORMAL`、`busy_timeout=5000`、`foreign_keys=ON`。
- 迁移脚本只追加，已发布不可修改。
- 写事务内只做数据库操作，不夹网络请求；权限校验、数据修改、`rev` 自增、审计写入必须在同一事务。
- 数据库文件必须在本地磁盘，不得放 NFS/SMB；不得多 worker 指向同一 `.db`。
- 备份：`sqlite3 ccteamtask/data/ccteamtask.db ".backup backup.db"` 每日 cron；不得直接拷贝 `.db` 文件。

---

## 第五章 参考项目及复用策略

### 5.1 既有个人台账实现

开发前必须实际分析当前代码，不得仅根据 README 推断。重点分析：

1. 既有任务数据模型及全部字段（以 `dsh-ccteamtask/src/client/db.ts` 实现为准）。
2. 任务树形结构及父子关系维护。
3. 既有本地存储结构与读写路径（迁移前为 Dexie / IndexedDB；迁移后由宿主文件存储替代）。
4. 任务创建、修改、删除实现。
5. Zustand 状态管理。
6. 任务列表和任务详情组件。
7. 任务看板及统计功能。
8. 个人待办提醒。
9. GitLab 数据同步机制。
10. AI 对话助手和任务操作机制。
11. DSH 插件加载、配置和生命周期。

### 5.2 复用要求

| 模块 | 处理方式 |
|---|---|
| 任务模型 | 复用字段定义，个人库与团队库分别映射 |
| 任务树形结构 | 复用 |
| 个人数据库 | **全新设计**，不沿用旧库名与版本，不迁移旧数据；表结构按新设计重建 |
| 个人任务 CRUD | 复用逻辑，数据源改为新个人库 |
| 前端页面 | 尽量复用 |
| 状态管理 | 尽量复用 |
| 个人任务看板 | 保留 |
| 个人提醒 | 保留 |
| GitLab 同步 | 按台账独立配置与文件：个人台账保留原有双向同步；团队台账仅单向推送备份（不拉取、不改团队缓存），不作为团队共享或写入机制 |
| 团队任务存储 | 新增服务端数据访问层 |
| 团队权限 | 新增服务端权限模块 |
| 团队审计 | 新增 |
| 团队缓存库 | 新增独立文件 `users/u<userId>/team-cache.json` |

不得为了实现团队功能而整体重写个人台账模块；但 `db.ts` 的库定义按第六章新设计重写。

### 5.3 借鉴同类任务台账实践

重点借鉴：状态与正文分离、生命周期操作留痕、统一操作入口、看板与数据操作分离、任务操作有明确执行边界、AI Agent 不得擅自执行未经用户授权的关键操作。不照搬其 JSON + Markdown + Git 存储方式。

### 5.4 复用边界

- 个人任务走原有本地数据访问逻辑，数据源为新个人库。
- 团队任务新增独立 API 数据访问逻辑。
- 团队任务前端尽可能复用现有任务组件。
- 团队权限和业务规则集中在服务端。
- 个人扩展信息独立存储。
- 发现现有实现与本方案差异时，先分析并形成适配方案，不得破坏现有功能。

---

## 第六章 数据模型

### 6.1 服务端 SQLite（`ccteamtask/data/ccteamtask.db`）

所有时间为 ISO 8601 字符串，服务端 UTC 存储，前端按本地时区展示；日期为 `YYYY-MM-DD`。

```sql
CREATE TABLE meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
-- 初始：('rev',0), ('root_seq',0)

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('system_admin','task_admin','task_owner')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled','deleted')),
  token_hash TEXT UNIQUE,
  token_prefix TEXT,
  token_status TEXT NOT NULL DEFAULT 'none' CHECK (token_status IN ('active','disabled','none')),
  token_reset_at TEXT,
  last_used_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_users_name ON users(name) WHERE status <> 'deleted';

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  parent_id TEXT REFERENCES tasks(id),
  child_seq INTEGER NOT NULL DEFAULT 0,
  -- 业务字段以个人版任务模型为准映射为 snake_case
  name TEXT NOT NULL,
  task_type TEXT,
  task_tag TEXT,
  status TEXT NOT NULL,
  planned_date TEXT,
  workload REAL,
  co_owners TEXT,
  remark TEXT,
  -- 团队字段
  owner_id INTEGER REFERENCES users(id),
  rev INTEGER NOT NULL,
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_by INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  deleted_by INTEGER,
  delete_batch TEXT
);
CREATE INDEX ix_tasks_parent ON tasks(parent_id);
CREATE INDEX ix_tasks_owner ON tasks(owner_id);
CREATE INDEX ix_tasks_rev ON tasks(rev);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor_id INTEGER NOT NULL,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task','user','task_type')),
  entity_id TEXT NOT NULL,
  entity_label TEXT,
  changes TEXT,
  note TEXT
);
CREATE INDEX ix_audit_entity ON audit_log(entity_type, entity_id, id);
```

**已删除字段**：`sign_status`、`sign_plan_original`、`sign_plan_changed`、`signed_at`、`rejected_at`、`rejection_reason`、`pendingOwnerId`。

### 6.2 关键规则

- 任务内部标识 `id` / `parent_id` 统一采用 `T-YYYYMMDD-XXXXXXXX`（首字符 `A-Z`，后 7 位 `A-Z2-7` 随机码，约 39.7 位熵；例 `T-20261224-7K3M9QX2`）：团队任务由服务端生成，个人台账新建/导入由前端离线生成；日期前缀仅用于可读分组，唯一性来自随机码并由存在性检查与主键约束兜底。个人台账历史 `T-YYYYMMDD-NNN` 继续合法保留（不重编码），新格式与旧纯数字序号不重叠；迁移脚本 `004_unify_task_ids.sql` 将团队存量任务及 `parent_id`、审计任务引用一次性迁移并推进 `rev`。展示用“任务ID”`code` / `taskId` 的生成与编辑规则保持不变。
- 每个写操作同一事务：权限校验 → 改行 → `meta.rev = meta.rev + 1` 并赋给行 `rev` → 写 `audit_log`。任一步失败整体回滚。
- `code`（任务ID）由前端生成并随创建请求提交，规则复刻个人台账任务ID：根任务 `任务类型编码-两位序号`（如 `SP-01`），子任务 `父任务ID-两位序号`（如 `SP-01-01`），同组取最小可用序号；服务端校验必填、去空白非空、≤100 字符且全局唯一（重复返回 409 `task_code_exists`）；创建后可通过 `PATCH /tasks/:id` 修改 `code`（同样校验去空白非空、≤100 字符与全局唯一，含已归档任务，不级联修改子任务ID）。存量任务由只追加迁移 `003_recode_tasks.sql` 按同一规则一次性重排并推进 `rev`；旧 `meta.root_seq` 与 `tasks.child_seq` 保留以兼容存量数据，新任务不再使用。
- `PATCH` 白名单：业务字段（含 `code`）。`owner_id` 只能通过创建时指定或 `POST /tasks/:id/assign` 变更；`parent_id` 只能通过 `POST /tasks/:id/move` 变更；`deleted_*` 只能专用端点变化。
- 软删除整棵子树共用 `delete_batch`；恢复按 batch 整批恢复；父任务仍删除时恢复返回 409。
- 审计只追加；普通 API 不得更新/删除审计。
- 响应永不返回 Token 字段（生成/重置响应除外）。
- `owner_id` 即当前负责人；`own(u,t) ≡ t.owner_id = u.id`。

### 6.3 audit_log action 枚举

```text
task:  create / update / assign / archive / restore
user:  user.create / user.update / user.reset_token / user.disable / user.enable / user.delete
token: token.disable / token.enable / token.delete
```

`changes` 为字段级 diff：`{"planned_date":["旧","新"]}`；创建时旧值为 `null`。

### 6.4 本地文件存储（均按 userId 隔离，全新设计）

登录成功 `GET /me` 拿到 `userId` 后，加载该用户的两库文件。前端全部持久化位于 DSH 家目录 `$DSH_HOME/storages/dsh-ccteamtask/`（未设置 `DSH_HOME` 时为 `~/.dsh`），由 Host 半边 `index.js` 的 `POST /api/dsh-ccteamtask/storage` 读写 JSON 文件，临时文件 + rename 原子落盘：

- `kv.json`：全局 `dsh-ccteamtask:auth`、`dsh-ccteamtask:identity` 与按用户隔离的 `dsh-ccteamtask:*:u<userId>` 键。
- 个人库：`users/u<userId>/personal.json`
- 团队缓存库：`users/u<userId>/team-cache.json`

**个人库文件**：

```json
{
  "tasks": [/* 个人独立任务；字段沿用个人台账任务模型，去掉 owner/团队字段 */],
  "sync": [/* GitLab 同步基准 */]
}
```

- `tasks` 字段以个人台账任务模型为准裁剪：保留个人台账 `TaskRecord` 字段（含字符串主键与 `taskId`）；不存 `owner_id/sign_*/deleted_*/rev` 等团队字段。
- 派生字段（`isLeaf/delayDays` 等）不入库，沿用个人台账约定。
- 不读取、不迁移旧浏览器数据；用户旧数据在新版中不可见，README 明示。
- 个人库数据永不上传服务端。

**团队缓存库文件**：

```json
{
  "teamTasks": [/* 团队任务只读缓存（整行 DTO） */],
  "kv": [/* lastRev、me、users 目录、usersFetchedAt */],
  "taskExt": [/* note / nextAction / personalStatus / updatedAt */]
}
```

- `teamTasks` 只读缓存，不可本地改写；写操作走 API，成功后用响应更新缓存。
- `taskExt` 永不上传；“我的台账”Tab 页及视图已移除，`taskExt` 仅保留既有本地数据以兼容缓存文件（不迁移、不删除），不再提供界面查看/编辑/清理。
- 离线可读缓存并提示“数据可能过期”，写操作需在线。
- v1 **不做** `localTasks`（团队任务下的个人子任务）。

**两库共同约束**：
- 退出登录关闭内存库、不删文件；换用户加载另一组 `users/u<userId>/` 文件与键命名空间，天然隔离。
- 同一 DSH 家目录切换 Token 后看不到上一用户的个人任务、个人扩展、团队缓存与偏好。
- 浏览器旧 IndexedDB/localStorage 数据不读取、不删除、不迁移。

### 6.5 离线启动与身份缓存

按 `userId` 隔离后，加载个人库需要 `userId`。为保证“团队服务不可用时个人台账仍可用”：

- 登录成功后将 `{userId, name, role, baseUrl}` 存入 `kv.json` 的 `dsh-ccteamtask:identity`（不含 Token 或仅含必要字段）。
- 启动时若 `kv.json` 中 `dsh-ccteamtask:auth` 有 Token 且 `identity` 有 `userId`：先加载两个库文件、渲染个人台账与团队缓存；同时异步 `GET /me` 校验。
- `GET /me` 成功：刷新 `identity`，继续增量同步。
- `GET /me` 返回 401：清 `auth` 与 `identity`，关闭内存库，打开本地 `u0` 库并回到未登录工作台（默认待办提醒）。
- `GET /me` 网络失败：保留个人台账可用；团队台账显示“服务不可用，数据可能过期”，禁止写操作。
- 首次打开无需登录即可进入工作台并默认展示待办提醒（本地 `u0` 命名空间），不自动弹出登录框；点击顶部提醒栏统计行（今日待办数量所在行）或团队台账页的“登录”按钮才弹出登录框；首次登录后获取 `userId` 并加载该用户个人库，之后离线可用个人台账。

### 6.6 数据迁移

- 前端文件为 JSON 文档，不保留 IndexedDB schema 版本；新增字段须兼容旧文件读取，缺失字段按空值处理。
- 服务端：`PRAGMA user_version`，迁移脚本只追加，已发布不可修改；默认数据库位于 `ccteamtask/data/ccteamtask.db`，目录不存在时自动创建。

---

## 第七章 用户身份与 Access Token

### 7.1 用户角色

| 角色 | 标识 | 说明 |
|---|---|---|
| 系统管理员 | system_admin | 系统最高管理权限 |
| 任务管理员 | task_admin | 团队任务组织和管理 |
| 任务负责人 | task_owner | 负责具体任务及其子任务 |

每个用户一个角色，不实现角色继承、自定义角色、权限组。

### 7.2 用户管理

系统管理员可以：创建用户、修改用户名、修改用户角色、禁用/启用用户、生成/重置/禁用/启用/删除用户 Token、查看 Token 前缀与状态、查看用户管理审计。

用户状态：`active / disabled / deleted`。禁用用户后所有 Token 不得通过认证。系统管理员不允许被指派为任务负责人。

### 7.3 Access Token 设计

- 格式：`cct_` + 32 字节随机 base64url；密码学安全随机数生成器。
- 服务端只存 `token_hash`（SHA-256）与 `token_prefix`（前 8 位）。
- 明文只在“创建用户 / 重置 Token”响应中返回一次；日志、审计、错误、导出不得出现明文或哈希。
- 请求头 `Authorization: Bearer <token>`；客户端 `credentials: 'omit'`。
- 每请求按 Token 查用户并校验 `status='active'` 且 `token_status='active'`；角色实时读取。
- 每用户至多一个有效 Token。重置覆盖 `token_hash`，旧 Token 立即失效；禁用 Token = `token_status='disabled'`；删除 Token = `token_hash=NULL, token_status='none'`；禁用用户使全部 Token 失效。
- 客户端 Token 存 `$DSH_HOME/storages/dsh-ccteamtask/kv.json` 的 `dsh-ccteamtask:auth = {baseUrl, token}`，封装在 `src/client/auth/tokenStore.ts`；输入框 `type=password`；提供清除入口；401 自动清 Token 并回到未登录工作台（默认待办提醒）；HTTPS 部署。

### 7.4 引导与管理

- 首个系统管理员：`ccteamtask/` 目录执行 `python -m app.cli init-admin --name <名字>`，打印 Token 一次；已有管理员则拒绝。`reset-admin` 仅服务器执行。
- 系统管理员管理：创建用户并生成 Token、改角色/改名、禁用/启用、软删除用户、生成/重置/禁用/启用/删除 Token。
- 约束：不得禁用/删除/降级最后一个 active 系统管理员；删除仍负责未归档任务的用户返回 409。
- 所有用户/Token 管理操作写 `audit_log`（`entity_type='user'`）。

### 7.5 帮助与反馈

- **帮助文档**：全局唯一文档，所有已认证用户可查看；仅系统管理员可上传 `.md`/`.markdown` 文件或手工编辑保存。前端读取本地文件文本进入编辑区预览，确认保存后经 `PATCH /api/v1/admin/help` 写入；服务端校验标题 1–200 字符、正文 1–200000 字符，去空白非空，无变化不增 `rev`/不写审计；更新写 `help.update` 审计（标题变化与内容长度变化，不保存整篇 Markdown）。前端按登录用户本地缓存最近一次读取或保存的帮助文档（`kv.json` 键 `dsh-ccteamtask:help-doc:u<userId>`）：每次打开帮助页面先展示缓存，在线时检查服务端是否更新，有变化才刷新缓存与展示；未连接后端或请求失败时展示上次缓存内容，不提供离线保存。
- **反馈留言**：所有已认证用户可提交标题（1–200）与正文（1–5000）、查看全部未删除留言；作者可修改自己的留言（已关闭仍可修改，状态不变）；仅系统管理员可关闭、重新打开、软删除；删除后从列表隐藏且后续操作返回 404。列表按 `created_at DESC, id DESC` 排序，支持分页（默认 10，最大 100）及关键字（标题/正文）、提出人（姓名快照）、UTC 日期闭区间、状态检索；LIKE 特殊字符按字面匹配。
- **数据与事务**：`help_document`（单行 `id=1`）与 `feedback` 表由 `005_help_feedback.sql` 创建，`audit_log` 实体类型扩展 `help`/`feedback`；写操作同事务完成权限、修改、全局 `rev` 自增与审计；反馈为软删除。帮助/反馈不进入 GitLab 迁移快照，整库 SQLite 备份包含新表。
- **展示规则**：工作台所有位置展示系统管理员姓名时统一使用“系统管理员”代称；后端 DTO 与前端展示层同时脱敏，用户管理编辑系统管理员姓名时输入框不回显原名。

---

## 第八章 权限模型

### 8.1 定义（唯一实现：`ccteamtask/app/permissions.py`）

- `own(u,t) ≡ t.owner_id = u.id`
- `under(u,t) ≡ t 的祖先链上存在 a 使 own(u,a)`
- `isRoot(t) ≡ t.parent_id IS NULL`

祖先链由服务端递归 CTE 查询；前端用缓存计算仅用于按钮显隐。

### 8.2 权限矩阵

| 操作 | system_admin | task_admin | task_owner |
|---|---|---|---|
| 查看未删除任务/历史 | 全部 | 全部 | 全部 |
| 新建根任务 | ✅ | ✅ | ❌ |
| 新建子任务（父 p） | ✅ 任意父，可指定任意 active 非管理员负责人 | `own(u,p) ∨ under(u,p)`，可指定任意 active 非管理员负责人 | 同左 |
| 修改 t | ✅ | `isRoot(t) ∨ own(u,t) ∨ under(u,t)` | `own(u,t) ∨ under(u,t)` |
| 指派负责人 `/assign` | ✅ | 同修改 | 同修改 |
| 移动任务 `/move` | ✅ 任意任务与任意上级/根 | 同修改且对新上级可建子任务（移到根需可建根任务） | 同左，且不能移到根 |
| 删除 t（整子树软删） | ✅ | 同修改 + 整树检查 | 同修改 + 整树检查 |
| 恢复 t | ✅ | 同删除 | 同删除，且父任务未删除 |

### 8.3 补充规则

1. 任何创建/指派指定的负责人必须是 `status='active' ∧ role != 'system_admin'`，否则 422。
2. 任务负责人创建子任务不强制 `owner_id = 自己`，责任范围内可指定任意合法负责人。
3. 任务管理员可管理所有根任务节点本身；根任务后代需 `own/under`。
4. 已删除任务除恢复外一律拒绝。
5. 系统管理员不被指派为负责人。
6. 普通用户不能通过请求体伪造 `user_id` 或角色；身份来自 Token。
7. 责任范围必须根据服务端数据库最新关系计算。

### 8.4 整树删除/恢复权限

- 删除/恢复以整棵子树为单位，同一事务。
- 系统管理员：任意子树。
- 任务管理员：删除根任务允许整树归档，审计 `note` 记录影响数量；删除非根任务要求子树每个节点满足 `canModify`，任一不满足整体 403。
- 任务负责人：子树每个节点都必须在其责任范围内，任一不满足整体 403。
- 恢复权限同删除；父任务仍删除时恢复返回 409。

### 8.5 权限校验流程

```text
收到 API 请求
  → 验证 Access Token（401）
  → 获取用户当前身份与角色（实时读库）
  → 检查用户状态 active（401）
  → 检查目标任务状态（已删除除恢复外 404/403）
  → 检查角色操作权限（403）
  → 检查任务责任范围（403）
  → 检查业务状态与乐观锁（409）
  → 事务：修改 + rev 自增 + 审计
  → 返回结果
```

---

## 第九章 任务流程

### 9.1 任务状态

业务 `status` 沿用个人版枚举值（中文值，展示走 `t()`）。**无** `sign_status`、`pending`、`rejected`。

### 9.2 创建

- 默认 `owner_id = 创建者`；有权限时可指定任意 active 非管理员用户为负责人。
- 根任务：系统管理员、任务管理员可建。
- 子任务：系统管理员任意父；任务管理员/任务负责人在责任范围内可建，可指定任意合法负责人。
- 创建检查：父任务存在、父任务未归档、权限范围、负责人合法、生成 `code`、建立父子关系、初始化 `rev`、写审计；全部同一事务。

### 9.3 指派负责人

唯一入口：`POST /api/v1/tasks/:id/assign`，body `{base_rev, owner_id}`。校验权限、新负责人合法、乐观锁；写审计 `action='assign'`，`changes={"owner_id":[旧,新]}`，`rev+1`。

### 9.4 修改

`PATCH /api/v1/tasks/:id`，body `{base_rev, 白名单字段}`。

- 不得直接修改 `id / code / creator_id / parent_id / deleted_* / rev / 审计字段`。
- 负责人变更必须走 `/assign`；上级任务变更必须走 9.4.1 `/move`。
- 事务：读当前行 → 计算 before/after → 校验权限 → 写 `audit_log` → 更新行 `rev+1` → 乐观锁 `WHERE id=? AND rev=?`。
- 版本不一致返回 409 并附最新行。

### 9.4.1 移动任务

唯一入口：`POST /api/v1/tasks/:id/move`，body `{base_rev, parent_id}`（`parent_id=null` 表示移到根任务）。校验：

- 目标任务未归档；目标不存在/已归档返回 404 `task_not_found`。
- 新上级存在且未归档：不存在 404 `parent_not_found`，已归档 409 `parent_archived`；禁止移入自身或后代，返回 409 `invalid_parent`。
- 权限：需可修改目标且对新上级可建子任务（`can_create_child`）；移到根任务需可建根任务（`can_create_root`）；否则 403 `forbidden`。
- 乐观锁：`base_rev` 不匹配 409 `rev_conflict` 并附最新任务；与当前上级相同则无变化直接返回，不自增 `rev`、不写审计。
- 成功：仅更新目标任务 `parent_id`（整棵子树随根节点移动），自增 `rev`（全局 `meta.rev` 同增一次），写 `update` 审计 `changes={"parent_id":[旧上级ID,新上级ID]}`；不自动修改任务 ID `code`，不级联子任务 ID。事务边界与错误码遵循 8.5、9.4。

### 9.5 归档（软删除）

`DELETE /api/v1/tasks/:id`，body `{base_rev}`。整棵子树同一 `delete_batch`（UUID），归档阶段不物理删除；审计记一条，`note` 写影响数量；整树权限检查见 8.4。

### 9.6 恢复与彻底删除

`POST /api/v1/tasks/:id/restore`，body `{base_rev}`。按 `delete_batch` 恢复整批；父任务仍删除时返回 409；整树权限检查同删除。

`DELETE /api/v1/archive/:id`，body `{base_rev}`。仅允许彻底删除已归档任务，权限同归档/恢复；仅物理删除目标本身及其全部已归档后代（后代优先）；删除子任务不影响父任务与兄弟任务，删除父任务一并删除其下全部子任务；校验 `base_rev`，自增全局 `rev` 并写一条 `purge` 审计（含影响数量），审计本身保留；未归档返回 409 `task_not_deleted`。

### 9.7 完成

不设单独 `/complete`，通过 `PATCH` 业务 `status` 到完成值，需权限并审计。

### 9.8 审计与对比

- create / update / assign / archive / restore 写 `audit_log`；`update` 的 `changes` 只含实际变化字段（服务端 `/move` 写 `{"parent_id":[旧,新]}`）。
- `GET /tasks/:id/history` 按时间倒序；抽屉“历史”以“字段｜修改前｜修改后｜操作人｜时间”展示。负责人变更存 id，展示查目录；已删除用户显示快照名；上级任务变更展示字段「上级任务」（前后值显示任务内部 ID）。

### 9.9 并发

- 写请求带 `base_rev`（含 `/assign`、`/move`）；`task.rev != base_rev` 返回 409 并附最新行。
- 客户端用最新行刷新缓存，提示“已被他人修改”，保留草稿供重提；v1 不自动合并。
- 权限校验基于服务端当前状态与任务关系。

---

## 第十章 API 设计

统一前缀 `/api/v1`，JSON，除 `/health` 外均需 `Authorization: Bearer <token>`。

| 方法 路径 | 说明 | 权限 |
|---|---|---|
| `GET /health` | 健康检查 | 无 |
| `GET /api/v1/me` | 当前用户 `{id,name,role}`，验证 Token | 全部 |
| `GET /api/v1/users?assignable=true` | 用户目录；`assignable` 返回 active 非 system_admin | 全部 |
| `POST /api/v1/admin/users` `{name,role}` | 创建并返回一次性 Token | system_admin |
| `PATCH /api/v1/admin/users/:id` `{name?,role?,status?}` | 改名/角色/禁用启用 | system_admin |
| `DELETE /api/v1/admin/users/:id` | 软删除用户 | system_admin |
| `POST /api/v1/admin/users/:id/token/reset` | 重置并返回一次性 Token | system_admin |
| `POST /api/v1/admin/users/:id/token/disable` | 禁用 Token | system_admin |
| `POST /api/v1/admin/users/:id/token/enable` | 启用 Token | system_admin |
| `DELETE /api/v1/admin/users/:id/token` | 删除 Token | system_admin |
| `GET /api/v1/admin/audit?entity_type=user` | 用户管理审计 | system_admin |
| `GET /api/v1/tasks?since=<rev>` | 增量，含 deleted 墓碑；`since=0` 返回未删除全量 | 全部 |
| `POST /api/v1/tasks` | 创建，可含 `owner_id`；默认创建者 | 权限矩阵 |
| `PATCH /api/v1/tasks/:id` | `{base_rev, 白名单字段}` | 权限矩阵 |
| `POST /api/v1/tasks/:id/assign` | `{base_rev, owner_id}` | 权限矩阵 |
| `POST /api/v1/tasks/:id/move` | `{base_rev, parent_id}`（null 为根） | 权限矩阵 |
| `DELETE /api/v1/tasks/:id` | `{base_rev}` 整子树软删 | 权限矩阵 + 整树检查 |
| `POST /api/v1/tasks/:id/restore` | 恢复整批 | 权限矩阵 + 整树检查 |
| `DELETE /api/v1/archive/:id` | `{base_rev}` 彻底删除归档任务子树（目标及其已归档后代） | 权限矩阵 + 整树检查 |
| `GET /api/v1/tasks/:id/history` | 操作历史与字段对比 | 全部 |
| `GET /api/v1/archive` | 已删除任务，按权限过滤 | 全部 |

**通用约定**：
- 响应任务 DTO 驼峰；永不返回 Token 字段（除一次性明文）。
- 错误：`401` Token 无效/用户禁用；`403` 无权限；`404`；`409` 并发或业务冲突；`422` Pydantic 校验失败。错误体 `{error:{code,message}}`，`code` 稳定英文码供 i18n。
- CORS：`CORS_ORIGINS` 白名单；正确处理 `OPTIONS`，允许 `Authorization, Content-Type`。宿主网关阻断跨域时优先同源反向代理，不用 query token。
- 配置环境变量：`PORT`、`DB_PATH`、`CORS_ORIGINS`。
- 写接口必须服务端参数校验；操作者身份只来自 Token。
- 写操作必须校验责任范围、乐观锁、审计；业务数据与审计同事务提交。
- 错误响应不得泄露 Token、数据库路径及内部敏感信息。

---

## 第十一章 前端设计

### 11.1 视图

| 视图 | 要点 |
|---|---|
| 登录 | 服务地址 + Token（`type=password`）→ `GET /me` → 保存 `identity` → 加载 `users/u<userId>/personal.json` 与 `team-cache.json` → 全量拉取团队任务 |
| 团队台账 | 复刻个人台账页全部功能：复用个人版树形虚拟表格/筛选/列偏好/页面设置/标签/完成弹窗/日志与导入导出；18 列映射团队字段，业务字段行内编辑走 API + `base_rev`；负责人列显示用户名且只读（经指派变更）；上级任务在编辑抽屉经专用 `/move` 移动（不自动改任务 ID、不级联子任务 ID）；勾选批量操作为批量归档（软删除）；按钮可用性由前端权限提示决定，服务端为准；无待签收胶囊、无蓝字 |
| 待办提醒 | 聚合团队台账与个人台账的叶子任务（团队任务来自团队缓存）；工具栏提示语前提供“团队 / 本人”单选筛选（默认团队=负责人为所有人，本人=负责人为当前登录用户，作用于全部分类并同步影响顶部提醒栏统计）；分类可通过提醒页工具栏独立“分类设置”弹窗按当前用户本地配置：内置本周待完成/下周待完成/已延期未完成/本周已完成支持改名、显隐、排序与恢复默认（不可删除），自定义分类复用高级筛选条件且仅命中双台账叶子任务、允许重复命中；各分类表首列“任务来源”区分团队台账/个人台账；团队任务编辑复刻团队台账页（在线且有权限时行内编辑、完成弹窗、团队任务抽屉新增子任务/编辑，写操作经服务端 API 并处理 409 冲突，无权限或离线只读）；各分类表头支持按任务ID/负责人/计划完成/实际完成/延期/工时排序（默认计划完成升序、各分类独立）；个人任务保持行内编辑、列设置与页面设置；页面设置弹窗内提供“顶部统计与提醒”配置区，顶部栏统计项（今日/本周/本月/本季度/本年度待办与完成、今日/本周/本月/本季度/本年度工时合计、延期任务共 16 项多选，合并双台账叶子任务，工时合计按实际完成日期汇总已完成叶子任务）与提醒头/提示按钮（标题 ≤10 字、待办/完成文字、日/周/月/季度/年度重置周期，支持增删、恢复默认与 ↑ ↓ 调整统计项/提醒头/按钮显示顺序）按当前用户本地配置生效 |
| 个人台账 | 保留既有 18 列树形台账功能，任务新增持久化字段 `history`（历史信息）记录精简修改动作（`YYYY-MM-DD HH:mm 修改 字段：旧→新；…`，空值显示「空」、文本超 12 字截断，覆盖行内编辑、完成补填弹窗、编辑抽屉保存、删除标签联动与对话助手确认修改）；最右新增只读「历史信息」列（显示最新一条、悬停看全部）并在编辑抽屉底部展示完整历史（最新在前）；`history` 随 17 个持久化字段参与导入导出与个人 GitLab 同步，旧文件缺失按空串兼容；团队台账与待办提醒列结构不变 |
| 台账助手（原个人台账助手） | 主面板底部常驻对话区，样式与交互对齐 DSH 原生对话框：圆角输入卡片（附件“+”按钮、模型选择器、圆形发送/停止按钮、自适应输入框）、用户气泡、助手 Markdown 渲染、原生审批卡片与技能菜单；模型选择器通过注入桥接订阅宿主 `modelDirectories` 服务，支持提供方分组、模型搜索、推理等级、刷新/加载/失败重试与失败提示，模型始终通过宿主会话模型目录选择；提示词采用全量摘要常驻 + 按意图相关任务/核心字段清单/条件匹配摘要/最近更新兜底 + 变化字段级增量，不默认提交全量台账明细，截断时强制批量/全量操作先让用户缩小范围；双台账支持：个人台账继续本地确认写入，团队台账可查询并执行创建/修改字段/批量修改/指派/移动上级/归档（软删除），团队动作带 `ledger:"team"` 经用户确认后调用服务端 API、受服务端权限与 409 校验；团队写操作需登录且在线，离线只读；恢复/彻底删除、任务类型与用户管理不在助手范围 |
| 任务抽屉 | 编辑业务字段；编辑模式下上级任务可选（选项过滤自身与后代及无权限上级，选择新上级后按新上级同步任务类型并重算任务ID输入框建议值，选根保留当前类型按根规则重算；保存时先经 `/move` 移动再 PATCH 其余字段，移动接口不自动改任务ID、不级联子任务ID；保存成功后关闭抽屉，失败不关闭并显示错误信息）；负责人只读，通过“指派”按钮打开 AssignModal；历史页签展示字段级前后对比 |
| 指派弹窗 | `GET /users?assignable=true` 下拉；提交 `/assign`；冲突 409 保留草稿并提示刷新 |
| 归档 | 合并展示团队台账与个人台账归档任务（首列“任务来源”徽标区分）；团队支持历史、恢复与彻底删除，个人支持按归档批次恢复与彻底删除 |
| 用户管理 | 仅 system_admin 可见；用户列表、创建/重置 Token 一次性弹窗（提示立即复制）、Token 禁用/启用/删除、用户禁用/删除/改角色 |
| 备份恢复 | 仅 system_admin 可见，位于“用户管理”之后；数据库手工备份/恢复、自动备份计划只读展示、备份列表、操作记录详情（含迁移恢复字段）；GitLab 数据迁移本地配置/测试连接/备份到固定文件/提交历史查看，支持完全覆盖、合并导入、选择覆盖（用户资料/任务与任务类型/审计日志）预览与确认恢复；GitLab Token 仅存当前管理员本地 |
| 帮助与反馈 | 始终位于标签栏最后；帮助子页展示单个全局 Markdown 文档（`MarkdownText` 安全渲染），按登录用户本地缓存并在每次打开帮助子页时在线检查更新、有变化才刷新（离线展示上次缓存），系统管理员可上传 `.md`/`.markdown` 到编辑区预览后保存或手工编辑（保存同步更新缓存），其他用户只读；反馈子页支持提交标题/正文、分页查看全部留言、按关键字/提出人/日期/状态检索、作者行内修改自己的留言；系统管理员可关闭/重新打开/删除（删除二次确认）；未登录显示登录提示，离线禁用写操作 |
| 我的台账（已移除） | 原“我的台账”Tab 页及视图已按需求删除；`taskExt` 仅保留既有本地数据，不再提供界面读写 |

### 11.2 启动、同步与离线

- 启动：若 `auth` 与 `identity` 均存在，先打开两库渲染；异步 `GET /me` 校验并刷新 `identity`。401 清 `auth`、`identity`，关闭两库，打开本地 `u0` 库并回到未登录工作台（默认待办提醒）；网络失败保留个人台账可用，团队台账只读并提示过期；无有效凭据时打开本地 `u0` 库并进入未登录工作台，默认展示待办提醒，不自动弹出登录框，点击顶部提醒栏统计行或团队台账页的登录按钮才弹出登录框。
- 同步：登录后 `since=0` 全量写 `teamTasks` 记 `kv.lastRev`；每 30s 及窗口 `focus` 拉 `GET /tasks?since=lastRev`；`deleted` 行从缓存移除；写成功用响应更新缓存。
- 离线：个人台账可读写个人库；团队缓存只读，写操作需在线；帮助文档展示上次本地缓存。台账助手离线时可基于团队缓存做只读查询，不能执行团队写操作；未登录时不读取/发送团队缓存。

### 11.3 我的台账（已移除）

- 原“我的台账”Tab 页、`MyLedgerView` 视图及相关测试用例已按需求删除。
- 个人任务统一在“个人台账”中维护；团队任务统一在“团队台账”中维护。
- `taskExt` 本地扩展仅保留数据结构与既有本地数据（不迁移、不删除、永不上传），不再提供界面查看/编辑/清理。

### 11.4 类型生成

`npx openapi-typescript http://localhost:8000/openapi.json -o dsh-ccteamtask/src/client/api-types.ts` 生成前端类型，不手写共享 TS 类型。

### 11.5 Token 与身份存储

- `kv.json` 中 `dsh-ccteamtask:auth` 与 `dsh-ccteamtask:identity`，封装在 `dsh-ccteamtask/src/client/auth/tokenStore.ts`，唯一接触 Token 的文件。
- 输入框 `type=password`，提供显示/隐藏与清除入口。
- Token 不得进入 URL query、`console.log`、错误上报、`fetch` query 参数。
- 用户数据渲染依赖 React 默认转义，不使用 `dangerouslySetInnerHTML`。
- 401 自动清 Token 与 identity 并回到未登录工作台。

---

## 第十二章 安全要求

### 12.1 身份安全

Token 使用安全随机数生成；数据库不保存明文；禁止日志记录完整 Token；禁用 Token/用户后立即失效；所有团队写请求必须认证。

### 12.2 权限安全

权限必须在服务端执行；不信任前端传入的角色与操作者 ID；不允许直接修改 `owner_id` 绕过 `/assign`；不允许绕过审计；不允许通过构造请求突破责任范围。

### 12.3 服务安全

生产环境使用 HTTPS；数据库文件只由服务进程及授权运维访问；配置与日志不得含 Token 明文；初始化管理员凭证安全处理；错误日志不输出敏感凭证；具备数据库备份与恢复能力：仅系统管理员可通过 API 手工备份、上传离线 `.db` 备份（`multipart/form-data` 的 `file` 字段，上限 512 MB，校验后落盘并记 `trigger=upload`）、整库恢复并查看详细操作记录，默认每日 04:00 自动在线备份到数据库同级 `backup/YYYY-MM/`（`.env` 可配置开关、时间、目录与保留天数，默认保留 30 天并在成功自动/手工备份后清理超期备份、始终保留最新至少 1 份，设为 0 关闭），恢复前自动生成安全备份且不得泄露服务器路径；备份文件含 Token 哈希，需与数据库同等权限保护；整库恢复后服务端 `rev` 可能回退，客户端需全量同步团队缓存。GitLab 团队业务数据迁移接口同样仅系统管理员可访问：支持读取本地离线迁移快照 JSON（不连接 GitLab）与 GitLab 历史提交恢复，快照导出/接受均严格校验结构、校验和与引用（校验和数值规范化并兼容旧版浮点校验和，见公共决策 `0003`），严禁包含或接受任何 Token 凭据字段；恢复使用独占门控并先生成 `pre_restore` 安全备份；GitLab Token 仅保存在管理员浏览器本地，后端不接收、不记录；GitLab 快照文件仍含用户资料、任务与审计，需按团队数据敏感级别限制仓库访问范围。

---

## 第十三章 异常处理

| 场景 | 处理 |
|---|---|
| Token 无效 / 已禁用 / 用户已禁用 | 401 |
| 用户无操作权限 | 403 |
| 任务不存在 | 404 |
| 任务已归档 | 普通修改拒绝 |
| 父任务已归档 | 禁止新建子任务 |
| 负责人不存在 / 已禁用 / 是系统管理员 | 422 拒绝 |
| 修改版本冲突 | 409 |
| 子树部分节点无权限 | 整体失败 403 |
| 恢复时父任务仍删除 | 409 |
| 数据库事务失败 | 回滚全部业务修改 |
| 审计写入失败 | 回滚对应业务操作 |
| 服务端不可用 | 团队台账提示连接异常并只读，个人台账继续可用 |
| 旧浏览器数据存在 | 旧 IndexedDB/localStorage 不读取、不删除、不迁移，README 说明 |

---

## 第十四章 第一版功能范围

### 14.1 必须实现

| 模块 | 功能 |
|---|---|
| 服务端 | `ccteamtask/` 独立 FastAPI 服务 |
| 数据库 | SQLite（`ccteamtask/data/ccteamtask.db`） |
| 身份认证 | Access Token（`cct_` 前缀） |
| 用户管理 | 创建、修改、禁用、启用、软删除 |
| Token 管理 | 生成、禁用、启用、重置、删除 |
| 角色管理 | 三种固定角色 |
| 团队任务 | 查询、新建、修改 |
| 任务树 | 父子关系及责任范围 |
| 权限控制 | 角色权限 + 责任范围 |
| 指派 | `/assign` 变更负责人 |
| 操作审计 | 修改前后字段级对比 |
| 任务删除 | 软删除、整树归档、恢复 |
| 并发控制 | 乐观锁 `rev` |
| 个人台账 | 功能与交互保留；个人库全新设计，数据不迁移 |
| 个人扩展 | `taskExt` 本地扩展 |
| 本地两库 | `users/u<userId>/personal.json` 与 `team-cache.json`，按 userId 隔离 |
| 离线启动 | identity 缓存，服务不可用时个人台账可用 |
| 部署 | 独立服务部署说明 |
| 测试 | 权限、流程、兼容性测试 |

### 14.2 明确不实现

多团队/多租户、部门组织架构、OAuth/SSO/LDAP、自定义角色、复杂审批、消息推送、邮件短信、WebSocket、多人实时编辑、Redis、消息队列、微服务、多实例高可用、依赖编排系统的多副本/水平扩容架构、服务端 AI Agent、团队 GitLab 双向同步与服务端 GitLab 集成（团队台账仅支持客户端单向推送备份）、复杂统计平台、自动化调度、**分发/签收/拒绝流程**、待签收状态、蓝字计划时间、团队任务下的个人子任务、旧个人数据迁移。

---

## 第十五章 开发实施计划

### M0 双模块脚手架
- 目标：`dsh-ccteamtask/` 插件骨架完成并能构建；`ccteamtask/` FastAPI `/health` 可启动；根 README/AGENTS。
- 验收：`dsh-ccteamtask/node build.mjs` 产出 `lib/client.js`；侧栏出现“团队任务台账”入口；`GET /health` 返回 200。

### M1 后端用户与认证
- 目标：SQLite 迁移、CLI 初始化管理员、Token 生成/校验/禁用/重置/删除、用户管理 API、审计。
- 验收：CLI 建管理员；有效/无效/禁用/重置/用户禁用测试通过；Token 仅存哈希；最后一个管理员保护生效。

### M2 权限 + 任务 CRUD + 审计 + 软删除
- 目标：`ccteamtask/app/permissions.py` 表驱动单测；任务树、`code`、`rev`、`delete_batch`；CRUD、归档、恢复、历史。
- 验收：权限矩阵全部单元格测试通过；整树删除/恢复；乐观锁 409；审计只含变化字段。

### M3 创建指定负责人 + `/assign`
- 目标：创建时指定负责人；`/assign` 权限、审计、乐观锁；测试。
- 验收：创建/指派给 system_admin 或禁用用户 422；`/assign` 后旧负责人失去 `own` 权限（除非仍因祖先覆盖）。

### M4 前端登录、两库、团队台账、抽屉历史、增量同步
- 目标：个人台账默认首页、登录按钮弹窗、`users/u<userId>/personal.json` 与 `team-cache.json` 两库（未登录使用 `u0`）、identity 缓存、`since` 增量、任务表格、任务抽屉、历史页签。
- 验收：首次打开默认展示待办提醒且不自动弹出登录框（点击登录按钮才弹出）；401 回到未登录工作台（默认待办提醒）；离线可读团队缓存、个人台账可用；写成功更新缓存；切换 Token 看不到上一用户两库数据；旧浏览器数据不读取。

### M5 指派弹窗、归档、用户管理
- 目标：AssignModal、ArchiveView、UsersAdminView、Token 一次性弹窗。
- 验收：手动验收清单覆盖指派、归档恢复、用户与 Token 管理。

### M6 我的台账（已移除）
- 原“我的台账”Tab 页及视图已按需求删除；`taskExt` 仅保留既有本地数据。
- 验收：个人数据不上传；个人台账功能正常；团队服务不可用时个人台账可用。

### M7 收尾
- 目标：文档、CHANGELOG、备份说明、完整测试。
- 验收：全部自动化测试通过；README/部署/API 文档完整；README 明示旧个人数据不迁移。

每阶段结束按固定格式汇报：阶段目标、完成内容、新增/修改文件、核心实现、测试执行与结果、遗留问题、是否满足验收、下一阶段计划。未满足验收不进入下一阶段。

---

## 第十六章 核心测试场景

### 16.1 认证
有效 Token 成功；无效/禁用/已撤销 Token 401；用户禁用使全部 Token 失效；重置后旧 Token 401；普通用户访问管理 API 403。

### 16.2 权限
系统管理员/任务管理员建根任务成功；任务负责人建根任务拒绝；任务管理员/任务负责人在责任范围内建子任务成功并可指定任意 active 非管理员负责人，范围外拒绝；任务负责人修改自己/后代成功，修改父/兄弟拒绝；系统管理员修改任意任务成功；任务管理员修改责任范围外普通任务拒绝；普通用户查看团队任务成功。

### 16.3 指派
权限内指派成功；指派给 system_admin 或禁用用户 422；指派后旧负责人失去 `own` 权限（除非仍因祖先覆盖）；审计 `assign` 记录 `changes`。

### 16.4 审计
创建/修改/指派/归档/恢复生成记录；修改只含变化字段；审计不可通过普通 API 修改或删除。

### 16.5 归档
无子任务归档成功；含子任务整树同 batch 归档；子树任一节点无权限整体失败；归档任务可查可恢复；父仍删除时恢复 409；已归档任务新建子任务拒绝；归档任务普通修改拒绝；已归档任务可彻底删除（删除父任务连同其下全部已归档后代，删除子任务仅影响该子任务子树），未归档任务彻底删除 409、无权限 403、过期 `base_rev` 409，删除后写 `purge` 审计并释放任务ID占用。

### 16.6 并发
两用户同时修改同一任务：一个成功，一个 409；事务失败回滚；审计失败整体回滚；归档期间并发修改不产生不一致；负责人变化与修改并发不允许旧负责人越权。

### 16.7 个人与本地库
个人台账功能正常；新建/修改个人任务正常；团队服务不可用个人台账仍可用；团队任务归档不物理删除 `taskExt`（“我的台账”Tab 已移除，`taskExt` 仅保留既有本地数据且不上传）；切换 Token 看不到上一用户两库数据；旧浏览器数据不被读取；前端持久化仅写入 `$DSH_HOME/storages/dsh-ccteamtask/`。

### 16.8 数据库备份与恢复
仅系统管理员可访问备份/恢复接口；手工备份生成按月分目录的有效快照并记录详情；修改数据后恢复备份可回滚且自动生成 `pre_restore` 安全备份；不存在/越界/损坏/缺表/高版本备份被拒绝且活动库不变；旧版本备份可在暂存副本迁移后恢复；恢复期间在途请求完成、新请求等待且无需重启；备份/恢复操作记录在整库恢复后仍保留；自动备份默认每日 04:00，可通过配置调整或关闭；旧备份默认保留 30 天，成功自动/手工备份后清理超期备份、保留最新至少 1 份并将删除记录写入操作明细，保留天数设为 0 时关闭清理。前端仅系统管理员可见“备份恢复”标签，可手工备份/恢复并展开查看操作详情。

### 16.9 GitLab 数据迁移备份与恢复
仅系统管理员可访问迁移接口与页面；导出快照包含用户资料（不含 Token 凭据）、任务（含归档）、任务类型、审计日志、版本号与 SHA-256；GitLab 配置与 Token 仅保存在当前管理员浏览器本地；浏览器可将快照提交到固定文件并从提交历史查看/恢复任意版本；恢复支持完全覆盖、合并导入、选择覆盖（按数据域勾选），支持校验预览、安全备份、缺失用户拒绝、当前管理员 Token 失效提示；恢复后任务/审计/用户按约定映射，快照外任务归档、用户软删除并清 Token，`rev` 单调递增且客户端增量同步可感知恢复与归档；无效/篡改/高版本/含凭据快照被拒绝且数据库不变；操作记录包含迁移恢复详情。

---

## 第十七章 最终交付要求

### 17.1 软件
1. `dsh-ccteamtask/` 完整 DSH 团队任务台账插件。
2. `ccteamtask/` 独立运行的后端。
3. SQLite 初始化与迁移机制。
4. 用户及 Token 管理功能。
5. 团队任务完整业务功能。
6. 个人台账功能保留（个人库全新设计，旧数据不迁移）。

### 17.2 文档
根 `README.md`（含旧个人数据不迁移说明）、`ccteamtask/README.md` 部署说明、数据库设计说明、API 接口说明、用户与 Token 管理说明、角色权限说明、任务生命周期说明、开发及构建说明、测试报告、`CHANGELOG.md`。

### 17.3 质量
Python 类型检查、前端构建、后端构建、自动化测试通过；核心权限、任务流转、个人台账兼容测试通过；无数据丢失风险；无已知越权漏洞；服务端可独立部署。不得以接口定义完成、页面展示完成或文档编写完成作为功能完成依据，必须通过实际代码和测试证明。

---

## 第十八章 AI 编程 Agent 执行规则

### 18.1 开发前
先读：根 `README.md`、`AGENTS.md`、现有开发规范、`dsh-ccteamtask/src/client/db.ts`、`compute.ts`、`filter.ts`、`options.ts`、`i18n.ts`、`views/`、`build.mjs`、`cordis.patch.yml`、`index.js`、现有测试。以真实代码为准，不按本文档猜字段。

### 18.2 开发中
按阶段推进，每阶段先分析再改代码；优先复用现有实现；保持个人功能兼容；新增功能必须有测试；数据库变更必须有迁移；权限功能必须有服务端测试；数据修改必须有审计；设计冲突先分析说明；不得降低测试标准掩盖问题。

### 18.3 设计冲突处理
先指出冲突、涉及代码与数据结构、对个人功能影响、最小改造方案；保留既有有效功能；未经确认不做破坏性重构。

### 18.4 禁止事项
不得擅自增加业务功能；不得改变三个角色定义；不得改变责任范围继承规则；不得允许系统管理员成为任务负责人；不得将个人任务与团队任务混合存储；不得物理删除团队任务/用户；不得省略操作审计；不得绕过服务端权限校验；不得在服务端明文存储 Token；不得为了架构整洁重写整个个人插件；不得引入第一版排除的复杂基础设施；不得引入分发、签收、拒绝、待签收、蓝字、多 Token、SQLAlchemy、Redis、多节点高可用、依赖编排系统的多副本/水平扩容架构；不得打开、迁移或删除旧个人库。

### 18.5 服务端是唯一权威
客户端禁止绕过 API 直接写团队数据；前端权限提示只用于 UI；权限判断只在 `ccteamtask/app/permissions.py` 实现，路由/服务层调用它，不得别处重复分支。

### 18.6 高风险区域
`ccteamtask/app/db.py` 迁移、`ccteamtask/app/permissions.py`、`task_service.py` 事务、`auth.py`、`dsh-ccteamtask/index.js` 宿主存储路由、`dsh-ccteamtask/src/client/hostStorage.ts` 与 `db.ts` 文件持久化、`tokenStore.ts` 的 identity 离线逻辑、`build.mjs` external 列表与槽位注册、`cordis.patch.yml` 与插件 id 四处一致。

---

## 附录 A：已确认关键设计决策

| 编号 | 事项 | 决策 |
|---|---|---|
| D01 | 整体架构 | 尽可能简单，必要功能优先 |
| D02 | 团队数据 | 服务端集中存储 |
| D03 | 个人数据 | 本地 DSH 家目录文件存储，个人库全新设计，旧浏览器数据不迁移 |
| D04 | 身份认证 | 个人 Access Token，前缀 `cct_` |
| D05 | 用户角色 | system_admin / task_admin / task_owner |
| D06 | 权限模式 | 角色权限 + 任务责任范围 |
| D07 | 责任范围 | 负责节点及全部后代任务 |
| D08 | 负责人变更 | 仅创建指定或 `/assign` |
| D09 | 分发签收 | v1 不做 |
| D10 | 审计 | 字段级 diff，只追加 |
| D11 | 删除 | 软删除整树，可恢复 |
| D12 | 并发 | 乐观锁 `rev` + 事务 |
| D13 | 服务端 | Python 3.12 + FastAPI + Pydantic v2 + sqlite3 同步 + python-multipart（仅备份上传表单解析，见公共决策 `0003`） |
| D14 | 查询层 | 原生 SQL，不引入 ORM |
| D15 | 部署 | 团队内服务器独立部署，单进程单副本；支持本地/Docker/K8s 部署载体与离线发布（见 `ccteamtask-0001`） |
| D16 | 前端 | 基于既有个人台账能力构建，独立安装 |
| D17 | 团队缓存库 | `users/u<userId>/team-cache.json` |
| D18 | 个人扩展 | `taskExt` 本地存储、永不上传；“我的台账”Tab 已移除，仅保留既有数据 |
| D19 | Token 存储 | 宿主 `kv.json` 封装，HTTPS |
| D20 | 个人子任务 | v1 不做 |
| D21 | 多租户 | 不实现 |
| D22 | 实时推送 | 不实现 |
| D23 | 复杂审批 | 不实现 |
| D24 | 命名 | 前端目录 `dsh-ccteamtask/`，后端目录 `ccteamtask/`，显示名“团队任务台账” |
| D25 | 个人库 | `users/u<userId>/personal.json`，按 userId 隔离，全新设计 |
| D26 | 离线启动 | `kv.json` 存 identity 快照，服务不可用时个人台账可用 |
| D27 | 旧浏览器数据 | 旧 IndexedDB/localStorage 与旧个人库不读取、不迁移、不删除 |

---

## 附录 B：开发优先级

**P0 必须完成**：后端服务、身份认证、三角色权限、责任范围、任务 CRUD、指派、修改历史、归档恢复、个人台账功能、服务端安全、本地两库与离线启动。

**P1 第一版配套**：用户管理界面、Token 管理界面、任务历史界面、版本冲突提示、部署与备份说明、完整自动化测试。

**P2 后续再考虑**：消息通知、更丰富统计、实时更新、多团队、组织架构、复杂权限管理、分发签收流程（如未来重新引入）、旧个人数据迁移工具。

P2 内容不得提前占用第一版开发资源。