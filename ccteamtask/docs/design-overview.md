# 后端模块设计概览（ccteamtask）

## 1. 设计背景与模块定位

`ccteamtask` 是团队任务台账的独立后端服务，也是团队任务数据的**唯一权威数据源**（设计方案 D02、D13）。前端插件 `dsh-ccteamtask` 不直接写团队数据，所有团队写操作必须经过本服务 API；后端不接触个人数据与 `taskExt`。

**当前状态（2026-12-29）**：M0–M3 后端代码、SQLite 迁移脚本、管理员 CLI、任务移动 `/tasks/{id}/move`、在线备份/恢复服务、离线备份上传、自动调度与旧备份自动清理、GitLab 业务数据迁移快照导出/校验预览/恢复（含离线快照），以及帮助/反馈接口与 128 项 pytest 测试已落地并通过（含真实 uvicorn HTTP/CORS 冒烟、统一任务 ID 迁移、任务移动、迁移恢复、归档任务彻底删除、帮助/反馈与 SQLite 连接跨线程使用回归测试）；生产环境定时自动备份、真实 GitLab 仓库联调与生产反向代理/HTTPS 尚未实操验证；前端界面手工验收尚未执行（见 [`../../dsh-ccteamtask/docs/test-plan.md`](../../dsh-ccteamtask/docs/test-plan.md)）。本概览依据 [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) 与实际代码整理，属于设计导读，不替代设计方案。

| 项目 | 值 |
|---|---|
| 服务名称 | `ccteamtask`（FastAPI title: `CCTeamTask API`，version `0.1.0`） |
| 运行时 | Python >= 3.12（本次验证 3.12.4） |
| 技术栈 | FastAPI + Pydantic v2 + 标准库 `sqlite3`（同步）+ uvicorn + `python-multipart`（备份上传表单解析）；pytest + httpx |
| 数据库 | SQLite 单文件 `data/ccteamtask.db`（WAL），本地磁盘，单进程 |
| API 前缀 | `/api/v1`；健康检查 `/health` |
| 认证 | `Authorization: Bearer cct_...` Access Token；数据库只存 SHA-256 哈希与前缀 |
| 角色 | `system_admin` / `task_admin` / `task_owner` 三级固定角色 |
| 部署 | 单进程单副本 uvicorn；支持本地/Docker/K8s 部署载体与离线发布；生产由反向代理或 Ingress 终结 TLS（部署验证待执行） |

## 2. 设计目标（后端范围）

- 集中存储团队任务、用户与审计数据；提供 `/api/v1` REST API 与 Access Token 认证。
- 在服务端实现三级固定角色与任务责任范围权限控制（权限判断唯一权威 `app/permissions.py`）。
- 所有写操作在同一 SQLite 事务内完成权限校验、数据修改、全局 `rev` 自增与审计写入；支持乐观锁并发控制。
- 支持任务树、服务端 `code` 生成、负责人创建指定与 `/assign`、任务移动 `/move`、整树软删除归档与恢复、历史与增量同步。
- 提供系统管理员引导与用户/Token 管理、管理审计查询。
- 提供仅系统管理员可用的数据库在线备份/恢复、每日自动备份调度与备份/恢复操作记录。
- 保持部署与运维简单：单进程、单文件 SQLite、原生 SQL、只追加迁移；不引入 ORM 与排除的基础设施。

明确不做：多团队/多租户、自定义角色、SSO/LDAP、消息队列、Redis、微服务、多节点高可用、依赖编排系统的多副本/水平扩容架构、分发/签收/拒绝流程、物理删除、离线团队写队列等（设计方案 1.4、14.2）。Docker/K8s 仅作为单进程单副本部署载体（模块决策 `ccteamtask-0001`）。

## 3. 设计文档导航

| 文档 | 内容 |
|---|---|
| [`functional-requirements.md`](functional-requirements.md) | 后端功能需求、使用方式、数据边界与验收要点 |
| [`architecture.md`](architecture.md) | 总体架构、启动与运行、模块划分与依赖、请求/写事务/同步/归档数据流与部署架构 |
| [`api-design.md`](api-design.md) | API 约定、认证、接口清单、错误码、权限矩阵、并发语义与示例 |
| [`database-design.md`](database-design.md) | SQLite 表结构、字段约束、索引、写事务与版本规则、迁移、备份与保留 |
| [`security.md`](security.md) | 信任边界、Token 安全、权限控制、输入校验、事务审计、错误处理、部署安全与已知风险 |
| [`development-guide.md`](development-guide.md) | 开发环境、实际结构、已验证命令、API 速查与开发调试约定 |
| [`test-plan.md`](test-plan.md) | 测试范围、场景、执行方式与结果（128 passed；部分并发、真实 GitLab 与生产环境场景未执行） |
| [`deployment-guide.md`](deployment-guide.md) | 离线生产发布打包、本地/Docker/K8s 部署、配置、部署验证、备份恢复、升级回滚与运维 |
| [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) | 权威设计方案（跨模块需求、设计、数据模型、API、权限、测试场景与决策） |

## 4. 核心设计约定

