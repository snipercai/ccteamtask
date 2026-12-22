# dsh-ccteamtask 前端插件模块

## 1. 当前状态

本目录目前**仅有本说明文档，尚无源代码、构建配置或依赖清单**（初始化阶段）。按设计方案 M0，需先从 [`snipercai/dsh-task-ledger`](https://github.com/snipercai/dsh-task-ledger) fork 插件到本目录，再在此基础上新增团队功能。项目权威设计方案见 [`../docs/design/ccteamtask设计方案V1.5.md`](../docs/design/ccteamtask设计方案V1.5.md)。

## 2. 目录职责

`dsh-ccteamtask/` 是 DSH 前端插件模块：

- 插件 id / package name：`dsh-ccteamtask`；插件显示名：**团队任务台账**。
- 保留原有个人任务台账的功能与交互（看板、提醒、筛选等），个人数据源改为全新设计的本地个人库。
- 新增团队台账、登录、任务抽屉与历史、指派、归档、用户管理等视图，通过服务端 API 读写团队数据。
- 管理浏览器端认证信息与本地两库（个人库、团队缓存库），均按 `userId` 隔离。

## 3. 规划结构

以下为设计方案第三章规划的结构，**均尚未创建**：

| 路径 | 规划职责 |
|---|---|
| `index.js` | DSH 插件入口（沿用原插件） |
| `cordis.patch.yml` | 插件声明，插件 id 改为 `dsh-ccteamtask` |
| `build.mjs` | esbuild 单 chunk 构建（沿用） |
| `lib/client.js` | 构建产物，需提交到仓库 |
| `package.json` | name: `dsh-ccteamtask` |
| `src/client/index.ts` | 槽位注册（沿用） |
| `src/client/api.ts` | fetch 封装：Bearer、错误码、401 清 Token（新增） |
| `src/client/auth/tokenStore.ts` | auth + identity 存取，唯一接触 Token 的文件（新增） |
| `src/client/teamStore.ts` | 增量拉取，写入团队缓存库（新增） |
| `src/client/api-types.ts` | openapi-typescript 生成的前端类型（新增） |
| `src/client/db.ts` | 个人库 + 团队缓存库两库定义（新增/重写） |
| `src/client/team/views/` | 团队模块视图：LoginView、TeamLedgerView、MyLedgerView、TaskDrawer、AssignModal、ArchiveView、UsersAdminView（新增） |
| `src/client/views/` | 原有个人台账视图（保留） |
| `src/client/compute.ts`、`filter.ts`、`options.ts`、`i18n.ts`、`locales/` | 沿用原插件 |

团队功能集中在新增文件与 `team/` 目录中，不大规模移动原文件。

## 4. 规划构建与安装

以下命令与方式来自设计方案，**尚未实现与验证**：

```bash
# 在 dsh-ccteamtask/ 目录执行
node build.mjs     # 产出 lib/client.js
```

- API 类型生成（后端运行后，在仓库根执行）：

  ```bash
  npx openapi-typescript http://localhost:8000/openapi.json -o dsh-ccteamtask/src/client/api-types.ts
  ```

- **安装方式**：团队版作为原个人插件的**替代安装**；安装团队版后需卸载原个人插件。

## 5. 关键约束

- 技术栈沿用原插件：React 18 + Dexie + Zustand + esbuild。
- 插件 id `dsh-ccteamtask` 必须在 `cordis.patch.yml`、`index.js`、`build.mjs`、`__ModuleLoader__.load({id})` 四处一致。
- 本地两库（均从 `version(1)` 起步、迁移只追加）：
  - 个人库：`dsh-ccteamtask:personal:u<userId>`（个人独立任务，全新设计）
  - 团队缓存库：`dsh-ccteamtask:team:u<userId>`（`teamTasks` 只读缓存、`kv`、`taskExt`）
- **旧个人库不打开、不删除、不迁移**；旧数据在新版中不可见。
- 个人库数据与 `taskExt` 永不上传服务端；`teamTasks` 不可本地改写，写操作通过 API 并用响应更新缓存。
- Token 仅由 `auth/tokenStore.ts` 接触，存 localStorage key `dsh-ccteamtask:auth`；身份快照存 `dsh-ccteamtask:identity`；Token 不得进入 URL query、`console.log`、错误上报或 `fetch` query 参数。
- 不使用 `dangerouslySetInnerHTML`；权限按钮提示仅改善交互，服务端为安全边界。
- 编码与安全要求见 [`../docs/ai/coding-standards.md`](../docs/ai/coding-standards.md) 与 [`../docs/ai/security-standards.md`](../docs/ai/security-standards.md)。

## 6. 相关文档（前端模块）

- [`../README.md`](../README.md) — 项目总入口
- [`../docs/design/ccteamtask设计方案V1.5.md`](../docs/design/ccteamtask设计方案V1.5.md) — 权威设计方案（第六章本地库、第十一章前端设计）
- [`../docs/design/dsh-ccteamtask/design-overview.md`](../docs/design/dsh-ccteamtask/design-overview.md) — 前端设计概览
- [`../docs/development/dsh-ccteamtask/development-guide.md`](../docs/development/dsh-ccteamtask/development-guide.md) — 前端开发指南（规划）
- [`../docs/testing/dsh-ccteamtask/test-plan.md`](../docs/testing/dsh-ccteamtask/test-plan.md) — 前端测试计划
- [`../docs/deployment/dsh-ccteamtask/installation-guide.md`](../docs/deployment/dsh-ccteamtask/installation-guide.md) — 前端插件安装说明（规划）
