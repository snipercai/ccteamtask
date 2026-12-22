# 前端测试计划（dsh-ccteamtask，v1）

## 1. 测试目标与当前状态

依据 [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)（下称“设计方案”）第九章 9.9、第十一章、第十五章 M4–M6 验收标准与第十六章 16.7，规划前端插件模块 `dsh-ccteamtask/` 的测试范围、场景与验证方式。

**当前状态（2026-12-22）**：前端已完成 M4–M6 团队功能源码与构建（`node build.mjs` 通过、`lib/client.js` 已产出且模块 ID 为 `dsh-ccteamtask`、`npm pack --dry-run` 清单校验通过、`api-types.ts` 已由 OpenAPI 生成）；未配置前端自动化测试框架，**本计划所有界面/本地库手工验收用例均未执行**，未执行原因为“尚未将插件安装到 DSH 宿主 profile 并按用例手工验收”。实现与代码审查可确认项见 [`development-guide.md`](development-guide.md)，安装与发布前校验见 [`deployment-guide.md`](deployment-guide.md)。

后端通用接口与权限场景（认证 401、权限矩阵、指派 422、审计、归档恢复、并发 409 等）见 [`../../ccteamtask/docs/test-plan.md`](../../ccteamtask/docs/test-plan.md)，本文件不重复维护；前端仅验证与这些接口相关的界面交互与错误处理。

## 2. 测试环境

| 项目 | 版本或配置 | 说明 |
|---|---|---|
| 操作系统 | Windows（本次开发环境） | — |
| Node.js / npm | v24.13.0 / 11.11.0 | `npm install --legacy-peer-deps`；`node build.mjs` |
| 浏览器 | 待确认 | 需支持 `fetch` 与宿主存储路由；建议覆盖团队使用的浏览器 |
| DSH 宿主 | 待确认 | 用于插件加载与交互验证 |
| 后端服务 | 可启动的 `ccteamtask` 后端（联调场景） | 离线场景需模拟后端不可用或网络失败 |
| 测试框架 | 未配置 | 当前未配置前端测试框架；界面场景按手动验收清单执行并记录结果 |

## 3. 测试范围

**覆盖内容（前端）**：

- 个人台账功能与 `$DSH_HOME/storages/dsh-ccteamtask/` 文件持久化（设计方案 6.4、16.7）。
- 本地两库文件与键值按 `userId` 隔离、切换 Token 数据隔离、旧浏览器数据不访问（6.4、6.6、16.7）。
- 离线启动、`identity` 缓存、401 处理与网络失败只读提示（6.5、11.2）。
- Token 与身份存储安全约束、表单输入与清除入口（7.3、11.5）。
- 团队台账、任务抽屉历史、指派弹窗、归档、用户管理、我的台账及 `taskExt`（11.1、11.3）。
- 增量同步与写操作后缓存更新、409 冲突处理（9.9、11.2）。

**不在本模块范围**：后端权限与事务内部逻辑（由后端测试覆盖）；设计方案 1.4、14.2 明确不实现的功能（团队任务下的个人子任务、旧个人数据迁移、实时推送等）。

## 4. 测试内容

### 4.1 个人台账、本地库与离线（TC-LOCAL）

| 编号 | 测试场景 | 预期结果 | 状态 |
|---|---|---|---|
| TC-LOCAL-01 | 个人任务新建、修改、删除与个人台账原有功能（看板、提醒、筛选等） | 功能与交互正常；数据写入 `$DSH_HOME/storages/dsh-ccteamtask/users/u<userId>/personal.json` | 未执行 |
| TC-LOCAL-02 | 团队服务不可用（网络失败）时使用个人台账 | 个人台账仍可读写；团队台账只读并提示“数据可能过期”；禁止团队写操作 | 未执行 |
| TC-LOCAL-03 | 修改 `taskExt` | 仅修改本地扩展，不修改团队缓存或服务端团队数据；`taskExt` 永不上传 | 未执行 |
| TC-LOCAL-04 | 团队任务归档/删除后查看 `taskExt` | `taskExt` 不物理删除；界面标“关联任务已归档或不可用”，提供手动清理按钮 | 未执行 |
| TC-LOCAL-05 | 切换 Token 登录另一用户 | 加载另一组 `users/u<userId>/` 文件与 `kv.json` 中 `:u<userId>` 键；看不到上一用户个人任务、个人扩展、团队缓存、偏好、GitLab 同步配置与日志 | 未执行 |
| TC-LOCAL-06 | 浏览器存在旧版个人台账遗留库或旧 localStorage 键 | 不打开、不删除、不迁移旧数据；新版界面不显示旧数据，持久化只写入 `$DSH_HOME/storages/dsh-ccteamtask/` | 未执行 |
| TC-LOCAL-07 | 启动校验 `GET /me` 返回 401 | 清 `auth` 与 `identity`，关闭两库，回登录页 | 未执行 |
| TC-LOCAL-08 | 两库文件与宿主路由 | `personal.json`、`team-cache.json` 缺失时按空数据打开，写入后自动创建目录并原子落盘；损坏文件返回错误并记录日志 | 未执行 |
| TC-LOCAL-09 | 团队增量同步 `GET /tasks?since=<rev>`（每 30s 及窗口 focus） | 新/变更任务写入缓存，`deleted` 行从缓存移除，`kv.lastRev` 更新；写成功后用响应更新缓存 | 未执行 |
| TC-LOCAL-10 | 登录成功执行全量同步 `since=0` | 未删除团队任务全量写入 `teamTasks`，记录 `lastRev`；`identity` 写入 `kv.json` | 未执行 |
| TC-LOCAL-11 | 未设置 `DSH_HOME` 与设置自定义 `DSH_HOME` 启动 | 分别写入 `~/.dsh/storages/dsh-ccteamtask/` 与 `$DSH_HOME/storages/dsh-ccteamtask/`；未登录时不读写用户键 | 未执行 |

