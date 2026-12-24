# 后端模块技术决策目录说明（ccteamtask/docs/decisions）

## 1. 目录用途

本目录记录后端模块 `ccteamtask` 的专属技术决策（背景、约束、备选方案、最终决策、影响与状态），用于追溯决策依据。公共/跨模块决策与记录约定见根目录 [`../../../docs/decisions/README.md`](../../../docs/decisions/README.md)。

## 2. 当前文件

| 文件 | 用途 |
|---|---|
| `README.md` | 本目录说明 |
| [`0001-deployment-offline-release.md`](0001-deployment-offline-release.md) | 部署载体与离线生产发布决策：支持本地/Docker/K8s 单进程单副本部署与离线发布包，修订设计方案中 Docker/K8s 排除表述 |
| [`0002-online-backup-restore.md`](0002-online-backup-restore.md) | 在线数据库备份/恢复与自动备份运维模型：在线备份 API、离线备份上传（2026-12-24 修订，`python-multipart`、`trigger=upload`）、维护独占门控恢复、`pre_restore` 安全备份、独立 `operations.jsonl`、每日调度与旧备份保留清理；跨模块决策见公共 `0003` |
| [`0003-global-task-types.md`](0003-global-task-types.md) | 团队任务类型改为全局元数据：`task_types` 表与 11 个预置类型、增删改权限、引用校验、审计与个人本地类型目录分离 |
| [`0004-client-generated-task-code.md`](0004-client-generated-task-code.md) | 展示用任务编号 `code` 改由客户端生成：服务端必填/全局唯一校验、可编辑不级联、迁移 `003` 重排存量编号，与内部统一 ID 分离 |

## 3. 编写与维护要求

- 遵循 [`../../../docs/ai/documentation-standards.md`](../../../docs/ai/documentation-standards.md) 与 [`../../../docs/decisions/README.md`](../../../docs/decisions/README.md)。
- 文件名使用 `NNNN-<主题>.md`，文内注明完整编号（如 `ccteamtask-0001`）、适用模块、决策状态、决策日期与关联决策。
- 已采纳决策被替代或废弃时更新原记录状态并链接新记录，不直接删除历史记录。
- 新增决策记录后同步更新本 README 与 [`../README.md`](../README.md)。
