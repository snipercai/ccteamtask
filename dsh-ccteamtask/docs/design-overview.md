# 前端模块设计概览（dsh-ccteamtask）

## 1. 设计背景与模块定位

`dsh-ccteamtask` 是 DeepSeek Harness（DSH）的前端客户端插件，插件显示名为**团队任务台账**（英文 `Team Task Ledger`），插件 id 与 npm 包名均为 `dsh-ccteamtask`。它提供个人任务台账与团队协作视图、本地团队缓存、认证与同步能力。

**当前状态（2026-12-22）**：M0、M4–M6 前端源码与构建产物 `lib/client.js` 已落地，`node build.mjs` 构建通过，`npm pack --dry-run` 清单校验通过；**DSH 宿主内界面手工验收尚未执行**，前端未配置自动化测试，npm 发布与 DSH 安装/卸载均未执行（见 [`deployment-guide.md`](deployment-guide.md) 第 10 节）。本概览依据 [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) 与实际代码整理，属于设计导读，不替代设计方案。

| 项目 | 值 |
|---|---|
| 插件包名 / 模块 ID | `dsh-ccteamtask` |
| 插件显示名 | 团队任务台账（`Team Task Ledger`） |
| 当前版本 | `0.1.0` |
| 技术栈 | React 18 + Zustand 5 + esbuild 0.24（已移除 Dexie） |
| 本地存储 | `$DSH_HOME/storages/dsh-ccteamtask/` 下 JSON 文件（`kv.json` 与按 `userId` 的两库文件） |
| 数据权威 | 团队数据以服务端 `ccteamtask` API 为唯一权威；个人数据仅存本地 |
| 宿主依赖 | `@deepseek-ai/dsh >=0.2.2-rc.5` |

## 2. 设计目标（前端范围）

- 提供个人台账功能与交互（台账、待办提醒、看板、筛选、导入导出、GitLab 同步、台账助手等）；个人库独立命名，不迁移旧数据。GitLab 同步按台账独立配置与文件：个人台账双向同步，团队台账单向推送备份（不拉取、不覆盖团队数据）。
- 提供登录、团队台账、任务抽屉与历史、任务移动（修改上级）、指派、归档、用户管理等团队视图，团队数据全部通过服务端 API 读写（“我的台账”Tab 页已移除）。
- 本地个人库、团队缓存库与个人台账偏好/同步配置/日志等均按 `userId` 隔离，全部持久化在 `$DSH_HOME/storages/dsh-ccteamtask/`；团队服务不可用时个人台账仍可用，团队台账只读并提示数据可能过期。
- Token 与身份快照由专门模块管理，降低泄露风险；权限按钮提示仅改善交互，不构成安全边界。
- 保持可独立分发：esbuild 单 chunk 产物 `lib/client.js`，宿主依赖作为外部模块由 DSH 提供。

明确不做（与设计方案一致）：前端不直接写团队数据、不实现服务端权限判断、不引入新的后端或中转服务、不读取/迁移/删除旧浏览器数据与旧个人库、不把个人数据与 `taskExt` 上传服务端。

## 3. 设计文档导航

| 文档 | 内容 |
|---|---|
| [`functional-requirements.md`](functional-requirements.md) | 功能需求、使用方式、数据边界与验收要点 |
| [`architecture.md`](architecture.md) | 总体架构、插件加载、模块划分与依赖、数据流、本地存储与构建分发架构 |
| [`security.md`](security.md) | 信任边界、身份与 Token、权限提示、数据隔离、传输、渲染、日志与管理操作安全 |
| [`development-guide.md`](development-guide.md) | 开发环境、实际结构、构建与打包校验、启动/同步行为、开发约束与常见问题 |
| [`test-plan.md`](test-plan.md) | 测试范围、场景、执行方式与结果（当前手工验收未执行） |
| [`deployment-guide.md`](deployment-guide.md) | 构建校验、插件安装与卸载、首次登录、npm 发布与版本回滚 |
| [`decisions/`](decisions/README.md) | 前端模块专属决策记录 |
| [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) | 权威设计方案（跨模块需求、设计、数据模型、API、权限、测试场景与决策） |

## 4. 核心设计约定

