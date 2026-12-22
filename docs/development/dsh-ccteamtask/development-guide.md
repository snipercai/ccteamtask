# 前端开发指南（dsh-ccteamtask）

## 1. 文档概述与当前状态

本文档说明前端插件模块 `dsh-ccteamtask/` 的开发环境、fork 要求、规划项目结构、构建、类型生成与调试方式，适用于前端开发人员与 AI。

**当前状态（2026-12-22）**：项目处于初始化阶段，`dsh-ccteamtask/` 尚未 fork 原插件，无源代码、依赖清单与构建脚本。本文档依据 [`ccteamtask设计方案V1.5.md`](../../design/ccteamtask设计方案V1.5.md)（下称“设计方案”）整理，凡涉及命令、路径与依赖的部分均属于**规划，尚未实现或验证**。

公共协作要求（分支、提交、PR、通用检查）见根目录 [`CONTRIBUTING.md`](../../../CONTRIBUTING.md)，本文档仅覆盖前端插件模块。

## 2. 开发环境

| 项目 | 版本或要求 | 说明 |
|---|---|---|
| 操作系统 | 待确认 | 尚未指定 |
| Node.js / npm | 待确认 | 待 M0 fork 后以原插件 `package.json` 与构建要求为准 |
| 前端技术栈 | React 18 + Dexie + Zustand + esbuild | 沿用 `snipercai/dsh-task-ledger` |
| DSH 宿主 | 待确认 | 插件加载与调试需要可运行 DSH 的环境，版本要求待确认 |
| 后端服务 | Python 3.12 后端（可选） | 生成 API 类型、联调登录/团队功能时需要后端运行；仅开发个人台账可离线使用本地库 |
| Git | 近期版本均可 | 仓库：<https://github.com/snipercai/ccteamtask> |

## 3. Fork 要求与规划项目结构

