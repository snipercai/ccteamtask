# dsh-ccteamtask 前端插件模块

## 1. 当前状态

已从 [`snipercai/dsh-task-ledger`](https://github.com/snipercai/dsh-task-ledger) fork 插件到本目录并完成 M0、M4–M6 源码实现与构建（`node build.mjs` 通过，`lib/client.js` 已产出）。**DSH 宿主内的界面手工验收尚未执行**；实现约定见根 [README](../README.md) 与 [前端开发指南](../docs/development/dsh-ccteamtask/development-guide.md)。

## 2. 目录职责

`dsh-ccteamtask/` 是 DSH 前端插件模块：

- 插件 id / package name：`dsh-ccteamtask`；插件显示名：**团队任务台账**。
- 保留原有个人任务台账的功能与交互（看板、提醒、筛选、同步等），个人数据源改为全新命名的本地个人库。
- 新增团队台账、我的台账、登录、任务抽屉与历史、指派、归档、用户管理等视图，通过服务端 API 读写团队数据。
- 管理浏览器端认证信息与本地两库（个人库、团队缓存库），均按 `userId` 隔离。

## 3. 实际结构

| 路径 | 职责 |
|---|---|
| `index.js`、`cordis.patch.yml`、`build.mjs`、`package.json` | 插件入口/声明/构建/依赖；插件 id 已统一为 `dsh-ccteamtask` |
| `lib/client.js` | esbuild 构建产物（提交） |
| `src/client/index.ts` | 槽位注册；main 槽位组件为 `team/TeamRoot.tsx`；保留原 GitLab 同步调度 |
| `src/client/auth/tokenStore.ts` | 唯一接触 Token 的文件：`dsh-ccteamtask:auth`、`dsh-ccteamtask:identity`、401 清理、退出清除 |
| `src/client/api.ts` | fetch 封装：Bearer、`credentials: 'omit'`、错误码、401 清 Token、`verifyLogin` |
| `src/client/db.ts` | 两库定义与按用户打开/关闭；`db` facade 兼容原个人台账视图；`nextTaskId` |
| `src/client/teamStore.ts` | 全量/增量同步、30s + focus 轮询、写响应更新缓存、用户目录、`taskExt`、API 包装 |
| `src/client/api-types.ts` | `openapi-typescript` 自 FastAPI OpenAPI 生成的请求类型 |
| `src/client/team/` | `TeamRoot.tsx`、`perm.ts`（仅按钮提示）、`teamStyles.ts`、`views/`（LoginView、TeamLedgerView、MyLedgerView、TaskDrawer/HistoryPanel、AssignModal、ArchiveView、UsersAdminView） |
| `src/client/views/` 等 | 原个人台账视图、compute/filter/options/i18n/chat 等（保留） |
| `locale/`、`icon.svg` | 插件元数据与图标 |

## 4. 构建与类型生成（已验证）

```powershell
# 在 dsh-ccteamtask/ 目录执行
npm install --legacy-peer-deps
node build.mjs      # 产出 lib/client.js

# API 类型（后端运行后，在 dsh-ccteamtask/ 目录执行）
npx openapi-typescript http://localhost:8000/openapi.json -o src/client/api-types.ts
```

- 依赖锁文件：`package-lock.json`（npm）。
- **安装方式**：团队版作为原个人插件的**替代安装**；安装团队版后需卸载原个人插件。DSH 宿主具体安装步骤见 [安装说明](../docs/deployment/dsh-ccteamtask/installation-guide.md)，本机 DSH profile 尚未被修改。

## 5. 关键约束

- 技术栈沿用原插件：React 18 + Dexie 4 + Zustand 5 + esbuild。
- 插件 id `dsh-ccteamtask` 在 `cordis.patch.yml`、`index.js`、`build.mjs`、`__ModuleLoader__.load({id})` 四处一致。
- 本地两库（均从 `version(1)` 起步、迁移只追加）：
  - 个人库：`dsh-ccteamtask:personal:u<userId>`（个人独立任务，沿用个人版 `TaskRecord` 字段模型以便复用原视图）
  - 团队缓存库：`dsh-ccteamtask:team:u<userId>`（`teamTasks` 只读缓存、`kv`、`taskExt`）
- **旧个人库不打开、不删除、不迁移**；旧数据在新版中不可见。
- 个人库数据与 `taskExt` 永不上传服务端；`teamTasks` 不可本地改写，写操作通过 API 并用响应更新缓存。
- Token 仅由 `auth/tokenStore.ts` 接触；不得进入 URL query、`console.log`、错误上报或 `fetch` query 参数。
- 不使用 `dangerouslySetInnerHTML`；权限按钮提示仅改善交互，服务端为安全边界。

## 6. 相关文档（前端模块）

- [`../README.md`](../README.md) — 项目总入口
- [`../docs/design/ccteamtask设计方案V1.5.md`](../docs/design/ccteamtask设计方案V1.5.md) — 权威设计方案
- [`../docs/design/dsh-ccteamtask/design-overview.md`](../docs/design/dsh-ccteamtask/design-overview.md) — 前端设计概览
- [`../docs/development/dsh-ccteamtask/development-guide.md`](../docs/development/dsh-ccteamtask/development-guide.md) — 前端开发指南
- [`../docs/testing/dsh-ccteamtask/test-plan.md`](../docs/testing/dsh-ccteamtask/test-plan.md) — 前端测试计划
- [`../docs/deployment/dsh-ccteamtask/installation-guide.md`](../docs/deployment/dsh-ccteamtask/installation-guide.md) — 前端插件安装说明
