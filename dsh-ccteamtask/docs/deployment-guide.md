# 前端插件部署与 npm 发布指南（dsh-ccteamtask）

## 1. 适用范围与当前状态

本指南面向两类读者：安装 `dsh-ccteamtask` 插件的使用者，以及维护并发布该 npm 包的开发者。文档依据 [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)（下称“设计方案”）第二、三、六、七、十一章整理；后端服务部署见 [`../../ccteamtask/docs/deployment-guide.md`](../../ccteamtask/docs/deployment-guide.md)。

**当前状态（2026-12-25）**：已完成团队功能源码与构建产物 `dsh-ccteamtask/lib/client.js`（含团队任务移动）。已验证 `node build.mjs` 构建、`lib/client.js` 模块 ID 与 `npm pack --dry-run` 打包清单；**插件尚未安装到任何 DSH profile，界面手工验收尚未执行**；本机未检测到 `dsh` 命令，DSH 安装/卸载与 npm 登录/发布均未执行（见第 10 节）。

| 项目 | 值 |
|---|---|
| 插件包名 | `dsh-ccteamtask` |
| 插件显示名 | 团队任务台账（英文 `Team Task Ledger`） |
| 当前版本 | `0.1.0`（`dsh-ccteamtask/package.json`） |
| 模块 ID | `dsh-ccteamtask`（`cordis.patch.yml`、`index.js`、`build.mjs`、`lib/client.js` 四处一致） |
| 宿主依赖 | `peerDependencies`：`@deepseek-ai/dsh >=0.2.2-rc.5` |
| 构建环境 | Node.js / npm（本次验证 v24.13.0 / 11.11.0） |
| 发布环境 | 可登录 npm 且对 `dsh-ccteamtask` 包有发布权限的账号（待确认） |
| 后端依赖 | 团队功能需要可访问的 `ccteamtask` 后端；仅使用个人台账离线可用，但首次需登录获取 `userId` |

> 说明：团队版作为独立 DSH 插件安装，不依赖其他任务台账插件。前端持久化位于 `$DSH_HOME/storages/dsh-ccteamtask/`；浏览器旧版个人台账遗留库与旧 localStorage 数据不会被读取、迁移或删除，升级后旧浏览器数据在新版中不可见（D03、D27）。

## 2. 安装前置

| 项目 | 要求 | 说明 |
|---|---|---|
| DSH 宿主 | 支持 DSH 插件（peer `@deepseek-ai/dsh >=0.2.2-rc.5`） | 版本以实际环境为准；本机存在运行中的 DeepSeek Harness，但未修改其 profile |
| 后端服务 | 团队功能必需 | `ccteamtask` 后端已启动并可访问（HTTPS 建议）；个人台账离线可用但首次需登录获取 `userId` |
| 浏览器 | 支持 `fetch` 与宿主存储路由 | 通过 HTTPS（或 localhost）访问 |
| DSH 家目录 | 可写 `$DSH_HOME/storages/dsh-ccteamtask/` | 未设置 `DSH_HOME` 时为 `~/.dsh`；目录由宿主路由自动创建 |
| 插件构建产物 | `dsh-ccteamtask/lib/client.js`（已随仓库提交）及 `index.js`/`cordis.patch.yml`/`locale/`/`icon.svg` | 已构建 |

## 3. 构建与本地校验

### 3.1 构建（已验证）

在 `dsh-ccteamtask/` 目录执行：

```powershell
npm install --legacy-peer-deps
node build.mjs      # 产出 lib/client.js
```

- 插件 id 在 `cordis.patch.yml`、`index.js`、`build.mjs`、`__ModuleLoader__.load({id})` 四处为 `dsh-ccteamtask`。
- 重新生成 API 类型（后端运行后）：`npx openapi-typescript http://localhost:8000/openapi.json -o src/client/api-types.ts`。

### 3.2 打包校验（已验证）

```powershell
node build.mjs
npm pack --dry-run
```

已验证结果（`dsh-ccteamtask@0.1.0`）：

- `lib/client.js` 首行为 `window.__ModuleLoader__.load({ id: "dsh-ccteamtask", ...`，模块 ID 与插件 id 一致。
- `npm pack --dry-run` 列出 27 个文件：`README.md`、`package.json`、`index.js`、`lib/client.js`、`cordis.patch.yml`、`icon.svg`、`locale/*.json`、`docs/` 下文档（当前 19 篇：`README.md`、`functional-requirements.md`、`design-overview.md`、`architecture.md`、`security.md`、`development-guide.md`、`test-plan.md`、`deployment-guide.md`、`decisions/README.md` 与 `decisions/0001-team-ledger-reuse-personal.md` 至 `decisions/0010-assistant-team-ledger.md`）；不包含 `node_modules` 或本地临时文件。
- `package.json` 的 `files` 包含 `docs`，模块文档随包发布；更新文档后需重新执行 `npm pack --dry-run` 校验清单。

