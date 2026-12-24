# dsh-ccteamtask-0003：GitLab 同步按台账独立配置与团队单向备份（dsh-ccteamtask-0003）

## 1. 背景与问题

原有 GitLab 同步面向个人台账，执行拉取、三向合并、推送、历史与共享数据清理。团队台账是服务端唯一权威且刷新会覆盖本地缓存，不适合双向拉取合并；但用户希望把团队任务另存到 GitLab 作为离线备份。需要在同一同步页中支持个人与团队两种台账，且互不干扰。

## 2. 约束条件

- 个人台账沿用既有 GitLab 双向同步语义与文件格式，不因团队台账接入而回归。
- 团队缓存只读、个人数据永不上传；团队同步只能读取当前用户可见的团队缓存与全局任务类型，不得回写缓存或服务端。
- 配置与 Token 按用户本地隔离，不写入后端/日志/错误 URL；不新增服务端 GitLab 集成。
- 自动同步周期、范围、失败必须按台账独立，不能因团队推送失败阻塞个人同步。
- 与管理员“GitLab 数据迁移备份/恢复”（公共决策 `0002`）使用不同配置、不同默认路径与不同快照格式，避免互相覆盖。

## 3. 候选方案

| 方案 | 优点 | 缺点 |
|---|---|---|
| A. 个人与团队共用一个同步配置/文件 | 实现简单 | 文件格式与方向冲突，团队拉取会破坏只读缓存，个人双向合并语义不适用 |
| B. 按台账独立配置与状态，团队仅单向推送备份文件 | 互不影响，保留个人全功能，团队只读约束不被破坏 | 配置项与 UI 增多，需要兼容旧版默认配置与旧键迁移 |
| C. 团队同步由后端定时推送 GitLab | 不依赖浏览器 | 需服务端保存 GitLab Token 与网络依赖，超出前端插件边界 |

## 4. 最终决策

采纳方案 B：

1. 新增 `SyncLedger = 'personal' | 'team'`；个人台账沿用 `dsh-ccteamtask:gitlab-sync` 与 `:state` 键，团队台账使用 `:team` 后缀独立键；新增启用台账键 `dsh-ccteamtask:gitlab-sync-ledgers`，默认仅 `personal`，兼容旧版配置。每个台账独立保存连接地址、项目、分支、文件路径、Token、兼容模式、同步范围与自动周期/状态。
2. 个人台账保留立即同步、仅拉取、首次初始化、版本历史、共享数据清理等既有能力；团队台账默认文件路径为 `data/ccteamtask-team.json`（个人默认 `data/ccteamtask.json`），仅提供“推送备份”。
3. 团队推送通过 `mapTeamTasksToRecords`（负责人转用户名、任务类型取编码、最后更新取日期）与 `getTeamLedgerSyncSnapshot` 读取团队缓存/任务类型，仅按配置范围筛选并保留范围外远端任务后提交独立 JSON 文件（带 `ledger: "team"` 与全局 `taskTypes`）；不拉取、不写本地团队缓存或服务端；不提供回滚与清理；未登录或团队缓存为空时跳过推送。
4. 自动同步调度按已启用台账逐个判断周期与状态执行（个人 `syncNow`、团队登录后 `pushTeamBackup`），失败互不影响；同步页支持台账多选与配置切换，按当前台账展示状态、范围预览、结果与错误。
5. Token 与配置仅保存在当前用户本地命名空间，不写日志/错误 URL，不进入 GitLab 备份内容。

## 5. 影响与风险

- 团队推送只覆盖团队任务与全局类型，不含用户资料、审计与服务端快照元数据；完整跨环境迁移应使用管理员“备份恢复”页的 GitLab 数据迁移能力，两者不可互换。
- 团队备份为单向覆盖式推送，不检测远端是否被他人修改，也不保留本地历史版；版本追溯依赖 GitLab 提交历史与个人台账同步能力。
- 真实 GitLab 仓库联调、CORS、查询参数 Token 兼容模式与自动调度真实触发尚未执行（仅临时逻辑自检与构建通过）。

## 6. 决策状态

| 项目 | 内容 |
|---|---|
| 决策编号 | `dsh-ccteamtask-0003` |
| 适用模块 | 前端 `dsh-ccteamtask`（同步页/GitLab 同步） |
| 状态 | 已采纳 |
| 决策日期 | 2026-12-24 |
| 关联决策 | 设计方案 D16/D17/D19/D25；公共 `0002-gitlab-team-data-migration` |

## 7. 参考资料

- [`../functional-requirements.md`](../functional-requirements.md) GitLab 同步
- [`../architecture.md`](../architecture.md) `sync.ts` 与同步台账配置
- [`../development-guide.md`](../development-guide.md) 同步配置与存储键
- [`../test-plan.md`](../test-plan.md) `TC-UI-TYPE-03`
- [`../../../CHANGELOG.md`](../../../CHANGELOG.md) 2026-12-24 GitLab 同步按台账独立配置条目
- [`../../../docs/decisions/0002-gitlab-team-data-migration.md`](../../../docs/decisions/0002-gitlab-team-data-migration.md)