### 4.2 登录与认证交互（TC-UI-LOGIN）

| 编号 | 测试场景 | 预期结果 | 状态 |
|---|---|---|---|
| TC-UI-LOGIN-01 | 登录页输入服务地址与 Token（`type=password`） | 提供显示/隐藏与清除入口；Token 不出现在 URL query、`console.log`、fetch query 参数 | 未执行 |
| TC-UI-LOGIN-02 | 登录成功 | `GET /me` 返回 `{id,name,role}`；保存 `auth` 与 `identity`；打开两库并全量拉取团队任务 | 未执行 |
| TC-UI-LOGIN-03 | 登录失败（Token 无效/禁用/用户禁用） | 提示失败，不进入台账；不保存无效认证 | 未执行 |
| TC-UI-LOGIN-04 | 退出登录 | 关闭两库连接但不清库；换用户登录后数据按 `userId` 隔离 | 未执行 |

### 4.3 团队台账、抽屉与指派（TC-UI-TEAM）

| 编号 | 测试场景 | 预期结果 | 状态 |
|---|---|---|---|
| TC-UI-TEAM-01 | 团队台账视图展示 | 复用原树形表格/筛选/列偏好；负责人列显示用户名；无待签收胶囊与蓝字；按钮可用性按前端权限提示，服务端为准 | 未执行 |
| TC-UI-TEAM-02 | 任务抽屉编辑业务字段 | 可编辑白名单业务字段；负责人只读，需通过“指派”按钮打开 AssignModal | 未执行 |
| TC-UI-TEAM-03 | 任务抽屉“历史”页签 | 以“字段｜修改前｜修改后｜操作人｜时间”展示；负责人变更展示用户名，已删除用户显示快照名 | 未执行 |
| TC-UI-TEAM-04 | 指派弹窗 | 下拉来源 `GET /users?assignable=true`；提交调用 `/assign` 成功后更新缓存 | 未执行 |
| TC-UI-TEAM-05 | 指派或修改遇到 409 冲突 | 用最新行刷新缓存，提示“已被他人修改”，保留草稿供重提；不自动合并 | 未执行 |
| TC-UI-TEAM-06 | 归档视图 | 展示已删除任务、历史与恢复入口；恢复调用 `/restore` 并处理 409 | 未执行 |

### 4.4 用户管理与我的台账（TC-UI-ADMIN / TC-UI-MY）

| 编号 | 测试场景 | 预期结果 | 状态 |
|---|---|---|---|
| TC-UI-ADMIN-01 | 用户管理视图可见性 | 仅 `system_admin` 可见；其他角色不可见且无法通过界面进入管理操作 | 未执行 |
| TC-UI-ADMIN-02 | 创建用户/重置 Token | 一次性弹窗显示 Token 并提示立即复制；关闭后不再展示；不写入日志/错误上报 | 未执行 |
| TC-UI-ADMIN-03 | Token 禁用/启用/删除与用户禁用/删除/改角色 | 操作调用对应管理 API，成功后刷新用户目录；失败提示错误信息 | 未执行 |
| TC-UI-MY-01 | 我的台账行来源 | 个人库任务 + 团队缓存中 `ownerId = 我` 的团队任务，统一适配为 `LedgerRow` 并复用个人版表格与 `compute.ts` | 未执行 |
| TC-UI-MY-02 | 我的台账编辑边界 | 团队字段只读；可编辑 `taskExt` 与个人任务；个人数据不上传服务端 | 未执行 |

