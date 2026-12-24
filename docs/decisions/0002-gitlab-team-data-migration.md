# 0002 GitLab 团队数据迁移备份与恢复（跨模块）

## 1. 背景与问题

系统管理员需要在不同部署环境之间迁移完整团队业务数据，并保留可回溯的历次版本。现有 GitLab 同步只覆盖个人/团队任务记录格式，不能承载用户、任务类型、审计与完整任务字段；整库文件备份也不便跨环境传输和按历史提交恢复。需要确定 GitLab 在数据迁移中的执行边界、快照内容、恢复语义与安全约束。

## 2. 约束条件

- 服务端是团队数据唯一权威；权限判断只在 `ccteamtask/app/permissions.py`，迁移接口仅 `system_admin` 可访问。
- 团队任务与用户不得物理删除（仅归档/软删除），审计只追加；写操作必须递增全局 `meta.rev` 与任务 `rev`，保证在线客户端增量同步不回退、不遗漏。
- 快照与 GitLab 配置不得包含或输出 Token 明文、哈希、前缀等凭据；GitLab Token 仅保存在管理员浏览器本地。
- 不引入服务端 GitLab 集成、定时自动 GitLab 备份、个人台账数据迁移或快照加密；GitLab 仓库权限负责快照访问控制。
- 恢复失败不得破坏现有数据，且必须可追溯操作与安全备份。

## 3. 候选方案

| 方案 | 优点 | 缺点 |
|---|---|---|
| A. 后端集成 GitLab API 负责备份/恢复 | 自动化程度高 | 需在后端保存 Token 与网络依赖，扩大凭据与攻击面，违背现有浏览器直连模式 |
| B. 浏览器端执行 GitLab 读写，后端提供快照导出/校验/恢复接口 | 复用现有 GitLab 能力，后端不接触 GitLab Token，恢复仍在服务端事务内完成 | 管理员换浏览器需重新配置；需要明确快照协议与恢复语义 |
| C. 仅提供数据库文件级备份下载/上传 | 实现简单 | 跨环境携带凭据与整库文件，无法按提交历史查看、无法选择性域恢复 |

## 4. 最终决策

采纳方案 B，并经用户确认以下规则：

1. **数据范围**：快照包含用户资料（含软删除用户）、任务（含归档）、任务类型、审计日志、`meta.rev` / `root_seq`；**不包含任何 Token 凭据字段**。导出与校验不写业务库、不递增 `rev`。
2. **执行位置**：浏览器端调用 GitLab API；后端仅提供 `GET /api/v1/admin/migrations/export`、`POST /api/v1/admin/migrations/preview`、`POST /api/v1/admin/migrations/restore`，复用 `can_manage_backups` 权限。快照使用固定文件路径（默认 `data/ccteamtask-server-backup.json`），每次备份写入一次提交，以提交历史保留历次版本，可按任意历史提交恢复。2026-12-24 修订（见公共决策 `0003`）：管理员也可在备份恢复页读取本地离线快照 JSON（裸快照或 `{"snapshot": ...}` 导出响应），经相同 `preview`/`restore` 接口恢复，不连接 GitLab、不写入 GitLab 或服务端额外磁盘；恢复请求省略 `commit_id`。
3. **恢复模式**：提供完全覆盖、合并导入、选择覆盖三种模式；选择覆盖按“用户资料”“任务与任务类型”“审计日志”三个数据域勾选，未勾选域不变，勾选域整体覆盖；任务域与任务类型域绑定。
4. **匹配与凭据**：用户按用户名匹配，本机同名用户保留现有 Token 仅更新资料；快照新增用户无 Token；完全覆盖/选择覆盖用户域时快照外本机用户软删除并清空 Token；若当前管理员不在恢复结果中，接口返回 `actorActive=false`，前端提示重新登录或使用 CLI `reset-admin`。
5. **合并导入**：用户按用户名、任务类型按编码、任务按任务ID 匹配，已存在跳过、缺失新增；审计按事件指纹去重追加；不删除本机数据。仅选任务/类型且未选用户时，按用户名映射本机用户，任一缺失则拒绝并列出缺失用户名。
6. **恢复写语义**：恢复前自动生成 `pre_restore` 本机安全备份并记录操作；恢复进入维护独占门控，在单个写事务内完成；快照任务 upsert，快照外任务写归档墓碑，快照任务统一使用本次新 `rev`，`meta.rev` 单调递增；快照内用户/任务/类型映射父子与引用，无法映射的审计实体 ID 置 `0` 并保留 `entityLabel`；提交前执行外键与完整性校验，失败回滚并保留安全备份。
7. **操作记录与不做项**：`operations.jsonl` 记录类型 `migration_restore`、触发方式（带 `commit_id` 为 `gitlab`，离线快照为 `upload`）、模式/域、来源提交、快照校验和、各域统计、安全备份 ID、操作人与错误摘要。明确不做服务端 GitLab 集成、GitLab 定时自动备份、个人台账迁移、快照加密与 GitLab 仓库权限管理。
8. **校验和兼容（2026-12-24 修订）**：规范 JSON 校验和对整数值浮点数做规范化（`5.0` 与 `5` 等价），修复快照经浏览器 `JSON.parse`/`JSON.stringify` 往返后 `workload` 等 REAL 字段类型变化导致校验和不匹配；校验同时接受旧版按原始浮点计算的校验和（对 `tasks[].workload` 与 `auditLogs[].changes.workload` 还原浮点后重算），历史 GitLab 快照无需重新备份即可恢复，篡改数据仍返回 422 `invalid_snapshot`。审计指纹共用规范化规则，合并恢复时 `5` 与 `5.0` 等价。

