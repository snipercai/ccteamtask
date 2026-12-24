# 0003 离线备份上传与离线迁移快照恢复（跨模块）

## 1. 背景与问题

备份恢复页原先只支持恢复服务端备份目录中已有的 `.db` 文件，以及从 GitLab 历史提交读取迁移快照；离线迁移或应急恢复时，管理员需要把本机离线备份文件导入页面使用。实施计划见本地计划文件 `.trae/documents/backup-restore-offline-upload.md`（未纳入版本库），实际落地记录见 [`CHANGELOG.md`](../../CHANGELOG.md) 2026-12-24 相关条目。

同时需要解决实施过程中发现的两个一致性问题：整库恢复后服务端 `meta.rev` 回退导致团队台账缓存不立即更新；GitLab 备份快照经浏览器 JSON 往返后整数值浮点字段（如 `5.0`）变为整数（`5`），旧校验和按原始浮点计算导致恢复时报“快照校验和不匹配”。

## 2. 约束条件

- 服务端为团队数据唯一权威，权限判断只在 `ccteamtask/app/permissions.py`；备份与迁移接口仅 `system_admin` 可访问。
- 后端路由使用同步 `def`，不使用 `async def`；不引入 ORM、`aiosqlite`、消息队列或外部运维工具。
- 备份上传必须复用现有完整性、版本（不高于当前代码）与核心表校验；失败不得落盘或影响活动库；上传大小上限 512 MB。
- 离线部署环境无外网，新增依赖必须为纯 Python wheel，并同步进入 `pyproject.toml`、`Dockerfile`、离线 wheelhouse 命令与部署文档。
- 客户端增量同步依赖 `meta.rev`；整库恢复可能使服务端 `rev` 低于客户端缓存 `lastRev`，客户端不得因此长期漏同步。
- 迁移快照需要在浏览器与服务端之间传递；JavaScript 数值不区分 `5` 与 `5.0`；已保存到 GitLab 的历史快照必须继续可恢复，同时篡改数据仍需拒绝。

## 3. 候选方案

| 决策点 | 方案 | 优点 | 缺点 |
|---|---|---|---|
| 备份上传协议 | A. 原始二进制请求体（`application/octet-stream`） | 不新增依赖 | 读取请求体需要 `async def`，与后端“路由使用同步 `def`”约束冲突，且不是标准文件上传协议 |
| 备份上传协议 | B. `multipart/form-data` + `python-multipart` + FastAPI `UploadFile`（采纳） | 符合同步路由约束；标准表单上传；文件由 Starlette 临时缓冲并分块读取 | 新增一个纯 Python 依赖，需同步离线 wheelhouse、Dockerfile 与部署文档 |
| 离线迁移快照 | A. 浏览器读取本地快照 JSON 后复用现有 `preview`/`restore` 接口（采纳） | 不新增服务端存储与接口；复用校验/安全备份/操作记录 | 快照不持久化到服务端，需要管理员本地保留文件 |
| 快照校验和 | A. 仅接受旧版浮点校验和 | 不改历史逻辑 | 新快照在浏览器往返后必然失配，无法恢复 |
| 快照校验和 | B. 校验和规范化整数值浮点数并兼容旧版校验和（采纳） | 新旧快照均可恢复；篡改数据仍拒绝 | 校验逻辑增加旧版兼容分支，需要测试覆盖 |

## 4. 最终决策

采纳“multipart 表单上传 + 浏览器本地读取离线快照 + 数值规范化校验和”方案，具体规则如下：