## 5. 测试执行方式（当前）

- **构建与打包校验（已验证）**：在 `dsh-ccteamtask/` 目录执行 `node build.mjs`，确认 `lib/client.js` 首行模块 ID 为 `dsh-ccteamtask`；执行 `npm pack --dry-run`，确认清单包含 `index.js`、`lib/client.js`、`cordis.patch.yml`、`locale/*.json`、`docs/*.md`、`icon.svg` 等且不含 `node_modules` 或临时文件。
- **手工验收（未执行）**：未配置前端自动化测试框架；TC-LOCAL-*、TC-UI-* 场景按本文件清单在 DSH 宿主加载插件后逐项执行，并在“测试执行结果”中记录实际结果与未执行原因。
- **环境隔离**：本地库与离线场景使用隔离的浏览器配置/用户数据目录验证，不污染真实用户数据；测试结束清理测试数据。
- **联调约束**：联调场景需启动后端并使用测试用户 Token，不使用真实生产 Token；不得在测试记录、日志或截图中暴露 Token 明文。
- **后续自动化**：若引入前端测试框架，再补充自动化命令、测试文件位置与 CI 方式，并同步更新 [`development-guide.md`](development-guide.md) 与本文件。

## 6. 测试执行结果

| 测试编号范围 | 实际结果 | 测试状态 | 问题说明 |
|---|---|---|---|
| TC-LOCAL-01 至 TC-LOCAL-11 | 无 | 未执行 | 需 DSH 宿主加载插件手工验收（源码与构建已完成） |
| TC-UI-LOGIN-01 至 TC-UI-LOGIN-04 | 无 | 未执行 | 需 DSH 宿主加载插件手工验收（源码与构建已完成） |
| TC-UI-TEAM-01 至 TC-UI-TEAM-06 | 无 | 未执行 | 需 DSH 宿主加载插件手工验收（源码与构建已完成） |
| TC-UI-ADMIN-01 至 TC-UI-ADMIN-03 | 无 | 未执行 | 需 DSH 宿主加载插件手工验收（源码与构建已完成） |
| TC-UI-MY-01 至 TC-UI-MY-02 | 无 | 未执行 | 需 DSH 宿主加载插件手工验收（源码与构建已完成） |

## 7. 通过标准

- 个人台账功能正常；`users/u<userId>/` 两库文件与 `kv.json` 中个人台账键均按 `userId` 隔离；持久化仅写入 `$DSH_HOME/storages/dsh-ccteamtask/`。
- 401 回登录页、离线个人台账可用、团队缓存只读、`taskExt` 不删除/不上传、旧浏览器数据不被读取等场景验证通过。
- 设计方案 11.1–11.3 所述视图与交互验证通过；M4–M6 验收清单全部满足（设计方案第十五章）。
- 前端构建成功（`node build.mjs` 产出 `lib/client.js`）；测试结果如实记录。

## 8. 风险与限制

- 本计划测试用例均未执行，仅完成构建与打包清单校验，无法给出功能通过率或质量结论。
- 前端测试框架尚未确认，本地两库与离线场景的自动化验证方式待定；确认前相关结果仅能通过手动验收记录。
- 已确认开发环境为 Windows、Node v24.13.0 / npm 11.11.0；DSH 宿主版本与浏览器版本尚未确认，可能影响测试重复性，需在手工验收前记录。

## 9. 参考资料

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)
- [`../../docs/ai/testing-standards.md`](../../docs/ai/testing-standards.md)
- [`../../docs/ai/coding-standards.md`](../../docs/ai/coding-standards.md)
- [`development-guide.md`](development-guide.md)
- [`architecture.md`](architecture.md) — 前端模块架构
- [`security.md`](security.md) — 前端安全设计与安全验收要点
- [`deployment-guide.md`](deployment-guide.md) — 安装、发布与构建/打包校验
- [`../../ccteamtask/docs/test-plan.md`](../../ccteamtask/docs/test-plan.md) — 后端测试计划

## 10. 变更记录

| 日期 | 变更内容 |
|---|---|
| 2026-12-22 | 初始创建：按模块拆分自原通用测试计划，覆盖前端本地库、离线、Token 存储、视图交互与同步场景（代码未实现，全部用例未执行） |
| 2026-12-22 | 完善：补充当前构建/打包校验验证方式、环境与风险说明，全部手工用例仍为未执行 |
| 2026-12-22 | 存储迁移：前端持久化改为 `$DSH_HOME/storages/dsh-ccteamtask/` 文件存储，更新 TC-LOCAL 预期与旧数据不迁移约定；全部手工用例仍未执行 |