- **服务端唯一权威**：团队数据读写、权限判断、乐观锁与审计均在服务端完成；前端只调用 API 并缓存只读团队任务。
- **本地存储与偏好隔离**：前端持久化位于 `$DSH_HOME/storages/dsh-ccteamtask/`；`users/u<userId>/personal.json` 与 `users/u<userId>/team-cache.json` 按 `userId` 隔离；个人台账键写入 `kv.json` 并经 `userStorage.ts` 追加 `:u<userId>` 后缀隔离且不做线上同步；旧浏览器 IndexedDB/localStorage 数据不读取、不迁移、不删除。
- **离线降级**：团队服务不可用时个人台账可读写，团队台账只读并提示数据可能过期；帮助文档展示上次按用户本地缓存的内容；不提供离线团队写队列。
- **Token 集中管理**：Token 仅存 `kv.json` 的 `dsh-ccteamtask:auth`，由 `auth/tokenStore.ts` 唯一接触；首次打开默认展示待办提醒且不自动弹出登录框，点击登录按钮才弹出登录框；401 自动清理并回到未登录工作台；Token 不进入 URL、日志、错误或 fetch query。
- **最小上传**：个人数据与历史本地 `taskExt` 永不上传；团队写操作必须经服务端 API，前端不绕过。
- **构建与分发**：插件 id `dsh-ccteamtask` 在 `cordis.patch.yml`、`index.js`、`build.mjs`、`lib/client.js` 四处一致；宿主依赖外部化，`lib/client.js` 为提交的单 chunk 产物。
- **团队台账复刻个人台账页**：团队台账复用个人台账页的树形虚拟表格、列偏好/页面设置、高级筛选、排序、行内编辑、标签、完成弹窗、日志、导入导出与详情抽屉；18 列映射团队字段，负责人只读并经指派变更，上级任务在编辑抽屉通过专用 `/move` 接口移动（不自动改任务 ID、不级联子任务 ID），批量删除改为批量归档，团队工时展示服务端值。详见模块决策 [`decisions/0001-team-ledger-reuse-personal.md`](decisions/0001-team-ledger-reuse-personal.md) 与公共决策 [`../../docs/decisions/0004-task-move.md`](../../docs/decisions/0004-task-move.md)。
- **待办提醒分类本地可配置**：提醒页工具栏独立“分类设置”弹窗以草稿方式配置；内置四分类可改名、显隐、排序与恢复默认（不可删除），自定义分类复用高级筛选条件并仅命中个人与团队叶子任务（可重复命中）；配置写入 `useTablePrefs.reminderCategories`，随 `dsh-ccteamtask:table-prefs:u<userId>` 按用户隔离，不参与线上同步、不改后端。
- **台账助手双台账**：同一底部助手支持个人与团队台账快照（独立缓存键、按台账意图裁剪 token）；团队动作带 `ledger:"team"`，确认后经 `teamStore` 服务端 API 执行，支持创建/修改/批量修改/指派/移动上级/归档；需登录且在线，离线只读；恢复/彻底删除、任务类型与用户管理不在范围；对话区顶部拖拽条支持调整高度并按用户持久化；详见模块决策 [`decisions/0010-assistant-team-ledger.md`](decisions/0010-assistant-team-ledger.md)。

## 5. 关键设计要点与决策索引

- 插件 id 一致性、独立安装、本地两库、离线启动、Token 存储、同步与并发、视图范围等详细规则以设计方案第二、三、六、七、九、十一、十三、十六章及附录 A（D01–D27）为准。
- 前端相关关键决策：D03（个人库全新命名/不迁移旧库）、D16（基于既有个人台账能力构建，独立安装）、D25、D27（旧库保护）等，详见设计方案附录 A。
- 新增或变更技术决策按 [`../../docs/decisions/README.md`](../../docs/decisions/README.md) 记录；公共决策见根目录 `docs/decisions/`（`0001` 统一任务 ID、`0002` GitLab 团队数据迁移、`0003` 离线备份上传与离线迁移快照恢复、`0004` 团队任务移动），当前模块已记录 [`decisions/README.md`](decisions/README.md) 中的 `0001` 团队台账复用、`0002` 提醒双台账编辑、`0003` GitLab 分台账同步、`0004` 提醒分类本地配置、`0005` 顶部统计与提醒本地配置、`0006` 台账助手宿主工具、`0007` 备份恢复页离线上传与缓存同步、`0008` 台账助手原生对话框、`0009` 台账助手快照裁剪、`0010` 台账助手扩展团队台账操作。

## 6. 当前限制与待确认事项

- **界面验收未执行**：DSH 宿主内安装、登录、团队台账、离线降级、401、409、用户管理等手工场景尚未执行，完整用例见 [`test-plan.md`](test-plan.md)。
- **无前端自动化测试**：未配置测试框架；当前验证方式为 `node build.mjs`、模块 ID 检查、`npm pack --dry-run` 与后续 DSH 手工验收。
- **发布与安装未验证**：`npm login`/`npm publish`、插件市场/命令行/本地目录/tarball 安装与卸载均未执行（本机未检测到 `dsh` 命令），详见 [`deployment-guide.md`](deployment-guide.md)。
- **团队台账差异约定**：团队工时展示服务端存储值（不自动汇总父节点）；团队导入导出已按用户确认纳入，导入受角色/权限与用户目录限制，详见模块决策 `dsh-ccteamtask-0001`。
- **DSH 宿主差异**：本地插件安装方式、`--dump-config` 输出与宿主版本兼容性以实际 DSH 版本为准；`peerDependencies` 为 `@deepseek-ai/dsh >=0.2.2-rc.5`。

## 7. 相关文档

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) — 权威设计方案
- [`../README.md`](../README.md) — 前端插件模块说明
- [`README.md`](README.md) — 前端模块文档说明
- [`functional-requirements.md`](functional-requirements.md) — 前端功能需求（v1）
- [`architecture.md`](architecture.md) — 前端模块架构
- [`security.md`](security.md) — 前端安全设计
- [`development-guide.md`](development-guide.md) — 前端开发指南
- [`test-plan.md`](test-plan.md) — 前端测试计划
- [`deployment-guide.md`](deployment-guide.md) — 前端插件部署与 npm 发布指南
- [`decisions/README.md`](decisions/README.md) — 前端模块技术决策索引（`0001`–`0010`）
- [`../../ccteamtask/docs/design-overview.md`](../../ccteamtask/docs/design-overview.md) — 后端模块设计概览
- [`../../docs/ai/coding-standards.md`](../../docs/ai/coding-standards.md) — 编码规范
- [`../../docs/ai/security-standards.md`](../../docs/ai/security-standards.md) — 安全规范
