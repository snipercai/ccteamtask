# 前端开发指南（dsh-ccteamtask）

## 1. 文档概述与当前状态

本文档说明前端插件模块 `dsh-ccteamtask/` 的开发环境、fork 结果、实际结构、构建、类型生成与调试方式，适用于前端开发人员与 AI。

**当前状态（2026-12-22）**：M0 已从 [`snipercai/dsh-task-ledger`](https://github.com/snipercai/dsh-task-ledger) fork 插件源码与构建链到本目录；M4–M6 团队功能源码已实现，`node build.mjs` 构建通过并产出 `lib/client.js`；`api-types.ts` 已由 OpenAPI 生成。**DSH 宿主内界面手工验收尚未执行**（未修改本机 DSH profile 安装插件）；前端无自动化单测。

公共协作要求（分支、提交、PR、通用检查）见根目录 [`CONTRIBUTING.md`](../../../CONTRIBUTING.md)，本文档仅覆盖前端插件模块。

## 2. 开发环境（实际验证）

| 项目 | 版本或要求 | 说明 |
|---|---|---|
| 操作系统 | Windows（本次开发环境） | — |
| Node.js / npm | v24.13.0 / 11.11.0 | `npm install --legacy-peer-deps` 安装依赖，`node build.mjs` 构建 |
| 前端技术栈 | React 18 + Dexie 4 + Zustand 5 + esbuild 0.24 | 沿用原插件依赖（`@tanstack/react-table`、`echarts`、`xlsx` 等保留） |
| DSH 宿主 | 本机有 DeepSeek Harness，但插件未安装到其 profile | 界面验收待执行 |
| 后端服务 | Python 后端（可选） | 生成 API 类型、联调登录/团队功能；仅使用个人台账需登录过一次获取 `userId` |
| Git | 已安装 | 仓库：<https://github.com/snipercai/ccteamtask> |

## 3. Fork 结果与实际项目结构

原插件源码/构建/视图/计算/同步/聊天能力保留在 `dsh-ccteamtask/`，未大规模移动原文件；插件 id 与包名统一改为 `dsh-ccteamtask`，显示名“团队任务台账”。

| 路径 | 状态 | 说明 |
|---|---|---|
| `cordis.patch.yml`、`index.js`、`build.mjs`、`lib/client.js`、`locale/` | 改 | id/包名四处一致（`cordis.patch.yml` id/name、`index.js` 导出 id、`build.mjs` moduleId、产物 `__ModuleLoader__.load({id})`）；locale 标题改为“团队任务台账” |
| `package.json` | 改 | name `dsh-ccteamtask`、version `0.1.0`；依赖沿用；锁文件使用 `package-lock.json`（npm） |
| `src/client/index.ts` | 改 | main 槽位组件改为 `team/TeamRoot.tsx`；保留 GitLab 同步调度与 sidebar 入口 |
| `src/client/views/WorkbenchRoot.tsx` | 改 | 新增用户栏（当前用户/在线状态/退出登录）与标签：团队台账、我的台账、个人台账、待办提醒、同步、看板、归档、用户管理（仅系统管理员） |
| `src/client/auth/tokenStore.ts` | 新增 | 唯一接触 Token 的文件 |
| `src/client/api.ts` | 新增 | fetch 封装、`ApiRequestError`、401 清 Token、`verifyLogin` |
| `src/client/api-types.ts` | 新增 | `openapi-typescript` 生成的请求类型（响应 DTO 由服务端未声明 `response_model`，未生成） |
| `src/client/db.ts` | 重写 | 两库定义（按 `userId`）、`openAsync` 打开/关闭、`db` facade（兼容原个人视图）、`nextTaskId` |
| `src/client/teamStore.ts` | 新增 | 同步、缓存写入、API 包装、KV、`taskExt` |
| `src/client/team/TeamRoot.tsx` | 新增 | 启动门禁、登录、`GET /me` 校验、401/退出处理、离线降级、切换用户重挂载 |
| `src/client/team/perm.ts`、`teamStyles.ts` | 新增 | 前端按钮权限提示；团队视图样式（`--dsw-alias-*` token） |
| `src/client/team/views/` | 新增 | `LoginView`、`TeamLedgerView`、`MyLedgerView`、`TaskDrawer`（含 `HistoryPanel`）、`AssignModal`、`ArchiveView`、`UsersAdminView` |
| 其余原 `src/client/` 文件与 `views/` | 沿用 | 个人台账、看板、提醒、同步、聊天助手等保持原有功能与交互 |

## 4. 本地存储与配置

- 认证信息存 localStorage：`dsh-ccteamtask:auth = {baseUrl, token}`；身份快照存 `dsh-ccteamtask:identity = {userId, name, role, baseUrl}`；由 `src/client/auth/tokenStore.ts` 唯一管理，不写入仓库配置文件。
- 本地 Dexie 两库（均按 `userId` 隔离，`version(1)` 起步，迁移只追加）：
  - 个人库：`dsh-ccteamtask:personal:u<userId>`，表 `tasks`（沿用个人版 `TaskRecord` 字段模型）与 `sync`（GitLab 同步基准）。
  - 团队缓存库：`dsh-ccteamtask:team:u<userId>`，表 `teamTasks`（只读缓存）、`kv`（`lastRev`、`users`、`usersFetchedAt`、`me`）、`taskExt`（`teamTaskId/note/nextAction/personalStatus/updatedAt`，永不上传）。
- **旧个人库不打开、不删除、不迁移**；新版个人库与旧库无关。

## 5. 构建、类型生成与安装（已验证/待执行）

| 操作 | 命令 / 方式 | 目录 | 状态 |
|---|---|---|---|
| 安装依赖 | `npm install --legacy-peer-deps` | `dsh-ccteamtask/` | 已验证 |
| 构建插件 | `node build.mjs` → `lib/client.js`（构建产物提交） | `dsh-ccteamtask/` | 已验证（构建通过） |
| 生成 API 类型 | 后端启动后 `npx openapi-typescript http://localhost:8000/openapi.json -o src/client/api-types.ts`（或传入导出的 openapi.json 文件） | `dsh-ccteamtask/` | 已验证 |
| 前端自动化单测 | 无测试框架配置 | — | 未配置 |
| 插件安装调试 | 按 DSH 安装方式安装；团队版为原个人插件的替代安装 | — | 待执行（本机 DSH profile 未被修改） |
| 界面手工验收 | 按[前端测试计划](../../testing/dsh-ccteamtask/test-plan.md)逐项验收 | DSH 宿主 | 未执行 |

## 6. 已实现的启动与同步行为

- **启动**：若 `auth` 与 `identity` 存在，先打开两库并渲染本地缓存（个人台账 + 团队缓存只读），同时异步 `GET /api/v1/me` 校验身份；校验成功记录 `me` 并执行同步（无 `lastRev` 全量，否则增量）；401 由 `api.ts` 清 `auth`/`identity`、关闭两库、回登录页；网络失败保留个人台账可用，团队台账只读并在顶部提示“服务不可用 · 团队数据只读（可能过期）”。
- **登录**：`LoginView` 使用 `verifyLogin`（Bearer + `credentials: 'omit'`，不写 localStorage）验证 `GET /me`，成功后保存 `auth`/`identity`、打开 `u<userId>` 两库、全量同步 `since=0`，并启动 30s 定时 + 窗口 focus 增量同步。
- **退出登录**：关闭两库连接（不清库）、清 `auth`/`identity`、回登录页。
- **同步**：`GET /tasks?since=lastRev`；已删除墓碑从 `teamTasks` 移除，`kv.lastRev` 取 max 推进；写操作成功后用响应 DTO 更新缓存（归档响应为墓碑则移除缓存）；归档/删除任务不删 `taskExt`。
- **409 冲突**：抽屉保存、指派弹窗、归档恢复遇到 `rev_conflict` 时用响应 `task` 刷新缓存与 `base_rev`，保留表单/选择草稿并提示重试，不自动合并。
- **Token 安全**：输入框 `type=password`，提供显示/隐藏与“清除”（同时清理本地凭据）；Token 不进入 URL query、`console.log`、错误上报或 fetch query 参数。
- **权限提示**：`team/perm.ts` 仅按服务端同口径计算按钮显隐；真实权限以服务端 `permissions.py` 为准。
- **我的台账**：个人库任务可新增/编辑（复用 `TaskDetailDrawer`）；团队缓存中 `ownerId = 我` 的任务只读展示，`taskExt` 可编辑；关联任务不在缓存（归档/删除等）的扩展标记“关联任务已归档或不可用”并提供清理。
- **渲染安全**：不使用 `dangerouslySetInnerHTML`，依赖 React 默认转义。

## 7. 常见问题与设计约定

| 问题 | 说明 |
|---|---|
| 升级后旧个人台账数据为何看不到？ | 个人库全新命名为 `dsh-ccteamtask:personal:u<userId>`；旧库不打开、不删除、不迁移（设计方案 6.4、6.6、D03/D25/D27） |
| 团队服务不可用时能否使用个人台账？ | 可以。登录过一次后 `identity` 缓存在 localStorage，离线可打开两库；个人台账可读写，团队台账只读并提示数据可能过期 |
| 修改时提示 409 是什么？ | 乐观锁冲突；用最新行刷新缓存，保留草稿供重提，v1 不自动合并 |
| 团队缓存能否本地直接改？ | 不能。`teamTasks` 只读，写操作必须通过服务端 API，成功后用响应更新缓存 |
| 团队任务归档后本地 `taskExt` 还在吗？ | 在。不物理删除，界面标“关联任务已归档或不可用”，提供手动清理按钮 |
| 切换 Token 会看到上一用户数据吗？ | 不会。两库按 `userId` 隔离；退出/401 关闭旧连接，换用户打开另一组 `u<userId>` 库，并以 `key={userId}` 重挂载工作台 |
| 为什么没有覆盖列偏好等原表格细节？ | 团队台账使用独立轻量树形表格（保留搜索、折叠、负责人用户名、状态徽标、权限提示），未复用原列偏好设置；属 v1 实现取舍，待界面验收反馈确认 |

## 8. 参考资料

- [`ccteamtask设计方案V1.5.md`](../../design/ccteamtask设计方案V1.5.md)
- [`../../design/dsh-ccteamtask/design-overview.md`](../../design/dsh-ccteamtask/design-overview.md)
- [`../../ai/coding-standards.md`](../../ai/coding-standards.md)
- [`../../ai/security-standards.md`](../../ai/security-standards.md)
- [`../../testing/dsh-ccteamtask/test-plan.md`](../../testing/dsh-ccteamtask/test-plan.md)
- [`../../deployment/dsh-ccteamtask/installation-guide.md`](../../deployment/dsh-ccteamtask/installation-guide.md)

## 9. 变更记录

| 日期 | 变更内容 |
|---|---|
| 2026-12-22 | 初始创建：按模块拆分自原通用开发指南，整理前端开发环境、fork 要求与规划构建方式（代码尚未实现） |
| 2026-12-22 | M0、M4–M6 实现后同步：记录 fork 结果、实际结构、两库模型、已验证构建命令、启动/同步/冲突行为与未执行的界面验收 |
