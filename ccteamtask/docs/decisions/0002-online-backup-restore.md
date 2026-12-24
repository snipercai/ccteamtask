# 0002 在线数据库备份/恢复与自动备份运维模型（ccteamtask-0002）

## 1. 决策背景与问题

团队数据为 SQLite 单文件，需要在不停止服务、不依赖外部运维工具的前提下提供整库备份与恢复能力，并覆盖定时备份、恢复失败兜底、操作审计与旧备份清理。`ccteamtask-0001` 仅建议备份使用 Python 标准库在线备份 API，未定义恢复门控、操作记录、调度与保留策略。

## 2. 约束条件

- SQLite 单进程、单文件、WAL 模式；备份必须是一致性快照，恢复期间不能有并发读写破坏一致性。
- 恢复是整库覆盖（用户、Token、任务、审计），可能使当前管理员 Token 失效；失败不能破坏活动库。
- 操作记录在整库恢复后仍需保留，不能写入会被恢复覆盖的业务库。
- 仅 `system_admin` 可操作（`permissions.can_manage_backups`）。初始不提供备份下载/上传/手工删除接口；2026-12-24 修订（见公共决策 `0003`）：新增离线上传接口 `POST /api/v1/admin/backups/upload`，下载与手工删除接口仍不提供。
- 不引入外部运维工具或独立任务队列；调度随应用进程运行，单副本部署约束不变。2026-12-24 修订：为解析备份上传的 `multipart/form-data` 表单，引入纯 Python 依赖 `python-multipart>=0.0.9`（见公共决策 `0003` 与部署指南）。

## 3. 候选方案

| 方案 | 优点 | 缺点 |
|---|---|---|
| A. 依赖外部 `sqlite3` CLI/定时任务 | 不增加应用代码 | 依赖外部环境，无法原子完成权限校验、操作记录与安全备份 |
| B. 恢复时重启服务替换文件 | 实现直接 | 需要进程管理配合且中断服务，无法在应用内统一校验与回滚 |
| C. 应用内在线备份 + 进程内维护门控恢复 + 独立操作日志 | 不重启服务、可校验可回滚、权限/记录统一 | 需实现访问租约与备份清理逻辑，单进程内需协调请求生命周期 |

## 4. 最终决策

采纳方案 C，具体规则如下：

1. **备份**：使用 SQLite 在线备份 API 生成单文件快照，默认写入数据库同级 `backup/YYYY-MM/`；校验完整性、计算 SHA-256 并原子重命名；文件与目录尽力设为仅服务进程可读写（`0o600`/`0o700`）。
2. **操作记录**：备份/恢复/清理操作追加到备份根目录 `operations.jsonl`，不写业务库、不递增 `meta.rev`；读取兼容旧记录缺失字段（如 `removedBackups`）。
3. **恢复门控与安全备份**：恢复接口使用短连接完成认证后进入进程内维护独占门控，等待在途数据库访问结束并阻塞新访问；先自动生成 `pre_restore` 安全备份并记录操作，再对活动库执行 WAL checkpoint、原子替换并校验。旧版本备份先在暂存副本执行迁移，高版本拒绝；恢复失败不替换活动库或尝试回滚，失败操作保留记录。
4. **定时备份**：`BACKUP_ENABLED=true`（默认）时由应用生命周期启动每日任务，按服务器本地 `BACKUP_TIME`（默认 `04:00`）触发；错过时段不补跑。
5. **保留与清理**：新增 `BACKUP_RETENTION_DAYS`（默认 `30`，`0` 关闭；非法值启动报错）。每次成功自动/手工备份后按文件修改时间清理 `BACKUP_DIR/YYYY-MM/` 中超期 `.db`，始终保留最新至少 1 份并移除空月份目录；`pre_restore` 安全备份不触发清理；被删备份 ID 写入操作记录 `removedBackups`。
6. **接口与错误**：提供仅管理员可用的 `GET/POST /api/v1/admin/backups`、`POST /api/v1/admin/backups/upload`、`POST /api/v1/admin/backups/restore`、`GET /api/v1/admin/backups/operations`；错误码包含 `backup_not_found`、`backup_incompatible`、`invalid_backup`、`backup_too_large`、`backup_failed`、`restore_failed`。恢复不能提供“只恢复部分数据域”选项，部分域恢复由 GitLab 迁移能力承担（见公共决策 `0002`）。
7. **离线备份上传（2026-12-24 修订，见公共决策 `0003`）**：新增 `POST /api/v1/admin/backups/upload`，同步 `def` 路由接收 `multipart/form-data` 的 `file` 字段（`UploadFile`，`python-multipart` 解析），使用短连接认证 `require_backup_admin_detached`，上传期间不占用数据库连接；`backup_service.upload_backup` 分块写入 `<BACKUP_DIR>/YYYY-MM/` 隐藏临时文件并限制 512 MB，复用 `_validate_source` 校验完整性/版本/核心表后计算 SHA-256、设置 `0o600`、原子重命名为 `upload-YYYYMMDD-HHMMSS.db`，记录 `type=backup, trigger=upload` 操作；失败清理临时文件并记录失败操作；空文件/损坏/缺表返回 422 `invalid_backup`，高版本 409 `backup_incompatible`，超限 413 `backup_too_large`。上传后的文件进入备份列表并复用现有整库恢复流程。

