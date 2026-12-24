# 0001 统一任务内部 ID 格式与存量迁移（跨模块）

## 1. 背景与问题

团队台账使用 SQLite 自增整数作为内部任务 `id` / `parent_id`，个人台账使用 `T-YYYYMMDD-NNN` 本地顺序号。两者规则不兼容且都无法保证跨台账全局唯一：未来团队任务与个人任务互相迁移时必然发生 ID 冲突，同时团队旧数字 ID 也无法作为跨离线环境的全局标识。

## 2. 约束条件

- 展示用“任务ID”（团队 `code`、个人 `taskId`，如 `SP-01`、`SP-01-01`）已有生成、编辑与校验规则，不在本次改造范围内。
- 个人台账允许离线新建，不能依赖服务端分配内部 ID。
- 个人台账可能已启用 GitLab 双向同步，重编码已有个人任务 ID 会导致本地同步基准与远端文件失配、产生重复任务。
- 不引入新依赖；保持现有 SQLite 单文件、单进程架构与 API 权限/事务边界。
- 迁移脚本只追加，不修改历史迁移；`tasks` 为自引用表，重建时需处理外键约束。

## 3. 候选方案

| 方案 | 优点 | 缺点 |
|---|---|---|
| A. 保持团队整数 ID 与个人顺序号，迁移时另行重编号 | 改动最小 | 迁移时仍需解决冲突，规则长期分裂，无法提供稳定全局唯一标识 |
| B. 两端统一为按日顺序号 `T-YYYYMMDD-NNN` | 可读性好 | 离线/多设备/多用户并发生成无法保证全局唯一 |
| C. 两端统一为 `T-YYYYMMDD-XXXXXXXX`（日期 + 首字母 + 7 位 Base32 随机码） | 可读日期分组、随机空间约 39.7 位熵、与个人旧格式天然不重叠、支持离线生成 | 需同步修改前后端类型、迁移存量团队数据与缓存版本 |

## 4. 最终决策

采纳方案 C，并经用户确认以下边界：

1. 统一格式为 `T-YYYYMMDD-XXXXXXXX`（正则 `^T-\d{8}-[A-Z][A-Z2-7]{7}$`），示例 `T-20261224-7K3M9QX2`。日期前缀仅用于可读分组；唯一性依赖随机码，并在生成时检查本地/数据库是否已存在，数据库主键/唯一约束兜底。
2. 仅统一内部 `id` / `parent_id`；团队任务 `id` 由服务端生成且不可由客户端提交，个人台账新建、导入自动生成与聊天创建由前端使用 `crypto.getRandomValues` 离线生成。展示用 `code` / `taskId` 规则不变。
3. 个人台账已有旧 ID `T-YYYYMMDD-NNN` 原样保留且继续合法（`isValidTaskId` 兼容两套格式），仅新建任务使用新格式。旧个人数据不迁移、不改写 GitLab 同步文件协议；未来真正迁移旧个人任务时如出现重号再由迁移流程处理。
4. 新增 `004_unify_task_ids.sql` 重建 `tasks`（`id TEXT PRIMARY KEY`、`parent_id TEXT`）与 `audit_log`（`entity_id TEXT`），为团队存量任务（含归档）按 `created_at` 的 UTC 日期生成新 ID，重映射父子关系与任务审计引用，其他实体审计 ID 转为字符串，全局 `rev` 自增一次并写入全部任务。`db.init_db` 迁移期间关闭外键，结束后执行 `PRAGMA foreign_key_check`。
5. 前端团队任务 DTO/缓存/API/历史/权限/导入/同步备份全链路改为字符串 ID；新增 `kv.taskCacheVersion = 2`，旧缓存首次同步自动全量刷新以清理旧数字 ID 行。`taskExt` 旧数字键不迁移、不删除（功能已废弃）。
6. 本次不实现两个台账之间的实际任务迁移功能，不将展示用任务ID 全局唯一化，也不引入前端自动化测试框架。

## 5. 影响与风险

- **迁移不可逆**：`004` 会改写团队全部任务 ID 与审计引用；升级前应先用现有备份能力留档，异常时从迁移前备份恢复。
- **旧数字 ID 失效**：团队 API 路径、审计、客户端缓存与 GitLab 团队备份文件中的旧数字 ID 不再有效；团队 GitLab 备份为单向推送，下次推送会覆盖为字符串 ID。
- **缓存兼容**：`taskCacheVersion` 缺失或不为 `2` 时触发全量同步；`taskExt` 旧键不保证与迁移后任务重新关联。
- **展示编号冲突风险**：`code` / `taskId` 仍可能跨台账重复，符合本次共识，由未来迁移流程负责冲突处理。
- **随机碰撞风险**：生成时做存在性检查，数据库唯一约束兜底；迁移碰撞概率极低，失败整体回滚。

## 6. 决策状态

| 项目 | 内容 |
|---|---|
| 决策编号 | 公共 `0001` |
| 适用模块 | `ccteamtask`、`dsh-ccteamtask`（跨模块） |
| 状态 | 已采纳 |
| 决策日期 | 2026-12-24 |
| 关联决策 | 设计方案 D02/D03/D16/D17/D18/D25/D26；模块决策 `ccteamtask-0004`、`dsh-ccteamtask-0002` 至 `0005` 引用本规则 |

## 7. 参考资料

- [`../ccteamtask设计方案V1.5.md`](../ccteamtask设计方案V1.5.md) 第 6 章
- [`../../ccteamtask/docs/database-design.md`](../../ccteamtask/docs/database-design.md)
- [`../../ccteamtask/docs/api-design.md`](../../ccteamtask/docs/api-design.md)
- [`../../dsh-ccteamtask/docs/architecture.md`](../../dsh-ccteamtask/docs/architecture.md)
- [`../../dsh-ccteamtask/docs/development-guide.md`](../../dsh-ccteamtask/docs/development-guide.md)
- [`../../CHANGELOG.md`](../../CHANGELOG.md) 2026-12-24“统一团队与个人台账任务内部 ID 格式”
- 关联决策：[`0002-gitlab-team-data-migration.md`](0002-gitlab-team-data-migration.md)
