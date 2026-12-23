# 后端部署指南（ccteamtask）

## 1. 适用范围与当前状态

本文档说明后端模块 `ccteamtask/` 的部署约束、步骤、备份与运维要求，依据 [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)（下称“设计方案”）第四章、第七章、第十章、第十二章整理。前端插件部署与发布指南见 [`../../dsh-ccteamtask/docs/deployment-guide.md`](../../dsh-ccteamtask/docs/deployment-guide.md)。

**当前状态（2026-12-22）**：后端代码、`pyproject.toml`、CLI 与迁移脚本已落地；本地 pytest 67 项通过，真实 uvicorn HTTP 冒烟（健康检查、认证、CORS 白名单、建任务/指派/归档/恢复/历史）通过。**生产反向代理与 HTTPS、`sqlite3` CLI 在线备份实操尚未验证**（本机未检测到 `sqlite3` 命令）。

## 2. 部署架构

```text
DSH 宿主（前端插件 dsh-ccteamtask，React 18）
   │  HTTPS + Authorization: Bearer <token>
   ▼
反向代理（TLS 终结，待部署环境确认）
   │
   ▼
ccteamtask 后端：Python >=3.12 + FastAPI + uvicorn，单进程
   │
   ▼
SQLite 单文件 ccteamtask/data/ccteamtask.db（WAL），本地磁盘
```

- 后端为独立服务，使用单个 uvicorn 进程；**不得多 worker 指向同一 `.db` 文件**。
- 数据库文件必须位于本地磁盘，不得放在 NFS/SMB 等网络文件系统。
- TLS 由反向代理终结；前端通过 HTTPS 访问。
- 不使用 Docker/K8s、Redis、消息队列、微服务或多节点高可用。

## 3. 部署环境

| 项目 | 要求 | 说明 |
|---|---|---|
| 操作系统 | 待确认 | 需支持 Python >=3.12 与 SQLite |
| Python | >= 3.12（本次验证 3.13.2） | `pyproject.toml` |
| 后端依赖 | fastapi>=0.110、pydantic>=2.6、uvicorn>=0.27（本次验证 0.168.4 / 2.14.4 / 0.58.0） | 开发测试另需 pytest、httpx |
| 磁盘 | 本地磁盘 | 存放 `ccteamtask/data/ccteamtask.db`、备份与日志 |
| 反向代理 | 支持 HTTPS 与转发 `Authorization` 头 | 具体软件待部署环境确认 |
| 数据库备份工具 | `sqlite3` CLI | 用于 `.backup` 在线备份（本机未验证） |

## 4. 配置说明（实际默认值）

配置统一放在 `ccteamtask/.env`（模板 `ccteamtask/.env.example`，`.env` 已 gitignore 不提交）；进程环境变量优先于 `.env`。

| 配置项 | 形式 | 默认值 | 说明 |
|---|---|---|---|
| `HOST` | `.env` / 环境变量 | `127.0.0.1` | `python -m app` 监听地址（对外部署可设 `0.0.0.0` 或由反向代理转发） |
| `PORT` | `.env` / 环境变量 | `8000` | `python -m app` 监听端口；`uvicorn --port` 可显式覆盖 |
| `DB_PATH` | `.env` / 环境变量 | `ccteamtask/data/ccteamtask.db`（相对代码目录，自动创建目录） | SQLite 文件路径，须在本地磁盘 |
| `CORS_ORIGINS` | `.env` / 环境变量 | `*`（默认放通所有来源） | 默认 `*`；公网部署建议改为逗号分隔来源白名单收紧。允许 `Authorization, Content-Type` 头、GET/POST/PATCH/DELETE/OPTIONS，`allow_credentials=False` |

- 部署步骤：`Copy-Item .env.example .env`（或直接创建 `.env`）后按环境修改，再执行 `python -m app` 启动。

- 配置与日志中不得出现 Token 明文、Token 哈希或数据库凭据。
- 若宿主网关阻断跨域，优先使用同源反向代理，不使用 query token。

## 5. 部署步骤

| 步骤 | 操作内容 | 执行命令或方式 | 状态 |
|---|---|---|---|
| 1 | 获取代码 | 部署仓库/发布版本 | 本仓库已有代码 |
| 2 | 安装依赖 | 在 `ccteamtask/` 创建虚拟环境并安装 `fastapi uvicorn`（或 `pip install -e ".[dev]"`） | 本地已验证 |
| 3 | 配置 `.env` | 复制 `.env.example` 为 `.env`，设置 `HOST`、`PORT`、`DB_PATH`、`CORS_ORIGINS`（环境变量可覆盖） | 本地冒烟已验证 |
| 4 | 初始化数据库与首个管理员 | `python -m app.cli init-admin --name <名字>` | 本地已验证（已存在管理员则拒绝；Token 仅打印一次） |
| 5 | 启动服务 | `python -m app`（读取 `.env` 的 HOST/PORT）；或 `python -m uvicorn app.main:app --host 0.0.0.0 --port 8000` | 本地已验证（单进程） |
| 6 | 配置反向代理与 HTTPS | 按部署环境配置，转发至后端端口 | **未执行**（待部署环境） |
| 7 | 安全保存管理员 Token | 由管理员立即保存，不记录到日志/文档/聊天记录 | 流程约定 |

## 6. 部署验证