## 5. 影响与风险

- 恢复期间请求会短暂等待，当前 Token 可能随整库恢复失效；调用方需提示并处理重新登录。整库恢复会使服务端 `meta.rev` 回退到备份版本，客户端需按服务端 `rev` 全量重建团队缓存（详见公共决策 `0003` 与 `dsh-ccteamtask-0007`）。
- 离线备份上传会向备份目录写入文件并占用磁盘空间，上传大小上限为 512 MB；文件参与后续按天保留清理，失败不会落盘。
- 自动备份与清理的真实定时触发、生产磁盘容量与权限、真实生产数据恢复尚未在生产环境验证；已有 pytest 临时数据库覆盖。
- 进程内调度与维护门控依赖单进程单副本部署；多 worker/多副本会破坏一致性与调度唯一性，仍属排除项。
- `operations.jsonl` 独立于业务库，需与备份目录一同纳入运维权限与保留管理。

## 6. 决策状态

| 项目 | 内容 |
|---|---|
| 决策编号 | `ccteamtask-0002` |
| 适用模块 | 后端 `ccteamtask`（备份/恢复/运维） |
| 状态 | 已采纳（2026-12-24 修订：新增离线备份上传与 `python-multipart` 依赖，见公共决策 `0003`） |
| 决策日期 | 2026-12-24 |
| 关联决策 | 设计方案 D02/D10/D12/D13/D15；`ccteamtask-0001`（部署与离线发布）；公共 `0002`（GitLab 迁移）；公共 `0003`（离线备份上传与离线迁移快照） |

## 7. 参考资料

- [`../api-design.md`](../api-design.md) 备份与恢复接口
- [`../architecture.md`](../architecture.md) 备份服务与维护门控
- [`../database-design.md`](../database-design.md) 备份目录与保留
- [`../deployment-guide.md`](../deployment-guide.md) 备份与升级回滚
- [`../test-plan.md`](../test-plan.md) `TC-BACKUP`
- [`../../../CHANGELOG.md`](../../../CHANGELOG.md) 2026-12-24 在线备份/恢复、离线备份上传与旧备份清理条目
- [`../../../docs/decisions/0002-gitlab-team-data-migration.md`](../../../docs/decisions/0002-gitlab-team-data-migration.md)
- [`../../../docs/decisions/0003-offline-backup-upload.md`](../../../docs/decisions/0003-offline-backup-upload.md)
- 实施计划（本地文件，未纳入版本库）：`.trae/documents/backup-restore-offline-upload.md`