## 4. 安装插件（使用者）

> 状态说明：本节 DSH 命令与插件市场操作均未在本项目执行验证（本机未检测到 `dsh` 命令，未修改 DSH profile）；命令形式按 DSH 插件 CLI 约定整理，执行时以所用 DSH 版本为准。

### 4.1 通过插件市场（Discover）（未验证）

前提：插件市场索引已收录 `dsh-ccteamtask`（索引条目的 `name` 为 `dsh-ccteamtask`，`source.type` 为 `npm`）。DSH 默认不自带索引源，需先在插件页的实验性插件中开启「Custom plugin indexes」，并在 Discover 中添加可信索引地址。

1. 打开 DeepSeek Harness 的 **Plugins** 页面。
2. 进入 **Discover** 标签页，搜索 `dsh-ccteamtask`。
3. 点击 **Install**，在确认弹窗中核对包名、版本与 npm 源后确认安装。
4. 安装完成后，在左侧栏点击「团队任务台账」图标打开面板。

### 4.2 通过 npm 包安装（命令行）（未验证）

前提：`dsh-ccteamtask` 已发布到 npm 且当前环境可访问（当前仓库尚未执行发布，见第 6 节）。

```sh
dsh plugin add dsh-ccteamtask
```

指定 profile 时，将 `--profile` 放在 pnpm 参数之前：

```sh
dsh plugin --profile <profile-name> add dsh-ccteamtask
```

安装指定版本：

```sh
dsh plugin add dsh-ccteamtask@0.1.0
```

### 4.3 从本地源码目录安装（开发 / 联调）（未执行）

1. 在 `dsh-ccteamtask/` 目录安装依赖并构建：

```powershell
npm install --legacy-peer-deps
node build.mjs
```

2. 安装本地目录（在 `dsh-ccteamtask/` 目录执行）：

```sh
dsh plugin add .
```

或指定 profile：

```sh
dsh plugin --profile <profile-name> add .
```

本地目录方式会链接整个目录，目录需保留 `node_modules` 与构建产物 `lib/client.js`。

### 4.4 通过 tarball 离线安装（未执行）

1. 在 `dsh-ccteamtask/` 目录构建并打包：

```powershell
node build.mjs
npm pack
```

生成 `dsh-ccteamtask-<version>.tgz`（当前版本 `0.1.0` 对应 `dsh-ccteamtask-0.1.0.tgz`）。

2. 安装：

```sh
dsh plugin add ./dsh-ccteamtask-0.1.0.tgz
```

### 4.5 验证安装与卸载

- 启动 DSH 后，左侧栏出现「团队任务台账」入口，点击可打开面板（待手工验证）。
- 可选：安装后执行 `dsh --profile <profile-name> --dump-config`，配置树中应出现 `# == dsh-ccteamtask` 层（未验证，以当前 DSH CLI 行为为准）。
- 卸载：`dsh plugin --profile <profile-name> remove dsh-ccteamtask`。卸载插件不会删除 `$DSH_HOME/storages/dsh-ccteamtask/` 下的个人库、团队缓存库或 `kv.json` 凭据。

## 5. 首次登录与安装验证清单

| 步骤 | 操作内容 | 执行方式 | 状态 |
|---|---|---|---|
| 1 | 准备插件构建产物 | 使用本仓库 `dsh-ccteamtask/`（含 `lib/client.js`、`cordis.patch.yml` 等） | 已完成 |
| 2 | 安装团队版插件 | 按第 4 节任一方式安装 `dsh-ccteamtask`（本机 DSH profile 未被修改） | 待执行 |
| 3 | 首次登录 | 打开插件默认展示待办提醒；点击顶部提醒栏统计行（今日待办数量所在行）或团队台账页的“登录”按钮弹出登录框，输入后端服务地址与 Access Token（`type=password`，提供显示/隐藏与清除） | 代码已实现，待界面验证 |
| 4 | 验证功能 | 查看个人台账、团队台账、任务抽屉与历史、指派、归档、用户管理 | 待手工验收 |

