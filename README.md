# ccteamtask — 团队任务台账

团队任务台账由 DSH 前端插件 `dsh-ccteamtask` 与独立后端 `ccteamtask` 组成，在个人任务台账插件（[snipercai/dsh-task-ledger](https://github.com/snipercai/dsh-task-ledger)）的基础上增加团队协作能力。

- GitHub 仓库：<https://github.com/snipercai/ccteamtask>
- 项目设计方案（权威依据）：[ccteamtask设计方案V1.5.md](docs/design/ccteamtask设计方案V1.5.md)

## 当前状态

项目当前处于**初始化阶段**（2026-12-22），尚未创建业务代码：

- `ccteamtask/`、`dsh-ccteamtask/` 目前仅包含模块说明文档，源代码、依赖清单与测试将按设计方案第十五章 M0–M7 阶段逐步创建。
- 本文档及 `docs/` 中的功能、命令与结构，凡设计文档确定但尚未实现的内容，均明确标注为“规划”或“待实现”，不代表当前已可用。
- 设计方案第十五章 M0 起，需从 `snipercai/dsh-task-ledger` fork 前端插件到 `dsh-ccteamtask/`，并创建后端 `ccteamtask/`。

## 主要功能（设计确定，尚未实现）

- **个人任务台账**：保留原个人插件的功能与交互（含看板、提醒、筛选等）；个人数据库全新设计，旧个人库数据不迁移、不读取。
- **团队任务台账**：集中式后端存储，支持任务树、创建、修改、指派负责人、归档（软删除整棵子树）与恢复。
- **身份与权限**：个人 Access Token 认证；系统管理员 / 任务管理员 / 任务负责人三级固定角色；基于任务责任范围的权限控制，权限判断仅在服务端执行。
- **审计与并发**：操作历史与字段级修改前后对比；乐观锁 `rev` 防止并发覆盖。
- **数据隔离与离线**：个人库与团队缓存库均按 `userId` 隔离；团队服务不可用时个人台账仍可用。

明确不做（v1 非目标）及详细范围见[设计方案第一章 1.4](docs/design/ccteamtask设计方案V1.5.md)与第十四章。

## 技术栈（设计确定，尚未落地）

| 模块 | 技术栈 |
|---|---|
| 后端 `ccteamtask/` | Python 3.12、FastAPI、Pydantic v2、标准库 `sqlite3`（同步）、uvicorn、pytest；原生 SQL，不引入 ORM |
| 前端 `dsh-ccteamtask/` | DSH 插件，React 18 + Dexie + Zustand + esbuild（沿用现有插件） |
| 数据存储 | 服务端 SQLite 单文件 `ccteamtask.db`（WAL）；前端本地 IndexedDB（Dexie 两库） |

不引入 SQLAlchemy、Alembic、Redis、Celery、Docker、K8s、消息队列、微服务、多节点高可用等（详见设计方案第四章）。

## 目录结构

```text
ccteamtask/                        # 仓库根
├── README.md                      # 项目总入口（本文件）
├── AGENTS.md                      # AI 研发指令入口
├── CONTRIBUTING.md                # 开发人员协作说明
├── CHANGELOG.md                   # 版本变更记录
├── .gitignore                     # Git 忽略规则
├── .github/                       # GitHub Issue / PR 模板
├── ccteamtask/                    # 后端模块（规划，当前仅 README）
├── dsh-ccteamtask/                # 前端插件模块（规划，当前仅 README）
├── docs/                          # 项目文档
│   ├── README.md                  # 文档索引、公共/模块文档划分规则
│   ├── ai/                        # 项目 AI 研发规范（公共权威，不按模块拆分）
│   ├── design/                    # 总体设计索引 + 分模块设计文档
│   │   ├── ccteamtask设计方案V1.5.md  # 权威设计方案（既有文件）
│   │   ├── ccteamtask/            # 后端设计文档
│   │   └── dsh-ccteamtask/        # 前端设计文档
│   ├── development/               # 分模块开发文档
│   │   ├── ccteamtask/            # 后端开发指南
│   │   └── dsh-ccteamtask/        # 前端开发指南
│   ├── testing/                   # 分模块测试文档
│   │   ├── ccteamtask/            # 后端测试计划
│   │   └── dsh-ccteamtask/        # 前端测试计划
│   ├── deployment/                # 分模块部署/安装文档
│   │   ├── ccteamtask/            # 后端部署指南
│   │   └── dsh-ccteamtask/        # 前端插件安装说明
│   └── decisions/                 # 技术决策记录约定（公共 + 模块归属规则）
```

## 环境要求

| 项目 | 要求 | 说明 |
|---|---|---|
| Python | 3.12 | 设计确定（设计要求 D13），依赖安装方式待 `pyproject.toml` 创建后确认 |
| Node.js / npm | 待确认 | 待 M0 fork 前端插件后以 `package.json` 与实际构建要求为准 |
| SQLite CLI | 待确认 | 用于数据库备份（`sqlite3 ccteamtask.db ".backup ..."`），版本待确认 |
| 操作系统 | 待确认 | 开发环境与服务器部署系统尚未明确 |
| Git | 任意近期版本 | 版本控制 |

## 安装、构建与运行

当前仓库**没有可运行的源代码，也不存在依赖清单或构建脚本**。以下为设计方案中规划的命令，均尚未实现与验证，待对应里程碑完成后更新本文档：

| 操作 | 规划命令 | 来源 | 状态 |
|---|---|---|---|
| 启动后端（开发） | 在 `ccteamtask/` 下执行 `uvicorn app.main:app --host 0.0.0.0 --port 8000` | 设计方案第三章 | 待实现 |
| 健康检查 | `GET http://localhost:8000/health` 返回 200 | 设计方案第十章、M0 | 待实现 |
| 初始化首个系统管理员 | 在 `ccteamtask/` 下执行 `python -m app.cli init-admin --name <名字>` | 设计方案 7.4 | 待实现 |
| 构建前端插件 | 在 `dsh-ccteamtask/` 下执行 `node build.mjs`，产出 `lib/client.js` | 设计方案第三章、M0 | 待实现 |
| 生成前端 API 类型 | `npx openapi-typescript http://localhost:8000/openapi.json -o dsh-ccteamtask/src/client/api-types.ts` | 设计方案 11.4 | 待实现 |

## 重要说明

- **旧个人库不迁移**：新版仅使用 `dsh-ccteamtask:personal:u<userId>`（个人库）与 `dsh-ccteamtask:team:u<userId>`（团队缓存库）；原个人插件的旧库不打开、不删除、不迁移，旧数据在新版中不可见（决策 D03、D25、D27）。
- **替代安装**：团队版作为原个人插件的替代安装，安装团队版后需卸载原个人插件（设计方案第三章）。
- **配置与凭据**：真实 Token、密钥、数据库文件不提交到仓库；配置环境变量为 `PORT`、`DB_PATH`、`CORS_ORIGINS`，默认值待实现时确认。
- **文档模块划分**：`docs/ai/` 为前后端公共规范；设计、开发、测试、部署/安装文档按 `ccteamtask/`（后端）与 `dsh-ccteamtask/`（前端）分目录维护，详见 [docs/README.md](docs/README.md)。

## 文档入口

| 文档 | 用途 |
|---|---|
| [docs/README.md](docs/README.md) | 文档体系索引、分类与命名规则 |
| [设计方案 V1.5](docs/design/ccteamtask设计方案V1.5.md) | 产品需求、技术设计、数据模型、API、测试场景与决策 |
| [docs/ai/README.md](docs/ai/README.md) | AI 研发规范目录与阅读顺序（公共规范，AI 执行任务前必读） |
| [docs/design/ccteamtask/design-overview.md](docs/design/ccteamtask/design-overview.md) | 后端模块设计概览与权威章节索引 |
| [docs/design/dsh-ccteamtask/design-overview.md](docs/design/dsh-ccteamtask/design-overview.md) | 前端模块设计概览与权威章节索引 |
| [docs/development/ccteamtask/development-guide.md](docs/development/ccteamtask/development-guide.md) | 后端开发环境与规划构建方式 |
| [docs/development/dsh-ccteamtask/development-guide.md](docs/development/dsh-ccteamtask/development-guide.md) | 前端开发环境、fork 要求与规划构建方式 |
| [docs/testing/ccteamtask/test-plan.md](docs/testing/ccteamtask/test-plan.md) | 后端测试计划与场景（当前均未执行） |
| [docs/testing/dsh-ccteamtask/test-plan.md](docs/testing/dsh-ccteamtask/test-plan.md) | 前端测试计划与场景（当前均未执行） |
| [docs/deployment/ccteamtask/deployment-guide.md](docs/deployment/ccteamtask/deployment-guide.md) | 后端部署、备份与运维说明（规划） |
| [docs/deployment/dsh-ccteamtask/installation-guide.md](docs/deployment/dsh-ccteamtask/installation-guide.md) | 前端插件替代安装与升级说明（规划） |
| [docs/decisions/README.md](docs/decisions/README.md) | 技术决策记录约定（含模块归属规则） |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 开发协作与提交要求 |
| [CHANGELOG.md](CHANGELOG.md) | 变更记录 |