1. **离线数据库备份上传**：新增 `POST /api/v1/admin/backups/upload`（`status_code=201`，同步 `def`），参数 `file: UploadFile = File(...)`，使用 `require_backup_admin_detached` 短连接认证，上传期间不占用数据库连接；`backup_service.upload_backup` 从 `UploadFile.file` 分块读取并写入 `<BACKUP_DIR>/YYYY-MM/` 隐藏临时文件，累计超过 `MAX_UPLOAD_BYTES`（512 MB）返回 413 `backup_too_large`；空文件或校验失败返回 422 `invalid_backup`，版本过高返回 409 `backup_incompatible`；校验通过后计算 SHA-256、设置 `0o600`、原子重命名为 `upload-YYYYMMDD-HHMMSS.db`，记录 `type=backup, trigger=upload` 成功操作；失败清理临时文件并记录失败操作。前端 `api.ts` 新增 `api.upload`（`FormData` 的 `file` 字段），`BackupAdminView` 数据库区新增“上传备份文件”，成功后刷新备份列表与操作记录。
2. **后端新增依赖**：`pyproject.toml`、`Dockerfile` 增加 `python-multipart>=0.0.9`；开发、离线 wheelhouse 下载/安装命令、Docker 构建与部署验证说明同步包含该依赖。离线 wheelhouse 下载与临时 venv 离线安装已重新验证（`fastapi`、`pydantic`、`uvicorn`、`python-multipart` 导入成功）。
3. **操作记录触发方式**：迁移恢复接口保持请求/响应结构不变，`commit_id` 存在时操作 `trigger=gitlab`，省略时（离线快照）操作 `trigger=upload`；前端触发方式标签新增 `upload: 离线上传`。
4. **离线迁移快照**：`gitlabMigration.ts` 新增 `readOfflineMigrationSnapshot` 读取本地 JSON，兼容裸快照与导出接口 `{"snapshot": ...}` 包装；`BackupAdminView` 新增“选择离线快照文件”，与 GitLab 历史提交来源互斥，复用快照详情、恢复模式/数据域、校验预览、确认恢复与结果展示，恢复请求 `commit_id=null`；不写入 GitLab、不在服务端额外落盘。
5. **校验和兼容**：`migration_service._canonical` 对数值做规范化（整数值浮点数转整数，`5.0` 与 `5` 等价）；`validate_snapshot` 同时接受新规范化校验和与旧版校验和（按 `tasks[].workload`、`auditLogs[].changes.workload` 还原浮点后按旧算法重算），已上传到 GitLab 的历史快照无需重新备份即可恢复；实际篡改数据仍返回 422 `invalid_snapshot`；审计指纹共用规范化 `_canonical`，合并恢复时 `5` 与 `5.0` 等价。
6. **前端恢复一致性与缓存同步**：整库恢复确认成功后立即执行 `syncNow(true)` 全量同步团队缓存；`teamStore.fullSync` 将 `lastRev` 设为服务端返回的 `rev`（不再取历史最大值）；`incrementalSync` 检测到服务端 `rev < lastRev`（如其他管理员整库恢复）时自动改为 `fullSync()` 全量重建缓存并刷新用户目录与任务类型。详情见前端决策 `dsh-ccteamtask-0007`。
7. **验证与未执行**：后端 `pytest -q` 101 passed（新增离线备份上传用例、离线快照触发标记、校验和数值往返与旧版兼容用例 `TC-BACKUP-11/12`、`TC-MIGRATE-09/10`）；前端 `node build.mjs` 构建通过；DSH 宿主内界面手工验收（`TC-UI-BACKUP-07/08` 及整库恢复后台账即时刷新）与前端自动化测试未执行。

## 5. 影响与风险

- 离线部署必须重新生成包含 `python-multipart` 的 wheelhouse 并更新 Docker 基础镜像构建；仅替换源码不更新依赖会导致上传接口启动或调用失败。
- 上传文件会进入备份目录并参与后续按天保留清理（按上传后的文件修改时间计算），需保证备份目录磁盘空间与权限；上传接口仅允许管理员使用且限制大小与格式。
- 旧版校验和兼容分支只对已知 REAL 字段做浮点还原，不改变其他数据校验强度；如果未来快照新增浮点字段，需要同步扩展兼容逻辑或依赖规范化校验和。
- 整库恢复后服务端 `rev` 可能回退，所有在线客户端在下一次增量或恢复端主动全量同步时刷新缓存；其他标签页或客户端最迟在下一次增量检测到 `rev < lastRev` 时自动全量重建。
- 真实 GitLab 仓库恢复与 DSH 宿主界面验收仍需部署/宿主环境手工执行。

## 6. 决策状态

| 项目 | 内容 |
|---|---|
| 决策编号 | 公共 `0003` |
| 适用模块 | `ccteamtask`、`dsh-ccteamtask`（跨模块） |
| 状态 | 已采纳 |
| 决策日期 | 2026-12-24 |
| 关联决策 | 设计方案 D02/D10/D12/D13/D15；公共 `0002`（GitLab 数据迁移）；`ccteamtask-0001`（离线发布）、`ccteamtask-0002`（在线备份/恢复）；`dsh-ccteamtask-0003`（GitLab 分台账同步）、`dsh-ccteamtask-0007`（备份恢复页与缓存同步） |

## 7. 参考资料

- 实施计划（本地文件，未纳入版本库）：`.trae/documents/backup-restore-offline-upload.md`
- [`../../ccteamtask/docs/api-design.md`](../../ccteamtask/docs/api-design.md)
- [`../../ccteamtask/docs/architecture.md`](../../ccteamtask/docs/architecture.md)
- [`../../ccteamtask/docs/deployment-guide.md`](../../ccteamtask/docs/deployment-guide.md)
- [`../../ccteamtask/docs/decisions/0002-online-backup-restore.md`](../../ccteamtask/docs/decisions/0002-online-backup-restore.md)
- [`../../dsh-ccteamtask/docs/functional-requirements.md`](../../dsh-ccteamtask/docs/functional-requirements.md)
- [`../../dsh-ccteamtask/docs/decisions/0007-backup-offline-upload.md`](../../dsh-ccteamtask/docs/decisions/0007-backup-offline-upload.md)
- [`../../CHANGELOG.md`](../../CHANGELOG.md) 2026-12-24 备份恢复相关条目
- 关联决策：[`0002-gitlab-team-data-migration.md`](0002-gitlab-team-data-migration.md)