- **服务端唯一权威**：团队数据读写、权限判断、乐观锁与审计均在服务端完成；前端只通过 API 操作。
- **权限唯一实现**：`own(u,t)`、`under(u,t)`、`isRoot(t)` 与权限矩阵只在 `app/permissions.py` 实现纯函数；祖先链用递归 CTE 从数据库最新数据查询。
- **写事务一致性**：`db.write_tx`（`BEGIN IMMEDIATE`）内完成权限校验 → 业务校验 → 乐观锁校验 → 数据修改 → 全局 `meta.rev` 自增 → 审计写入；异常整体回滚。
- **软删除与只追加审计**：任务整树归档共享 `delete_batch`、可整批恢复，已归档任务可按子树彻底删除（父任务含全部已归档后代，子任务仅删自身子树）并写 `purge` 审计；用户软删除；审计只追加，不提供修改/删除审计 API。
- **Token 安全**：`cct_` + 32 字节随机数；只存 SHA-256 哈希与前 8 位前缀；明文仅在创建/重置响应与 CLI 输出一次；用户/Token 禁用、删除或重置后旧 Token 立即失效。
- **固定角色与保护规则**：三级角色不可自定义；系统管理员不得作为负责人；不得降级/禁用/删除最后一个启用系统管理员；不得删除仍负责未归档任务的用户。
- **单进程 SQLite**：单文件 WAL、本地磁盘、`busy_timeout=5000`、`foreign_keys=ON`；不允许多 worker 共用同一数据库；迁移只追加（`PRAGMA user_version`）。
- **错误与命名约定**：请求字段 snake_case、响应 DTO camelCase；错误统一 `{error:{code,message}}`，`409 rev_conflict` 附最新 `task`。

## 5. 关键设计要点与决策索引

- 数据模型、API、权限矩阵、同步、归档恢复、审计、安全等详细规则以设计方案第四、六、七、八、九、十、十二、十三章及附录 A（D01–D27）为准；模块实现细节分别见 `database-design.md`、`api-design.md`、`architecture.md`、`security.md`。
- 关键决策：D02/D13（服务端唯一权威）、D03/D25/D27（前端本地库与旧库保护，后端不接触个人数据）、D16（独立插件安装）等，详见设计方案附录 A。
- 新增或变更技术决策按 [`../../docs/decisions/README.md`](../../docs/decisions/README.md) 记录；公共决策见根目录 `docs/decisions/`（`0001` 统一任务 ID、`0002` GitLab 团队数据迁移、`0003` 离线备份上传与离线迁移快照恢复），模块专属决策见 [`decisions/README.md`](decisions/README.md)（`0001` 部署、`0002` 在线备份恢复与离线上传、`0003` 全局任务类型、`0004` 客户端生成展示编号）。

## 6. 当前限制与待确认事项

- **生产运维未验证**：生产反向代理/HTTPS、部署日志检查、每日定时自动备份的真实等待触发与真实数据恢复尚未在部署环境实操；在线备份/恢复 API 已由 pytest 临时数据库覆盖。
- **备份能力边界**：仅 `system_admin` 可操作；支持上传离线 `.db` 备份文件（`POST /api/v1/admin/backups/upload`，`multipart/form-data` 的 `file` 字段，≤512 MB，校验后保存为 `upload-*.db` 并记 `trigger=upload`）；旧备份按 `BACKUP_RETENTION_DAYS`（默认 30，0 关闭）在成功自动/手工备份后自动清理，始终保留最新至少 1 份，删除记录见操作 `removedBackups`；不提供备份下载或手工删除接口；恢复期间请求短暂等待、服务进程不重启，整库回滚可能使当前 Token 失效并使 `meta.rev` 回退，需配合客户端全量同步（见公共决策 `0003`）。
- **并发测试不完整**：`TC-CONC-01` 为顺序模拟冲突（未做真实双线程并发），`TC-CONC-04`（归档期间并发修改）未单独执行。
- **前端联调验收未执行**：后端 HTTP 冒烟已通过，但 DSH 宿主内前端登录、团队台账、离线与 409 等界面手工验收尚未执行。
- **安全增强不在 v1**：无 Token 过期/刷新、登录限流/锁定、应用层字段加密、审计防篡改哈希链；`last_used_at` 字段当前未更新；默认 `CORS_ORIGINS=*` 需按部署环境收紧；FastAPI 默认文档端点需在部署层限制访问。
- **SQLite 扩展性限制**：单进程单文件，不支持多节点/多 worker 高可用；高并发写通过 `BEGIN IMMEDIATE` 串行化。

## 7. 相关文档

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) — 权威设计方案
- [`../README.md`](../README.md) — 后端模块说明
- [`README.md`](README.md) — 后端模块文档说明
- [`functional-requirements.md`](functional-requirements.md) — 后端功能需求
- [`architecture.md`](architecture.md) — 后端模块架构
- [`api-design.md`](api-design.md) — API 设计
- [`database-design.md`](database-design.md) — 数据库设计
- [`security.md`](security.md) — 后端安全设计
- [`development-guide.md`](development-guide.md) — 后端开发指南
- [`test-plan.md`](test-plan.md) — 后端测试计划
- [`deployment-guide.md`](deployment-guide.md) — 后端部署指南（离线打包与本地/Docker/K8s 部署）
- [`decisions/0001-deployment-offline-release.md`](decisions/0001-deployment-offline-release.md) — 部署载体与离线生产发布决策
- [`decisions/0002-online-backup-restore.md`](decisions/0002-online-backup-restore.md) — 在线备份/恢复与自动备份运维模型
- [`decisions/0003-global-task-types.md`](decisions/0003-global-task-types.md) — 团队任务类型全局元数据
- [`decisions/0004-client-generated-task-code.md`](decisions/0004-client-generated-task-code.md) — 展示用任务编号由客户端生成
- [`../../docs/decisions/0003-offline-backup-upload.md`](../../docs/decisions/0003-offline-backup-upload.md) — 公共决策：离线备份上传与离线迁移快照恢复（跨前后端）
- [`../../dsh-ccteamtask/docs/design-overview.md`](../../dsh-ccteamtask/docs/design-overview.md) — 前端模块设计概览
- [`../../docs/ai/coding-standards.md`](../../docs/ai/coding-standards.md) — 编码规范
- [`../../docs/ai/security-standards.md`](../../docs/ai/security-standards.md) — 安全规范
