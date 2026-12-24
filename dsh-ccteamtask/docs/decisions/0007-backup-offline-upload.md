# dsh-ccteamtask-0007：备份恢复页离线上传与恢复后缓存同步（dsh-ccteamtask-0007）

## 1. 背景与问题

备份恢复页需要支持管理员选择本机离线文件：数据库区上传 `.db` 备份文件到服务端并进入备份列表；GitLab 迁移区读取本地迁移快照 JSON 直接校验预览与恢复，无需连接 GitLab。同时，用户反馈整库恢复后团队台账未立刻显示备份版本数据，排查原因为服务端 `rev` 回退而客户端保留较高的 `kv.lastRev`，增量同步返回空数据且 `fullSync` 取历史最大值导致后续仍可能漏同步。跨模块决策与后端实现见公共决策 [`0003`](../../../docs/decisions/0003-offline-backup-upload.md)。

## 2. 约束条件

- 仅 `system_admin` 的备份恢复页可用；离线或无权时不显示/禁用写操作入口。
- 个人数据与离线快照只在管理员主动选择文件时由浏览器读取；个人数据永不上传，不新增前端依赖。
- 离线快照与 GitLab 提交来源互斥，共用同一套快照详情/恢复模式/校验预览/确认恢复/结果展示逻辑。
- 前端无自动化测试框架，验证以 `node build.mjs` 构建与 DSH 宿主手工验收为准；不得把未执行场景描述为已通过。

## 3. 候选方案

| 决策点 | 方案 | 优点 | 缺点 |
|---|---|---|---|
| 数据库备份上传 | A. 复用现有 JSON 请求封装改为原始二进制 | 改动小 | 与后端最终选用的 `multipart/form-data` 不匹配 |
| 数据库备份上传 | B. `api.ts` 支持 `FormData` 并新增 `api.upload`（采纳） | 浏览器自动设置 multipart 边界；与后端 `UploadFile` 契约一致 | 需要处理不设置 `Content-Type` 的请求分支 |
| 离线快照来源 | A. 在视图新增独立的离线恢复流程 | 与 GitLab 流程隔离 | 重复恢复模式/数据域/预览/确认/结果逻辑，维护成本高 |
| 离线快照来源 | B. 新增 `offlineFile` 状态并与 `selectedCommit` 互斥，复用现有流程（采纳） | 改动集中、行为一致 | 需要确保两处来源切换时清理旧状态与弹窗 |
| 恢复后缓存刷新 | A. 仅调用现有 `syncNow(false)` 增量同步 | 改动最小 | 服务端 `rev` 回退时增量结果为空，无法刷新 |
| 恢复后缓存刷新 | B. 恢复成功后 `syncNow(true)` 全量同步，并修正 `lastRev` 与增量回退检测（采纳） | 本页及其他客户端均能自动恢复一致缓存 | 需要全量重建一次本地团队缓存 |

## 4. 最终决策

采纳方案 B，落地规则如下：

1. `api.ts`：`RequestOptions` 增加 `formData?: FormData`；存在 `formData` 时不设置 `Content-Type` 并直接作为请求体；新增 `api.upload(path, file: File)`，用 `FormData` 的 `file` 字段上传。
2. `gitlabMigration.ts`：新增 `readOfflineMigrationSnapshot(file)` 读取 `file.text()` 并解析 JSON，无效 JSON 抛 `GitLabError('离线快照文件不是有效的 JSON')`；若为 `{snapshot: {...}}` 导出响应则解包，否则按裸快照返回。
3. `BackupAdminView.tsx`：
   - `TRIGGER_LABELS` 新增 `upload: '离线上传'`；
   - 数据库区新增隐藏 `.db` 文件选择与“上传备份文件”按钮，上传中禁用写操作，成功后提示备份 ID 并刷新列表与操作记录；
   - GitLab 区新增“选择离线快照文件”，读取成功后清空历史提交选择、预览、结果与确认弹窗，展示离线快照详情；`selectCommit` 成功时清空 `offlineFile` 保持互斥；恢复请求 `commit_id` 取 `selectedCommit?.id ?? null`；提示与确认弹窗按来源显示 GitLab 提交或离线文件名；错误提示沿用现有 `errorMessage`；
   - 整库恢复确认成功后立即执行 `await syncNow(true).catch(() => undefined)`，再刷新备份列表与操作记录。
4. `teamStore.ts`：`fullSync` 将 `KEY_LAST_REV` 设为服务端 `data.rev`；`incrementalSync` 在 `data.rev < lastRev` 时调用 `fullSync()` 全量重建团队任务缓存，增量事务内同样将 `lastRev` 设为 `data.rev`。
5. 文档与测试：前端功能需求、架构、开发指南、安全、测试计划新增 `TC-UI-BACKUP-07/08` 并更新 `TC-UI-BACKUP-02` 预期，状态保持“未执行”；`node build.mjs` 构建通过并更新 `lib/client.js`。

## 5. 影响与风险

- 离线快照直接携带在 `preview`/`restore` 请求体中，与 GitLab 快照一致受服务端结构/校验和/引用校验约束；大文件仅受浏览器与请求体限制，不新增服务端落盘。
- 整库恢复后当前管理员 Token 可能随备份回滚而失效；`syncNow(true)` 可能因此返回 401 并触发前端清理凭据，恢复结果提示与重新登录流程保持不变。
- 其他管理员执行整库恢复时，本客户端最迟在下一次增量同步检测到 `rev` 回退并自动全量重建缓存。
- 已通过 `node build.mjs`；DSH 宿主内离线上传、离线快照恢复与整库恢复后台账刷新手工验收尚未执行，前端无自动化测试。

## 6. 决策状态

| 项目 | 内容 |
|---|---|
| 决策编号 | `dsh-ccteamtask-0007` |
| 适用模块 | 前端 `dsh-ccteamtask`（备份恢复页、请求封装、团队缓存同步） |
| 状态 | 已采纳 |
| 决策日期 | 2026-12-24 |
| 关联决策 | 公共 `0003`（离线备份上传与离线迁移快照）、公共 `0002`（GitLab 数据迁移）、`dsh-ccteamtask-0003`（GitLab 分台账同步） |

## 7. 参考资料

- [`../functional-requirements.md`](../functional-requirements.md) §6.2 备份恢复与数据迁移
- [`../architecture.md`](../architecture.md) `api.ts` / `gitlabMigration.ts` / `BackupAdminView` / `teamStore`
- [`../development-guide.md`](../development-guide.md) 2026-12-24 变更记录
- [`../test-plan.md`](../test-plan.md) `TC-UI-BACKUP-02/07/08`
- [`../../../docs/decisions/0003-offline-backup-upload.md`](../../../docs/decisions/0003-offline-backup-upload.md)
- [`../../../CHANGELOG.md`](../../../CHANGELOG.md) 2026-12-24 备份恢复相关条目