| 验证项 | 验证方式 | 预期结果 | 状态 |
|---|---|---|---|
| 服务健康 | `GET /health` | 200 `{"status":"ok"}` | 已通过（pytest + 真实 uvicorn） |
| 认证可用 | 管理员 Token 请求 `GET /api/v1/me` | 返回 `{id,name,role}` | 已通过 |
| 数据库文件 | 检查 `DB_PATH` 文件与 WAL 文件 | 文件创建，WAL 模式 | 已通过（临时目录冒烟/测试） |
| CORS | 白名单来源与非白名单来源 OPTIONS 预检 | 白名单返回 ACAO，非法来源无 ACAO | 已通过（真实 uvicorn 冒烟） |
| 日志安全 | 检查启动与请求日志 | 无 Token 明文/哈希与敏感凭据 | 代码审查通过；部署日志检查未执行 |
| 管理员 CLI | `init-admin`/`reset-admin`/`delete-admin` | Token 仅打印一次、拒绝重复初始化、重置后旧 Token 失效、删除后旧 Token 失效且可重建 | 已通过（pytest） |

## 7. 日常运维

- 服务以单进程 uvicorn 运行；启停、重启与进程托管方式待部署环境确认。
- 日志不得输出 Token 明文或哈希。
- **备份（每日，在线备份，不得直接拷贝 WAL 模式下的 `.db` 文件）**：

  ```bash
  sqlite3 /path/to/ccteamtask.db ".backup '/path/to/backup/ccteamtask-$(date +%F).db'"
  ```

  上述命令为运维示例，**本机未安装 `sqlite3` CLI，尚未实操验证**；部署时需替换真实路径并验证备份可恢复。
- 恢复：停服后用备份文件替换（或 `sqlite3 backup.db ".restore main /path/to/ccteamtask.db"` 视环境工具支持），再启动服务并做 `GET /health` 与 `GET /me` 检查；恢复操作前先备份现有库。
- 前端插件本地库由用户浏览器持有，不涉及服务器运维，不得迁移或删除（D27）。

## 8. 升级与回滚

- 数据库迁移使用 `PRAGMA user_version`（`app/migrations/NNN_*.sql` 只追加，已发布迁移不可修改）；启动时自动执行未应用的迁移。
- 升级前先按第 7 节备份数据库并验证可恢复。
- 回滚：恢复升级前备份数据库并部署上一版本代码；若已应用新增迁移，旧版本代码需确认兼容（当前尚无已发布版本；迁移记录以 `app/migrations/` 与 `PRAGMA user_version` 为准）。
- 涉及数据结构变更必须先说明备份、恢复与兼容影响并取得确认。

## 9. 安全注意事项

- 生产环境必须使用 HTTPS；Token 不得进入 URL query、日志、错误响应或前端 `console.log`。
- 数据库文件仅由服务进程与授权运维访问；限制文件权限。
- 错误响应不泄露 Token、数据库路径及内部敏感信息（统一 `{error:{code,message}}`）。
- 管理员 Token 仅返回/打印一次；`reset-admin`/`delete-admin` 仅允许在服务器执行。`delete-admin` 为软删除并清空 Token，任务与审计保留，操作前确认当前管理员身份与备份。
- 发现 Token 泄露时立即重置对应 Token 或禁用用户/Token，并评估审计记录。

## 10. 故障处理

| 场景 | 处理方式 | 状态 |
|---|---|---|
| 前端提示服务不可用 | 后端异常时前端团队台账只读并提示数据可能过期，个人台账继续可用 | 前端已实现；界面验收待执行 |
| 前端登录提示“无法连接服务”，后端日志出现 `OPTIONS /api/v1/me 405` | 旧版本默认未启用 CORS；现默认 `CORS_ORIGINS=*` 放通所有来源。如仍失败，检查 `.env` 是否把 `CORS_ORIGINS` 设为未包含当前页面来源的白名单，改为 `*` 或加入 `location.origin`，重启后端（`python -m app`）后重试 | 已验证（默认 `*` 预检返回 200 且带 `Access-Control-Allow-Origin: *`，见 `test_auth.py`；白名单限制见 `test_http_smoke.py`） |
| Token 无效或用户/Token 被禁用 | 返回 401，前端清除本地认证并回到未登录工作台（默认个人台账） | 后端测试通过；前端已实现，界面验收待执行 |
| 恢复任务返回 409 `parent_deleted` | 父任务仍处于删除状态，需先恢复父任务批次 | 后端测试通过 |
| 并发修改返回 409 `rev_conflict` | 响应附最新任务行；前端刷新缓存、提示并保留草稿重提 | 后端测试通过；前端已实现，界面验收待执行 |
| 数据库备份/恢复 | 使用 `sqlite3 ... ".backup"`；不得直接拷贝 WAL 模式下的 `.db` 文件 | 未实操验证 |

## 11. 参考资料

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)
- [`design-overview.md`](design-overview.md)
- [`functional-requirements.md`](functional-requirements.md)
- [`architecture.md`](architecture.md)
- [`api-design.md`](api-design.md)
- [`database-design.md`](database-design.md)
- [`security.md`](security.md)
- [`../../docs/ai/security-standards.md`](../../docs/ai/security-standards.md)
- [`development-guide.md`](development-guide.md)
- [`../README.md`](../README.md)
- [`../../dsh-ccteamtask/docs/deployment-guide.md`](../../dsh-ccteamtask/docs/deployment-guide.md)

## 12. 变更记录

| 日期 | 变更内容 |
|---|---|
| 2026-12-22 | 初始创建：按模块拆分自原通用部署指南，覆盖后端部署、配置、备份与运维说明（代码未实现，未验证） |
| 2026-12-22 | 后端实现后同步：更新实际配置默认值、已验证部署/验证项、备份恢复命令与未验证项（反向代理/HTTPS、sqlite3 CLI 备份实操） |
| 2026-12-22 | 补充后端功能需求、架构、安全、API 设计、数据库设计文档并同步参考资料 |