## 5. 影响与风险

- 跨环境恢复会改变本机数据与全局 `rev`，在线客户端会重新拉取或根据墓碑清理缓存；恢复管理员可能被停用并失去当前 Token。
- 覆盖审计域会按快照替换审计表，属于整库级恢复操作，依赖 `pre_restore` 安全备份兜底；合并导入的指纹去重不保证审计 ID 与原环境一致。
- GitLab 配置独立于同步页配置（独立本地键与默认路径），管理员换浏览器需重新填写配置与 Token；真实 GitLab 网络连通性与 CORS 尚未联调验证。
- 快照校验和只用于完整性校验，不提供加密或签名；敏感度依赖 GitLab 仓库权限。

## 6. 决策状态

| 项目 | 内容 |
|---|---|
| 决策编号 | 公共 `0002` |
| 适用模块 | `ccteamtask`、`dsh-ccteamtask`（跨模块） |
| 状态 | 已采纳（2026-12-24 修订：支持离线快照与校验和数值规范化，见公共决策 `0003`） |
| 决策日期 | 2026-12-24 |
| 关联决策 | 设计方案 D02/D10/D11/D12/D13/D19/D25；公共 `0003`（离线备份上传与离线迁移快照）；`ccteamtask-0002`、`dsh-ccteamtask-0003`、`dsh-ccteamtask-0007` |

## 7. 参考资料

- [`../../ccteamtask/docs/api-design.md`](../../ccteamtask/docs/api-design.md)
- [`../../ccteamtask/docs/architecture.md`](../../ccteamtask/docs/architecture.md)
- [`../../ccteamtask/docs/security.md`](../../ccteamtask/docs/security.md)
- [`../../dsh-ccteamtask/docs/functional-requirements.md`](../../dsh-ccteamtask/docs/functional-requirements.md)
- [`../../dsh-ccteamtask/docs/test-plan.md`](../../dsh-ccteamtask/docs/test-plan.md)
- [`../../CHANGELOG.md`](../../CHANGELOG.md) 2026-12-24 数据迁移相关条目
- [`0003-offline-backup-upload.md`](0003-offline-backup-upload.md) 离线备份上传与离线迁移快照恢复
- 关联决策：[`0001-unified-task-ids.md`](0001-unified-task-ids.md)
