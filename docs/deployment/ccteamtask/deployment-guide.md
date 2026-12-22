# 后端部署指南（ccteamtask，规划）

## 1. 适用范围与当前状态

本文档说明后端模块 `ccteamtask/` 的部署约束、规划步骤、备份与运维要求，依据 [`ccteamtask设计方案V1.5.md`](../../design/ccteamtask设计方案V1.5.md)（下称“设计方案”）第四章、第七章、第十章、第十二章整理。前端插件安装说明见 [`../dsh-ccteamtask/installation-guide.md`](../dsh-ccteamtask/installation-guide.md)。

**当前状态（2026-12-22）**：后端代码、依赖清单（`pyproject.toml`）、CLI 与数据库迁移脚本尚未创建，本指南中的部署步骤、环境变量默认值与命令均为**规划，尚未验证**。代码落地后必须按实际实现更新本文档，并区分已通过/未通过的验证。

## 2. 部署架构（设计）

```text
DSH 宿主（前端插件 dsh-ccteamtask，React 18）
   │  HTTPS + Authorization: Bearer <token>
   ▼
反向代理（TLS 终结，待部署环境确认）
   │
   ▼
ccteamtask 后端：Python 3.12 + FastAPI + uvicorn，单进程
   │
   ▼
SQLite 单文件 ccteamtask.db（WAL），本地磁盘
```

- 后端为独立服务，使用单个 uvicorn 进程；**不得多 worker 指向同一 `.db` 文件**。
- 数据库文件必须位于本地磁盘，不得放在 NFS/SMB 等网络文件系统。
- TLS 由反向代理终结；前端通过 HTTPS 访问。
- 不使用 Docker/K8s、Redis、消息队列、微服务或多节点高可用（设计方案 1.4、4.2）。

## 3. 部署环境（规划）

| 项目 | 要求 | 说明 |
|---|---|---|
| 操作系统 | 待确认 | 尚未指定；需支持 Python 3.12 与 SQLite |
| Python | 3.12 | 设计方案 D13 |
| 后端依赖 | FastAPI、Pydantic v2、uvicorn | 精确版本待 `pyproject.toml` 创建后确认 |
| 磁盘 | 本地磁盘 | 存放 `ccteamtask.db`、备份与日志；容量要求待确认 |
| CPU / 内存 | 待确认 | 设计方案未规定具体指标 |
| 反向代理 | 支持 HTTPS 与转发 `Authorization` 头 | 具体软件待部署环境确认 |
| 数据库备份工具 | `sqlite3` CLI | 用于 `.backup` 在线备份 |

## 4. 配置说明（规划）

| 配置项 | 形式 | 默认值 | 说明 |
|---|---|---|---|
| `PORT` | 环境变量 | 待实现确认 | 后端监听端口；设计方案示例使用 8000 |
| `DB_PATH` | 环境变量 | 待实现确认 | SQLite 文件路径（如 `ccteamtask.db`），须在本地磁盘 |
| `CORS_ORIGINS` | 环境变量 | 待实现确认 | 允许跨域的来源白名单；允许 `Authorization, Content-Type` 头 |

- 配置与日志中不得出现 Token 明文、Token 哈希或数据库凭据；不得将真实密钥写入文档或仓库。
- 若宿主网关阻断跨域，优先使用同源反向代理，不使用 query token（设计方案第十章）。

## 5. 部署步骤（规划，待实现后验证）

| 步骤 | 操作内容 | 执行命令或方式 | 预期结果 |
|---|---|---|---|
| 1 | 获取代码 | 仓库 <https://github.com/snipercai/ccteamtask> 部署版本 | 代码就绪（当前尚无业务代码） |
| 2 | 安装后端运行依赖 | 待 `ccteamtask/pyproject.toml` 创建后补充 | 依赖安装成功 |
| 3 | 配置环境变量 | 设置 `PORT`、`DB_PATH`、`CORS_ORIGINS` | 配置生效，无敏感值泄露 |
| 4 | 初始化数据库与首个管理员 | 在 `ccteamtask/` 下执行 `python -m app.cli init-admin --name <名字>` | 创建首个系统管理员并**仅打印一次** Token；已有管理员则拒绝 |
| 5 | 启动服务 | 在 `ccteamtask/` 下执行 `uvicorn app.main:app --host 0.0.0.0 --port 8000` | 单进程启动，监听配置端口 |
| 6 | 配置反向代理与 HTTPS | 按部署环境配置，转发至后端端口 | HTTPS 可访问，`Authorization` 头正常透传（待确认） |
| 7 | 安全保存管理员 Token | 由管理员立即保存，不记录到日志/文档/聊天记录 | Token 仅明文出现一次 |

