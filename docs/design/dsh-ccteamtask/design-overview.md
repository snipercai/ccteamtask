# 前端模块设计概览（dsh-ccteamtask）

## 1. 设计背景与模块定位

`dsh-ccteamtask` 是 DSH 前端插件，插件显示名为**团队任务台账**，插件 id 与 package name 均为 `dsh-ccteamtask`。它在原个人任务台账插件 [`snipercai/dsh-task-ledger`](https://github.com/snipercai/dsh-task-ledger) 基础上 fork，保留原有个人台账功能与交互，并新增团队协作视图与本地缓存。

**当前状态（2026-12-22）**：项目处于初始化阶段，前端目录仅存在说明文档，尚未 fork 原插件、无构建配置与源代码。本概览依据 [`ccteamtask设计方案V1.5.md`](../ccteamtask设计方案V1.5.md) 整理，属于设计导读，不替代设计方案。

## 2. 设计目标（前端范围）

- 保留个人任务台账的功能与交互（含看板、提醒、筛选等）；个人数据库按新 schema 重建，不迁移旧数据。
- 新增登录、团队台账、任务抽屉与历史、指派、归档、用户管理等团队视图。
- 通过服务端 API 读写团队数据，前端不直接写团队数据；前端权限提示仅改善交互，不作为安全边界。
- 本地个人库与团队缓存库均按 `userId` 隔离，支持团队服务不可用时个人台账仍可用。
- Token 与身份信息由专门模块管理，降低泄露风险。

## 3. 架构与技术选型

- 技术栈沿用原插件：React 18 + Dexie + Zustand + esbuild（设计方案 4.2）。
- fork 策略：先 fork/clone 原插件到 `dsh-ccteamtask/`，保留构建、槽位注册、个人台账功能与视图；团队功能只新增 `src/client/team/`、`api.ts`、`auth/tokenStore.ts`、`teamStore.ts`、`api-types.ts`；`db.ts` 按设计方案第六章重写为两个新库定义，不大规模移动原文件（设计方案第三章、第五章）。
- 安装方式：团队版作为原个人插件的**替代安装**，安装团队版后卸载原个人插件。

## 4. 模块划分（规划）

| 规划路径 | 职责 | 对应权威章节 |
|---|---|---|
| `index.js`、`cordis.patch.yml`、`build.mjs`、`lib/client.js`、`package.json` | 插件入口、声明、构建与构建产物（构建产物提交） | 第三章 |
| `src/client/index.ts` | 槽位注册（沿用） | 第三章、第五章 |
| `src/client/api.ts` | fetch 封装：Bearer、错误码、401 清 Token | 10.1、第十一章 |
| `src/client/auth/tokenStore.ts` | `auth` 与 `identity` 存取，**唯一接触 Token 的文件** | 7.3、11.5 |
| `src/client/teamStore.ts` | 增量拉取并写入团队缓存库 | 11.2 |
| `src/client/api-types.ts` | openapi-typescript 生成的 API 类型（不手写共享类型） | 11.4 |
| `src/client/db.ts` | 个人库 + 团队缓存库（Dexie 两库）定义 | 6.4、6.6 |
| `src/client/team/views/` | LoginView、TeamLedgerView、MyLedgerView、TaskDrawer、AssignModal、ArchiveView、UsersAdminView | 11.1、11.3 |
| `src/client/views/`、`compute.ts`、`filter.ts`、`options.ts`、`i18n.ts`、`locales/` | 原有个人台账视图与逻辑（沿用） | 第五章 |

以上路径均为**规划，尚未创建**；实施时以设计方案第三章结构为准。

## 5. 关键设计要点（索引，不重复正文）

- **插件 id 一致性**：`dsh-ccteamtask` 必须在 `cordis.patch.yml`、`index.js`、`build.mjs`、`__ModuleLoader__.load({id})` 四处一致（第二章、第三章）。
- **本地两库**：个人库 `dsh-ccteamtask:personal:u<userId>`、团队缓存库 `dsh-ccteamtask:team:u<userId>`，均从 `version(1)` 起步且迁移只追加；`teamTasks` 只读缓存、`taskExt` 本地扩展永不上传；退出登录关闭两库但不清理；不打开/不删除/不迁移旧个人库（6.4、6.6、决策 D25、D27）。
- **离线启动与身份缓存**：`identity` 快照存 localStorage `dsh-ccteamtask:identity`；启动先用本地缓存渲染并异步 `GET /me`；401 清 `auth` 与 `identity`、关闭两库、回登录页；网络失败个人台账可用、团队台账只读并提示数据可能过期（6.5、11.2）。
- **Token 存储**：Token 存 localStorage `dsh-ccteamtask:auth = {baseUrl, token}`，由 `auth/tokenStore.ts` 唯一接触；输入框 `type=password`，提供显示/隐藏与清除入口；Token 不得进入 URL query、`console.log`、错误上报或 `fetch` query 参数（7.3、11.5）。
- **视图范围**：登录、团队台账、任务抽屉（负责人只读，指派走 AssignModal；历史页签字段级前后对比）、指派弹窗、归档视图、用户管理（仅 `system_admin` 可见，Token 一次性弹窗）、我的台账（个人任务 + 我负责的团队任务适配为 `LedgerRow`，团队字段只读，可编辑 `taskExt`）（11.1、11.3）。
- **同步与并发**：登录后 `since=0` 全量写缓存并记 `kv.lastRev`；每 30s 与窗口 `focus` 拉 `GET /tasks?since=lastRev`，`deleted` 行从缓存移除，写成功用响应更新缓存；409 保留草稿并提示刷新；离线时团队缓存只读、写操作需在线（9.9、11.2）。
- **渲染与安全**：依赖 React 默认转义，不使用 `dangerouslySetInnerHTML`；CORS 凭据使用 `credentials: 'omit'`（7.3、11.5）。

## 6. 待确认事项

- 原插件 fork 后的实际文件结构、依赖与 Node.js/npm 版本要求，待 M0 分析 `package.json` 后确认。
- 前端测试框架与本地两库自动化测试方式待 M0 确认。
- fork 带入的原插件文档（`docs/`、`AGENTS.md`、`CLAUDE.md`、`CHANGELOG.md`、`README.md`）与根 `docs/` 的主从关系待确认。

## 7. 相关文档

- [`ccteamtask设计方案V1.5.md`](../ccteamtask设计方案V1.5.md)
- [`../../../dsh-ccteamtask/README.md`](../../../dsh-ccteamtask/README.md) — 前端模块说明
- [`../../development/dsh-ccteamtask/development-guide.md`](../../development/dsh-ccteamtask/development-guide.md) — 前端开发指南
- [`../../testing/dsh-ccteamtask/test-plan.md`](../../testing/dsh-ccteamtask/test-plan.md) — 前端测试计划
- [`../../deployment/dsh-ccteamtask/installation-guide.md`](../../deployment/dsh-ccteamtask/installation-guide.md) — 前端安装说明
- [`../../ai/coding-standards.md`](../../ai/coding-standards.md) — 编码规范
