# dsh-ccteamtask-0005：顶部统计与提醒栏按用户本地可配置（dsh-ccteamtask-0005）

## 1. 背景与问题

工作台顶部提醒栏原固定展示 3 个统计项（今日/本周待办数量、延期数量）与 5 组 8 个提醒按钮，统计只读取个人台账，按钮周期只有日/周。用户需要按个人习惯选择统计项、定义提醒分组与按钮文字、支持更多重置周期，统计范围需与待办提醒页一致覆盖个人与团队台账。

## 2. 约束条件

- 配置与勾选状态仅当前用户本地生效，按 `userId` 隔离，不新增后端/API、不改团队共享数据、不参与 GitLab 同步。
- 统计只统计个人与团队聚合后的叶子任务，口径需与待办提醒/任务状态规则一致，不能重复计算已延期任务。
- 需兼容既有 `dsh-ccteamtask:reminder-checks` 旧版勾选结构，避免升级后无谓丢失当日/本周状态。
- 配置入口只在待办提醒页“页面设置”中增加区段，不影响个人台账/团队台账共用弹窗的原有行为。
- 不引入新存储键，复用按用户隔离的 `useTablePrefs`。

## 3. 候选方案

| 方案 | 优点 | 缺点 |
|---|---|---|
| A. 统计与提醒固定不变，仅增加少量开关 | 改动最小 | 无法满足自定义统计、分组、按钮文字与周期需求 |
| B. 配置存后端/团队共享 | 可跨设备共享 | 需新增模型/API/权限与同步，顶部栏是个人使用偏好，收益低且扩大数据面 |
| C. 配置与勾选状态本地按用户持久化，复用 `table-prefs` 与独立 checks 键 | 无后端改动、隔离清晰、可兼容旧勾选状态 | 仅本机生效，换设备需重新配置；配置结构需清洗兜底 |

## 4. 最终决策

采纳方案 C，实际实现口径如下：

1. 新增 `reminderBarConfig.ts`：统计项共 16 项（待办 5、完成 5、工时 5、延期 1），周期为日/周/月/季度/年自然周期；默认统计为今日待办、本周待办、延期数量，默认 5 组 8 个提醒按钮。配置支持统计项多选与排序、提醒头与按钮增删改及排序；提醒头标题去空白必填且 1–10 字，按钮待办/完成文字必填，非法周期回落周，允许统计全不选与提醒头为空。
2. 统计范围：个人库 `db.tasks` 与团队缓存 `teamTasks` 经 `buildTeamRows` 聚合后的叶子任务。待办数量统计状态属于 `进行中/待启动/暂停` 且 `plannedDate` 落入周期、且 `isDelayed !== '是'`；完成数量统计状态 `已完成` 且 `actualDate` 落入周期；工时合计按 `actualDate` 累加已完成叶子任务工时并保留两位小数；延期数量统计非完成状态且 `isDelayed === '是'`，不限制周期。
3. 提醒按钮按各自周期计算 `periodKey`（日/周/月/季度/年），勾选状态升级为 `dsh-ccteamtask:reminder-checks` v2 `{ version: 2, checks: Record<buttonId,{periodKey,done}> }`；读取旧版 `{date,daily,weekStart,weekly}` 时按默认按钮 id 迁移，周期不匹配自然视为重置。
4. `useTablePrefs` 新增 `topBarConfig` / `setTopBarConfig`，随 `dsh-ccteamtask:table-prefs` 按用户隔离；默认 `null` 表示按当前语言使用默认配置。配置入口通过 `TopBarSettingsSection` 并入待办提醒页的 `PageSettingsModal`（仅提醒页传入），显式保存后立即作用于顶部栏，取消/关闭不生效。
5. 不新增后端字段或同步；顶部栏按配置顺序渲染，未选统计与空提醒头允许展示空状态。

## 5. 影响与风险

- 原计划摘要写“11 项统计”，实际落地已扩展为 16 项（增加 5 项工时合计）；本记录与 CHANGELOG/代码保持一致，后续以本记录及 `TOP_BAR_STATS` 为准。
- `reminder-checks` 新结构为 v2，若未来回退旧版本客户端将无法识别新结构；当前按单向升级与旧结构兼容读取处理。
- 统计口径变化（如延期排除、工时计入完成周期）会直接影响用户看到的数字，需要在手工验收中核对周/月/季/年边界与团队任务数据权限。
- 配置仅本机生效，DSH 宿主内界面验收与跨用户切换尚未执行；已通过构建及临时逻辑自检。

## 6. 决策状态

| 项目 | 内容 |
|---|---|
| 决策编号 | `dsh-ccteamtask-0005` |
| 适用模块 | 前端 `dsh-ccteamtask`（顶部提醒栏/页面设置） |
| 状态 | 已采纳 |
| 决策日期 | 2026-12-24 |
| 关联决策 | 设计方案 D16/D25/D26；`dsh-ccteamtask-0004`、`dsh-ccteamtask-0002` |

## 7. 参考资料

- [`../functional-requirements.md`](../functional-requirements.md) 顶部提醒栏
- [`../architecture.md`](../architecture.md) `reminderBarConfig.ts` / `ReminderBar`
- [`../development-guide.md`](../development-guide.md) 偏好与勾选状态
- [`../test-plan.md`](../test-plan.md) `TC-UI-REMIND-04`
- [`../../../CHANGELOG.md`](../../../CHANGELOG.md) 2026-12-24 顶部统计与提醒本地配置条目