## 6. 部署验证（规划）

| 验证项 | 验证方式 | 预期结果 |
|---|---|---|
| 服务健康 | `GET /health` | 返回 200 |
| 认证可用 | 使用管理员 Token 请求 `GET /api/v1/me` | 返回当前用户 `{id,name,role}` |
| 数据库文件 | 检查 `DB_PATH` 对应文件已创建且位于本地磁盘 | 文件存在，模式为 WAL（`ccteamtask.db-wal` 等可存在） |
| 日志安全 | 检查启动与请求日志 | 无 Token 明文/哈希、无敏感凭据 |
| CORS | 从允许来源发起跨域请求（如适用） | 白名单生效，非法来源被拒 |

以上验证均**尚未执行**。

## 7. 日常运维

- 服务以单进程 uvicorn 运行；启停、重启与进程托管方式待部署环境确认后补充。
- 查看服务日志定位问题，日志不得输出 Token 明文或哈希。
- **备份**：每日通过 cron 执行在线备份，不得直接拷贝 `.db` 文件：

  ```bash
  sqlite3 ccteamtask.db ".backup backup.db"
  ```

  示例中路径为相对占位，实际执行需替换为真实 `DB_PATH` 与备份目标路径（规划，尚未验证）。
- 备份文件应妥善保存并按运维要求定期验证可恢复性；具体保留周期待确认。
- 前端插件本地库由用户浏览器持有，不涉及服务器运维，不得迁移或删除（设计方案 D27）。

## 8. 升级与回滚

- 数据库迁移使用 `PRAGMA user_version`，迁移脚本只追加，已发布迁移不可修改（设计方案 4.3、6.6）。
- 升级前应先执行数据库备份并确认可恢复。
- 具体升级步骤、回滚命令与兼容性影响待代码实现后补充；涉及数据结构变更时必须明确备份、恢复与数据兼容要求，并先获得确认。
- 当前尚无发布版本与升级记录，不得编造。

## 9. 安全注意事项

- 生产环境必须使用 HTTPS；Token 不得进入 URL query、日志、错误响应或前端 `console.log`。
- 数据库文件仅由服务进程与授权运维访问；限制文件权限。
- 错误响应不得泄露 Token、数据库路径及内部敏感信息。
- 管理员 Token 仅返回一次，应通过安全方式交付；`reset-admin` 仅允许在服务器执行。
- 发现 Token 泄露时应立即重置对应 Token 或禁用用户/Token，并评估审计记录。

## 10. 故障处理

| 场景 | 处理方式 | 状态 |
|---|---|---|
| 前端提示服务不可用 | 后端服务/网络异常时，前端团队台账只读并提示数据可能过期，个人台账继续可用（设计方案 6.5、13；前端行为见前端安装说明） | 设计约定，待实现验证 |
| Token 无效或用户被禁用 | 返回 401，前端清除本地认证并回登录页 | 设计约定，待实现验证 |
| 恢复任务返回 409 | 父任务仍处于删除状态，需先恢复父任务批次（设计方案 9.6） | 设计约定，待实现验证 |
| 并发修改返回 409 | 使用最新任务行刷新缓存，提示已被他人修改，保留草稿供重提（设计方案 9.9） | 设计约定，待实现验证 |
| 数据库备份/恢复 | 使用 `sqlite3 ... ".backup"`；不得直接拷贝 WAL 模式下的 `.db` 文件 | 设计约定，待实操验证 |

更多运行故障排查方式待服务实现与部署后补充。

## 11. 参考资料

- [`ccteamtask设计方案V1.5.md`](../../design/ccteamtask设计方案V1.5.md)
- [`../../design/ccteamtask/design-overview.md`](../../design/ccteamtask/design-overview.md)
- [`../../ai/security-standards.md`](../../ai/security-standards.md)
- [`../../development/ccteamtask/development-guide.md`](../../development/ccteamtask/development-guide.md)
- [`../../../ccteamtask/README.md`](../../../ccteamtask/README.md)
- [`../dsh-ccteamtask/installation-guide.md`](../dsh-ccteamtask/installation-guide.md)

## 12. 变更记录

| 日期 | 变更内容 |
|---|---|
| 2026-12-22 | 初始创建：按模块拆分自原通用部署指南，覆盖后端部署、配置、备份与运维说明（代码未实现，未验证） |