| 验证项 | 验证方式 | 预期结果 | 状态 |
|---|---|---|---|
| 插件入口 | 打开 DSH 侧栏 | 出现“团队任务台账”入口 | 未执行 |
| 登录与身份 | 有效 Token 登录 | 登录成功并进入台账；Token 不出现在 URL/控制台日志 | 未执行 |
| 离线行为 | 后端不可用时打开插件 | 个人台账可读写；团队台账只读并提示数据可能过期 | 未执行 |
| 401 处理 | 无效/已重置 Token 或服务端返回 401 | 清除 `auth` 与 `identity`，回到未登录工作台（默认待办提醒，团队台账页显示登录提示） | 未执行 |
| 数据隔离 | 切换 Token 登录另一用户 | 看不到上一用户个人任务、个人扩展、团队缓存与偏好 | 未执行 |
| 存储位置 | 完成一次写入后检查 DSH 家目录 | 生成 `$DSH_HOME/storages/dsh-ccteamtask/kv.json` 与 `users/u<userId>/personal.json`、`team-cache.json` | 未执行 |
| 旧数据保护 | 浏览器存在旧版个人台账遗留库或旧 localStorage | 旧数据不被读取、迁移或删除 | 未执行 |
| 增量同步 | 另一用户修改/归档任务后等待 30s 或窗口 focus | 团队台账自动更新/移除 | 未执行 |

完整用例见 [前端测试计划](test-plan.md)。

## 6. 发布到 npm（维护者）

### 6.1 发布前检查

- `package.json` 中 `name` 为 `dsh-ccteamtask`、`version` 符合 SemVer（当前 `0.1.0`），且未设置 `"private": true`。
- `files` 包含 `index.js`、`lib/client.js`、`cordis.patch.yml`、`locale/*.json`、`docs`、`icon.svg`；`README.md` 与 `package.json` 由 npm 自动包含。
- `peerDependencies` 声明 `@deepseek-ai/dsh >=0.2.2-rc.5`；未声明 `engines.dsh` 时，DSH 按该 peer 范围检查兼容性。
- 确认 npm 官方源上 `dsh-ccteamtask` 包可发布且归属于当前维护者（可用 `npm view dsh-ccteamtask version --registry=https://registry.npmjs.org/` 查看当前版本；**未执行验证**，首次发布前查询返回 404 表示名称可用；若已存在需确认权限或改用其他包名，不得假定可发布）。
- 同步更新 `package.json` 的 `version` 与根目录 [`CHANGELOG.md`](../../CHANGELOG.md)。

### 6.2 构建与本地校验

```powershell
npm install --legacy-peer-deps
node build.mjs
npm pack --dry-run
```

确认：

- `lib/client.js` 首行模块 ID 为 `dsh-ccteamtask`（已验证）。
- `npm pack --dry-run` 列出的文件包含上述发布文件，且不包含 `node_modules` 或本地临时文件（已验证）。

### 6.3 登录 npm

如果本机 npm 已配置内部镜像源，登录与发布时需显式指定官方源 `--registry=https://registry.npmjs.org/`（未执行）：

```sh
npm login --registry=https://registry.npmjs.org/
```

或使用具有发布权限的 npm Token 配置 `~/.npmrc`（不要把令牌写入仓库或文档）。若使用 Token，可将其配置到官方源对应的认证项，或发布时通过 `--registry` 指定官方源。

> 不建议为发布永久修改全局 `registry`；使用命令行 `--registry` 参数即可，避免影响日常依赖安装所使用的镜像源。

### 6.4 发布（未执行）

```sh
npm publish --registry=https://registry.npmjs.org/
```

- `dsh-ccteamtask` 为非作用域公共包，默认公开发布。
- 发布前若修改了源码或文档，必须先执行 `node build.mjs` 与 `npm pack --dry-run`，确保上传的 `lib/client.js` 为最新产物且包清单符合预期。
- 首次发布后可通过 `npm view dsh-ccteamtask version --registry=https://registry.npmjs.org/` 确认版本；用户随后可按第 4.2 节执行 `dsh plugin add dsh-ccteamtask` 安装。

### 6.5 后续版本发布

1. 更新 `dsh-ccteamtask/package.json` 的 `version`（遵循 SemVer）与根目录 [`CHANGELOG.md`](../../CHANGELOG.md)。
2. 执行 `node build.mjs` 重新构建并提交 `lib/client.js`。
3. 执行 `npm pack --dry-run` 校验后，执行 `npm publish --registry=https://registry.npmjs.org/`。
4. 若维护插件市场索引，按新版本更新索引条目（版本号、`publishTimestamp`、`source` 等）。

### 6.6 撤回与回滚

- 优先发布新的修复版本；npm 对已发布版本的 unpublish 有时间与依赖限制，不作为常规回滚手段。
- 用户回退版本可执行 `dsh plugin add dsh-ccteamtask@<旧版本>`。

## 7. 升级与回滚（使用者）

- 升级前端插件时替换为新版本构建产物或通过第 4 节方式安装新版本；具体 DSH 升级步骤待宿主确认。
- 升级前建议记录当前插件版本，备份后端数据库与 `$DSH_HOME/storages/dsh-ccteamtask/`；前端文件为 JSON 文档，新增字段须兼容旧文件读取，缺失字段按空值处理。
- 回滚：替换为旧版本构建产物并重新加载插件，或安装指定旧版本 `dsh plugin add dsh-ccteamtask@<旧版本>`；不得以回滚为由删除旧个人库或团队缓存数据。