**M0 必须先执行 fork/clone**：将 [`snipercai/dsh-task-ledger`](https://github.com/snipercai/dsh-task-ledger) 插件放入 `dsh-ccteamtask/`，保留其构建、槽位注册、个人台账功能与视图；不得为了团队功能整体重写个人插件，不大规模移动原文件（设计方案第三章、第五章）。

当前目录仅有 [`dsh-ccteamtask/README.md`](../../../dsh-ccteamtask/README.md)。以下为设计方案第三章规划的结构，**均尚未创建**：

```text
dsh-ccteamtask/
├─ index.js                       # DSH 插件入口（沿用）
├─ cordis.patch.yml               # 插件 id 改为 dsh-ccteamtask
├─ build.mjs                      # esbuild 单 chunk（沿用）
├─ lib/client.js                  # 构建产物，提交
├─ package.json                   # name: dsh-ccteamtask
└─ src/client/
   ├─ index.ts                    # 槽位注册（沿用）
   ├─ api.ts                      # 新增：fetch 封装，Bearer、错误码、401 清 Token
   ├─ auth/tokenStore.ts          # 新增：auth + identity 存取，唯一接触 Token 的文件
   ├─ teamStore.ts                # 新增：增量拉取，写入团队缓存库
   ├─ api-types.ts                # 新增：openapi-typescript 生成
   ├─ db.ts                       # 两库定义：personal 库 + team 缓存库
   ├─ compute.ts / filter.ts / options.ts / i18n.ts / locales/   # 沿用
   ├─ team/views/                 # 新增团队视图（LoginView、TeamLedgerView、MyLedgerView、TaskDrawer、AssignModal、ArchiveView、UsersAdminView）
   └─ views/                      # 原有个人台账视图（保留）
```

前端模块职责与设计索引见 [`../../design/dsh-ccteamtask/design-overview.md`](../../design/dsh-ccteamtask/design-overview.md)。

## 4. 本地存储与配置

- 认证信息存 localStorage：`dsh-ccteamtask:auth = {baseUrl, token}`，身份快照存 `dsh-ccteamtask:identity`；由 `src/client/auth/tokenStore.ts` 唯一管理，不写入仓库配置文件。
- 本地 Dexie 两库（均按 `userId` 隔离）：
  - 个人库：`dsh-ccteamtask:personal:u<userId>`（个人独立任务，全新设计，version 1 起步）
  - 团队缓存库：`dsh-ccteamtask:team:u<userId>`（`teamTasks` 只读缓存、`kv`、`taskExt`）
- **旧个人库不打开、不删除、不迁移**（决策 D27）；新版个人库与旧库无关。
- 本地两库迁移只追加，已发布 `version` 不可修改；`teamTasks` 不可本地改写；`taskExt` 与个人库数据永不上传。

## 5. 构建、运行与类型生成（规划，尚未验证）

以下命令来自设计方案，待前端代码创建后执行验证并更新状态：

| 操作 | 命令 / 方式 | 目录 | 状态 |
|---|---|---|---|
| 安装前端依赖 | 待 fork 后按 `package.json` 确认（如 `npm install`） | `dsh-ccteamtask/` | 待实现 |
| 构建插件 | `node build.mjs`，产出 `lib/client.js`（构建产物需提交） | `dsh-ccteamtask/` | 待实现 |
| 生成 API 类型 | `npx openapi-typescript http://localhost:8000/openapi.json -o dsh-ccteamtask/src/client/api-types.ts` | 仓库根（需后端已启动） | 待实现 |
| 前端测试 | 框架与命令待 M0 fork 后确认 | `dsh-ccteamtask/` | 待确认 |
| 插件安装调试 | 按 DSH 插件安装方式安装构建产物；团队版为原个人插件的替代安装 | — | 待确认/待实现 |

## 6. 开发与调试

- 插件 id `dsh-ccteamtask` 必须在 `cordis.patch.yml`、`index.js`、`build.mjs`、`__ModuleLoader__.load({id})` 四处一致，改动时逐处核对。
- Token 只允许 `src/client/auth/tokenStore.ts` 接触；不得进入 URL query、`console.log`、错误上报或 `fetch` query 参数；输入框 `type=password`，提供显示/隐藏与清除入口。
- 团队功能集中在 `src/client/team/`、`api.ts`、`auth/tokenStore.ts`、`teamStore.ts`、`api-types.ts`；共享类型由 `openapi-typescript` 生成，不手写共享 TS 类型。
- 启动流程：若 `auth` 与 `identity` 存在，先打开两库并渲染本地缓存，同时异步 `GET /me` 校验；401 清 `auth`/`identity`、关闭两库、回登录页；网络失败时个人台账可用、团队台账只读并提示数据可能过期。
- 同步：登录后 `since=0` 全量写 `teamTasks` 并记 `kv.lastRev`；每 30s 与窗口 `focus` 拉增量；`deleted` 行从缓存移除；写成功用响应更新缓存；409 保留草稿并提示刷新。
- 渲染依赖 React 默认转义，不使用 `dangerouslySetInnerHTML`；权限按钮显隐仅为交互提示，服务端为安全边界。
- 详细技术约束见 [`../../ai/coding-standards.md`](../../ai/coding-standards.md)，安全要求见 [`../../ai/security-standards.md`](../../ai/security-standards.md)。

## 7. 常见问题与设计约定

| 问题 | 说明 |
|---|---|
| 升级后旧个人台账数据为何看不到？ | 个人库全新设计为 `dsh-ccteamtask:personal:u<userId>`；旧库不打开、不删除、不迁移（设计方案 6.4、6.6、决策 D03/D25/D27） |
| 团队服务不可用时能否使用个人台账？ | 可以。登录过一次后 `identity` 缓存在 localStorage，离线可打开两库；个人台账可读写，团队台账只读并提示数据可能过期（设计方案 6.5、11.2） |
| 修改时提示 409 是什么？ | 乐观锁 `base_rev` 与服务端 `rev` 不一致；用最新行刷新缓存，保留草稿供重提，v1 不自动合并（设计方案 9.9） |
| 团队缓存能否本地直接改？ | 不能。`teamTasks` 只读，写操作必须通过服务端 API，成功后用响应更新缓存（设计方案 6.4、18.5） |
| 团队任务归档后本地 `taskExt` 还在吗？ | 在。不物理删除，界面标“关联任务已归档或不可用”，提供手动清理按钮（设计方案 6.4、11.3） |
| 切换 Token 会看到上一用户数据吗？ | 不会。两库均按 `userId` 隔离，换用户打开另一组 `u<userId>` 库（设计方案 6.4、16.7） |

其余问题在开发过程中补充，需附实际验证依据。

## 8. 参考资料

- [`ccteamtask设计方案V1.5.md`](../../design/ccteamtask设计方案V1.5.md)
- [`../../design/dsh-ccteamtask/design-overview.md`](../../design/dsh-ccteamtask/design-overview.md)
- [`../../ai/coding-standards.md`](../../ai/coding-standards.md)
- [`../../ai/testing-standards.md`](../../ai/testing-standards.md)
- [`../../testing/dsh-ccteamtask/test-plan.md`](../../testing/dsh-ccteamtask/test-plan.md)
- [`../../deployment/dsh-ccteamtask/installation-guide.md`](../../deployment/dsh-ccteamtask/installation-guide.md)

## 9. 变更记录

| 日期 | 变更内容 |
|---|---|
| 2026-12-22 | 初始创建：按模块拆分自原通用开发指南，整理前端开发环境、fork 要求与规划构建方式（代码尚未实现） |
