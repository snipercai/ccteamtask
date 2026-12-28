# 前端模块决策记录（dsh-ccteamtask）

本目录存放 `dsh-ccteamtask` 前端模块专属技术决策记录。公共决策与 D01–D27 以根目录 [`docs/decisions/README.md`](../../../docs/decisions/README.md) 和 [`ccteamtask设计方案V1.5.md`](../../../docs/ccteamtask设计方案V1.5.md) 为准；本目录只记录前端模块级的新增或修订决策。

## 当前记录

| 编号 | 文件 | 主题 | 状态 |
|---|---|---|---|
| `dsh-ccteamtask-0001` | [`0001-team-ledger-reuse-personal.md`](0001-team-ledger-reuse-personal.md) | 团队台账页复刻个人台账页全部功能并纳入团队导入导出 | 已采纳 |
| `dsh-ccteamtask-0002` | [`0002-reminder-dual-ledger-edit.md`](0002-reminder-dual-ledger-edit.md) | 待办提醒聚合双台账并复用团队任务编辑 | 已采纳 |
| `dsh-ccteamtask-0003` | [`0003-gitlab-per-ledger-sync.md`](0003-gitlab-per-ledger-sync.md) | GitLab 同步按台账独立配置与团队单向备份 | 已采纳 |
| `dsh-ccteamtask-0004` | [`0004-reminder-category-config.md`](0004-reminder-category-config.md) | 待办提醒分类按用户本地可配置 | 已采纳 |
| `dsh-ccteamtask-0005` | [`0005-topbar-config.md`](0005-topbar-config.md) | 顶部统计与提醒栏按用户本地可配置 | 已采纳 |
| `dsh-ccteamtask-0006` | [`0006-ledger-chat-host-tools.md`](0006-ledger-chat-host-tools.md) | 台账助手复用宿主工具与审批交互 | 已采纳 |
| `dsh-ccteamtask-0007` | [`0007-backup-offline-upload.md`](0007-backup-offline-upload.md) | 备份恢复页离线上传与整库恢复后缓存同步 | 已采纳 |
| `dsh-ccteamtask-0008` | [`0008-assistant-native-dialog.md`](0008-assistant-native-dialog.md) | 个人台账助手对齐 DSH 原生对话框与模型选择修复 | 已采纳 |
| `dsh-ccteamtask-0009` | [`0009-assistant-snapshot-trimming.md`](0009-assistant-snapshot-trimming.md) | 个人台账助手提示词与台账快照按需裁剪 | 已采纳 |
| `dsh-ccteamtask-0010` | [`0010-assistant-team-ledger.md`](0010-assistant-team-ledger.md) | 台账助手扩展支持团队台账查询与任务操作 | 已采纳 |

## 约定

- 按 [`docs/decisions/README.md`](../../../docs/decisions/README.md) 的记录结构与维护要求编写。
- 一篇记录只描述一项决策，注明适用模块（`dsh-ccteamtask`）与关联设计方案章节/决策编号。
- 决策被替代或废弃时更新原记录状态并链接新记录，不删除历史记录。