## 8. 安全注意事项

- 使用 HTTPS 访问后端；Token 仅存 `$DSH_HOME/storages/dsh-ccteamtask/kv.json` 的 `dsh-ccteamtask:auth`，由 `src/client/auth/tokenStore.ts` 唯一接触；应限制该目录与文件的访问权限。
- Token 不得进入 URL query、`console.log`、错误上报或 `fetch` query 参数；输入框 `type=password`，提供显示/隐藏与清除。
- 不在浏览器中保存明文密码；Token 明文仅由管理员在创建/重置时交付一次。
- 个人数据与历史本地 `taskExt` 仅存本地、永不上传；团队数据以服务端为准，前端不绕过 API 写入。
- 插件不使用 `dangerouslySetInnerHTML`；依赖 React 默认转义。
- 发布相关：npm Token 不得写入仓库、文档、提交或日志；不要在文档或示例中写真实凭据。

## 9. 故障处理

| 场景 | 处理方式 | 状态 |
|---|---|---|
| 提示服务不可用/连接异常 | 团队台账只读并提示数据可能过期，写操作禁用；个人台账继续可用 | 代码已实现，界面验收待执行 |
| 登录提示“无法连接服务”，后端日志出现 `OPTIONS ... 405` | 跨域预检失败：确认后端 `ccteamtask/.env` 的 `CORS_ORIGINS=*`（默认放通），或写入当前页面来源 `location.origin`（如 `http://127.0.0.1:<DSH端口>,http://localhost:<DSH端口>`）；重启后端（`python -m app`）后重试 | 根因已修复（默认 `CORS_ORIGINS=*`） |
| 登录失败/401 | 提示失败；自动清除 `auth` 与 `identity`、关闭两库、回到未登录工作台（默认待办提醒） | 代码已实现，界面验收待执行 |
| 修改或指派返回 409 | 用最新行刷新缓存，提示“已被他人修改”，保留草稿供重提；不自动合并 | 代码已实现，界面验收待执行 |
| 团队任务归档后 `taskExt` | 不物理删除；“我的台账”Tab 已移除，不再提供界面查看/清理，既有数据仅保留且永不上传 | 代码已实现，界面验收待执行 |
| 升级后旧个人数据看不到 | 属预期行为：旧浏览器数据不读取、不迁移、不删除（D27）；新数据写入 `$DSH_HOME/storages/dsh-ccteamtask/` | 设计约定 |
| 持久化失败或写入报错 | 检查 `DSH_HOME` 指向目录是否可写、宿主 `connection` 路由是否注册（`POST /api/dsh-ccteamtask/storage`）；查看日志器中的 `host storage` 错误 | 代码已实现，界面验收待执行 |
| `dsh` 命令不可用或安装命令报错 | 本机未检测到 `dsh` 命令；确认 DSH CLI 已安装并可用，再按第 4 节执行；以所用 DSH 版本为准 | 未验证 |

## 10. 验证限制与注意事项

- 已验证：`node build.mjs` 构建通过；`lib/client.js` 模块 ID 为 `dsh-ccteamtask`；`npm pack --dry-run` 打包清单正确。
- 未执行：`npm login`、`npm publish`、`npm view dsh-ccteamtask`（名称可用性/权限确认）、DSH 插件市场安装、命令行安装、本地目录安装、tarball 安装、卸载、`--dump-config` 与界面手工验收。
- 插件安装和运行要求 DSH 版本满足 `peerDependencies`（`>=0.2.2-rc.5`）；版本不兼容时 DSH 会拒绝或要求显式豁免（以所用 DSH 版本为准）。
- 请勿在文档、提交或日志中写入 npm Token、GitLab PAT、Access Token 等敏感信息。

## 11. 相关文档

- [`../README.md`](../README.md)：前端插件模块说明
- [`design-overview.md`](design-overview.md)：前端模块设计概览
- [`architecture.md`](architecture.md)：前端模块架构
- [`security.md`](security.md)：前端安全设计
- [`development-guide.md`](development-guide.md)：前端开发指南（构建、本地存储与调试）
- [`test-plan.md`](test-plan.md)：前端测试计划与手工验收清单
- [`../../ccteamtask/docs/deployment-guide.md`](../../ccteamtask/docs/deployment-guide.md)：后端离线打包、本地/Docker/K8s 部署、开发阶段部署与发布、备份与运维说明
- [`../../docs/ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)：权威设计方案
- [`../../CHANGELOG.md`](../../CHANGELOG.md)：项目变更记录
