# 前端安全设计（dsh-ccteamtask）

## 1. 范围与安全目标

本文档说明 `dsh-ccteamtask` 前端插件的安全边界、身份与 Token 管理、权限提示、数据隔离、传输、渲染、日志与数据保留要求。团队数据的权限判断与事务安全以后端 `ccteamtask` 为准（见 [`../../ccteamtask/docs/design-overview.md`](../../ccteamtask/docs/design-overview.md) 与设计方案第十二章）；前端安全目标是降低 Token 泄露风险、避免越权展示误导、保护本地个人数据并确保团队数据只经服务端写入。

**当前状态（2026-12-30）**：相关源码已实现（`auth/tokenStore.ts`、`api.ts`、`team/perm.ts`、`teamStore.ts`、`chat/teamActions.ts`、帮助与反馈视图及帮助文档本地缓存等），`node build.mjs` 构建通过；DSH 宿主内安全相关界面手工验收尚未执行，前端无自动化测试。

## 2. 信任边界与资产

| 区域 | 信任级别 | 说明 |
|---|---|---|
| DSH 宿主 | 可信运行环境 | 提供槽位、会话、附件、语音、模型等能力；宿主依赖由外部模块提供 |
| 前端插件 `lib/client.js` | 运行在浏览器中的客户端代码 | 不可信输入的处理边界；权限提示不作为授权依据 |
| DSH 家目录本地存储 | 用户设备本地 | `$DSH_HOME/storages/dsh-ccteamtask/` 下 `kv.json` 存 `auth`、`identity` 与个人偏好；`users/u<userId>/` 下两库 JSON 存个人库与团队缓存库 |
| `ccteamtask` 后端 | 团队数据权威与安全边界 | 负责 Token 校验、权限判断、乐观锁、事务与审计；数据库为 SQLite |
| GitLab（外部同步与迁移备份） | 外部服务（可选） | 个人台账双向同步、团队台账单向推送备份，以及系统管理员通过“备份恢复”页执行的团队业务数据迁移快照备份/恢复，均由浏览器直连；迁移快照不含 Token 凭据，GitLab Token 仅保存在当前管理员本地，不作为团队数据写入或共享通道 |
| 模型提供方（经 DSH 宿主会话） | 外部服务（经宿主） | 台账助手会把当前个人/团队台账快照发送给模型提供方；团队快照仅含任务必要字段、负责人姓名、任务类型与可指派用户姓名，不含 Token 或用户敏感字段；模型输出仅作为待确认动作，不能直接写库或调用服务端 API |

需要保护的资产：Access Token、用户身份快照、个人任务与个人偏好、本地 `taskExt`、团队任务缓存、一次性 Token 明文展示、审计与历史数据、导出文件与日志。

## 3. 身份与 Token 安全

### 3.1 登录与身份校验

- 未登录时点击顶部提醒栏统计行（今日待办数量所在行）或团队台账页的“登录”按钮弹出登录框，输入后端服务地址与 Access Token；Token 输入框使用 `type=password`，提供显示/隐藏与清除入口；清除时同时清理本地凭据。
- 登录校验使用显式输入的服务地址与 Token 调用 `GET /api/v1/me`，验证成功后才写入宿主 `kv.json`；验证失败不保存无效凭据。
- 启动时若存在 `auth` 与 `identity`，先打开两库渲染本地缓存，再异步 `GET /me` 校验；校验失败按 401 或离线分支处理。
- 后端保证 Token 使用安全随机数生成、数据库只保存哈希、禁用/重置/删除后立即失效；前端不生成、不解析、不展示 Token 哈希。

### 3.2 Token 存储与访问

- Token 仅保存在 `$DSH_HOME/storages/dsh-ccteamtask/kv.json` 的 `dsh-ccteamtask:auth`（`{ baseUrl, token }`），由 `src/client/auth/tokenStore.ts` 唯一接触；组件与业务代码不得直接读写该键。
- 身份快照保存在同一 `kv.json` 的 `dsh-ccteamtask:identity`（`{ userId, name, role, baseUrl }`），用于离线启动渲染与用户库选择。
- Token 不得进入 URL query、`console.log`、错误上报或 `fetch` query 参数；请求统一通过 `Authorization: Bearer <token>` 发送，并使用 `credentials: 'omit'`。
- 日志、错误提示、导出内容、测试记录与文档不得出现 Token 明文或哈希；不得把真实生产 Token 用于联调或写入仓库。
- `kv.json` 中的 Token 为明文存储，存在本机文件读取、XSS 或共享 DSH 家目录风险：生产环境应使用 HTTPS、避免在公共设备登录、按需退出登录清除凭据，并限制 DSH 家目录文件权限。
- `auth` 与 `identity` 为全局登录态；其余 `dsh-ccteamtask:*` 键（偏好、GitLab 同步配置/令牌、日志、聊天缓存等）由 `userStorage.ts` 统一追加 `:u<userId>` 后缀，按用户隔离。

### 3.3 401 与退出登录

- `api.ts` 收到 401 时立即清理 `auth` 与 `identity`、关闭两库（不删文件）、打开本地 `u0` 库并回到未登录工作台（默认待办提醒），不保留失效凭据。
- 退出登录执行同样清理流程并停止同步循环；切换用户登录后加载另一组 `users/u<userId>/` 文件与键命名空间，不显示上一用户数据与偏好。
- 删除 `$DSH_HOME/storages/dsh-ccteamtask/` 会丢失本地个人库、团队缓存与本地凭据，需在文档与界面提示用户风险；清除浏览器站点数据不再影响前端持久化。

## 4. 授权与权限提示

- 角色固定三级：`system_admin`、`task_admin`、`task_owner`；权限判断只在后端 `ccteamtask/app/permissions.py` 实现。
- 前端 `team/perm.ts` 仅按服务端同口径计算按钮显隐与任务移动上级候选/根选项提示（创建/修改/可建子任务/可建根等），**不是安全边界**；台账助手确认前也复用这些提示并做字段/防环校验，但最终以服务端权限与校验为准；即使选项可见、修改 DOM、篡改动作块或绕过前端调用 API，服务端仍必须拒绝越权请求与非法移入（自身/后代/已归档）。
- “用户管理”视图仅 `system_admin` 可见；其他角色不显示入口，服务端仍校验管理接口权限。
- 展示脱敏：前端通过 `userDisplay.ts` 的 `displayUserName` 将所有系统管理员姓名统一显示为“系统管理员”；后端同时在审计、任务历史、帮助、反馈、备份/迁移操作记录与快照创建人等 DTO 中脱敏，避免仅靠前端隐藏。用户管理编辑系统管理员姓名时输入框不回显原名，留空表示不修改。
- 帮助与反馈：帮助上传/编辑按钮仅 `system_admin` 显示，反馈关闭/重新打开/删除按钮仅 `system_admin` 显示，反馈编辑按钮仅作者本人显示；这些仅是界面提示，服务端仍按 `permissions.py` 强制校验（系统管理员也不能编辑他人反馈）。
- 帮助正文使用 `MarkdownText` 以 React 节点渲染，不使用 `dangerouslySetInnerHTML` 或原始 HTML 注入；Markdown 中的链接仅作为普通链接展示；不渲染图片语法。上传 `.md` 文件由浏览器读取为文本后经 `PATCH /api/v1/admin/help` 提交，服务端再次校验标题/内容长度，不新增服务端文件上传入口。
- 帮助/反馈请求复用 `api.ts` 的 Bearer 认证与 401 处理；反馈筛选值仅作为查询参数发送，不拼接到 URL 路径；帮助文档仅按当前用户缓存到 `kv.json` 键 `dsh-ccteamtask:help-doc:u<userId>`（内容来自服务端，不缓存 Token），反馈不缓存；页面不读取或写入个人台账/团队缓存库。
- 指派候选来自 `GET /users?assignable=true`，不包含系统管理员与禁用用户；前端不得自行把系统管理员加入候选。
- 前端不提供待签收/签收/拒绝流程，不实现服务端权限替代逻辑。

## 5. 数据隔离与最小化

- 本地个人库 `users/u<userId>/personal.json` 与团队缓存库 `users/u<userId>/team-cache.json` 均按 `userId` 隔离；切换用户前关闭旧内存库并加载新用户文件，`WorkbenchRoot` 以 `identity.userId` 为 `key` 重挂载。
- 个人台账键（偏好、GitLab 同步配置/令牌、日志、聊天会话与快照缓存等）统一追加 `:u<userId>` 后缀，由 `userStorage.ts` 按当前登录用户读写 `kv.json`；退出登录/401 停用命名空间，不把上一用户配置带入下一用户。
- 未登录状态使用保留本地命名空间 `u0`（`users/u0/` 与 `:u0` 键），不读写任何真实用户数据；旧浏览器 IndexedDB/localStorage 数据不读取、不迁移、不删除。
- 个人数据与历史本地 `taskExt` 永不上传服务端；`taskExt` 仅保存在本地 `team-cache.json` 的 `taskExt` 表中（“我的台账”Tab 已移除，仅保留既有数据）。
- `teamTasks` 是只读缓存；团队数据创建、修改、移动（修改上级）、指派、归档、恢复必须经服务端 API 完成，前端不得绕过 API 直接修改团队数据。
- 台账助手团队动作同样遵守上述边界：确认后经 `chat/teamActions.ts` 调用 `teamStore` API；使用计划阶段 `rev` 作为 `base_rev`，409 用响应刷新缓存并停止，不自动合并；禁止使用宿主工具直接修改本地库、团队缓存或服务端 API。
- 台账助手未登录时不读取/发送团队缓存；离线时仅可基于团队缓存做只读查询，团队写操作被阻止；团队确认弹窗显示台账来源与变更前后值，取消不写入；隐私提示明确个人与团队快照会发送给模型提供方，团队快照不发送 Token、Token 前缀、用户 ID/角色明细或审计数据。
- 团队服务不可用时团队台账只读并提示数据可能过期；不提供离线团队写队列。
- 本地文件为 JSON 文档，不保留 IndexedDB schema 版本；新增字段须兼容旧文件读取，缺失字段按空值处理。

## 6. 传输与跨域

- 团队 API 使用 HTTPS（生产环境）与 Bearer Token；请求不携带 Cookie（`credentials: 'omit'`），不依赖浏览器会话 Cookie。
- 后端通过 `CORS_ORIGINS` 控制允许来源；默认放通 `*` 仅建议本地/可信内网使用，公网部署应收紧为显式来源白名单或同源反向代理。
- 前端不引入中转服务；团队请求只发往用户配置的后端地址。
- GitLab 同步请求由浏览器直连各自配置的 GitLab 地址：个人台账支持双向同步，团队台账仅支持单向推送备份（从服务端只读缓存映射为任务记录格式 JSON，不拉取、不写回团队缓存或服务端）；GitLab 令牌按台账独立配置并以明文保存在本机 `kv.json`（按 `userId` 隔离），界面只以密码框录入且不回显；兼容模式（令牌走 `private_token` 查询参数）会把令牌暴露在网关访问日志中，仅在必要时启用；同步配置与令牌不得导出或写入日志。

## 7. 渲染、依赖与构建安全

- 不使用 `dangerouslySetInnerHTML`，用户数据渲染依赖 React 默认转义；避免拼接 HTML。
- 宿主依赖（`react`、`react-dom`、`cordis`、`@deepseek-ai/*`）作为外部模块由 DSH 提供，避免重复打包与版本冲突；其余依赖锁定在 `package-lock.json`。
- 构建产物 `lib/client.js` 随仓库提交；修改源码后必须重新执行 `node build.mjs` 并提交产物，发布前执行 `npm pack --dry-run` 核对包清单。
- API 类型由 `openapi-typescript` 从后端 OpenAPI 生成，不手写共享类型；不得在构建产物或仓库中写入真实凭据。
- 插件包 `files` 包含 `docs`，文档中不得写入 Token、npm Token、GitLab PAT 等敏感信息。

## 8. 日志、错误与导出

- 统一错误处理解析服务端 `{error:{code,message}}`；错误提示不得包含 Token 明文、哈希或完整请求头。
- 日志器仅记录运行日志用于排查问题；日志内容不得写入 Token 与敏感凭据；日志导出文件（`.log`）可能包含任务字段或人员信息，对外分享前需脱敏。
- 任务导出（CSV/JSON）、审计/历史、筛选条件等可能包含任务字段或人员信息，应按数据敏感度控制分享范围。
- 用户管理与一次性 Token 弹窗：新建/重置 Token 明文仅在一次性弹窗展示并提示立即复制，关闭后不再展示；不得写入日志、错误上报或本地持久化。

## 9. 管理操作与一次性 Token

- 仅 `system_admin` 可进入用户管理视图与“备份恢复”视图；非管理员不显示入口，服务端对备份/恢复及迁移接口返回 403。
- 数据库整库恢复弹窗提示将覆盖用户与 Token、任务、任务类型、审计与版本号，恢复前由服务端自动生成 `pre_restore` 安全备份；恢复旧备份后当前 Token 可能失效。GitLab 数据迁移快照（用户资料不含 Token、任务、类型、审计）由后端导出/校验/恢复，GitLab 文件读写仅由管理员浏览器执行；配置与 Token 保存在按 `userId` 隔离的 `dsh-ccteamtask:gitlab-migration`，与现有同步配置分开；恢复后若当前管理员不在快照中，页面提示 Token 已失效并引导退出或使用 CLI `reset-admin`。
- 用户创建/改名/改角色/禁用/删除、Token 重置/禁用/启用/删除均调用服务端管理 API；成功后刷新用户目录缓存，失败展示服务端错误信息。
- 最后一个系统管理员保护、负责未归档任务时删除限制、Token 立即失效等由服务端保证；前端仅展示结果与错误。
- 新建/重置 Token 的明文展示弹窗需明确提示一次性与立即复制，不得在关闭后再次展示或写入持久化存储。

## 10. 数据保留与用户提示

- 卸载插件不删除 `$DSH_HOME/storages/dsh-ccteamtask/` 下的个人库、团队缓存库与 `kv.json` 凭据；删除该目录会全部丢失，需提示用户备份。
- 备份恢复页的操作记录包含操作人、备份/安全备份 ID、SHA-256、错误摘要与迁移模式/数据域/提交 ID 等，不含 Token 明文或哈希；GitLab 迁移快照文件包含团队用户资料、任务、任务类型与审计，需按团队数据敏感级别限制 GitLab 仓库访问范围；共享仓库或公共项目不得用于存放快照。
- 个人台账与团队台账的 GitLab 同步配置、访问令牌与同步状态分别保存在本机 `kv.json`（按 `userId` 隔离），令牌为明文；禁止导出或写入日志，共享设备上使用后应及时清理。
- 重要数据建议定期导出或通过个人 GitLab 同步备份；团队数据由服务端负责持久化与备份（见后端部署指南），团队台账推送备份文件仅含映射后的任务记录字段与负责人姓名，提交到外部 GitLab 前应确认仓库访问范围与数据合规要求。

## 11. 安全验收要点

| 安全要求 | 验证方式 | 状态 |
|---|---|---|
| Token 不出现在 URL/控制台/错误/fetch query | 登录与调用 API 时检查 URL、控制台、网络请求；对应 TC-UI-LOGIN-01 | 未执行（源码已实现） |
| 登录失败不保存无效凭据 | 使用无效/禁用 Token 登录；对应 TC-UI-LOGIN-03 | 未执行（源码已实现） |
| 401 清理 `auth`/`identity` 并回到未登录工作台（默认待办提醒） | 模拟 401 或使用已重置 Token；对应 TC-LOCAL-07 | 未执行（源码已实现） |
| 切换用户数据隔离 | 切换 Token 登录另一用户；对应 TC-LOCAL-05 | 未执行（源码已实现） |
| 个人数据与历史本地 `taskExt` 不上传 | 抓包与检查 API 请求 | 未执行（源码已实现） |
| 用户管理仅系统管理员可见 | 非系统管理员登录检查入口；对应 TC-UI-ADMIN-01 | 未执行（源码已实现） |
| 一次性 Token 仅展示一次且不写日志 | 创建/重置 Token 后关闭弹窗并检查日志；对应 TC-UI-ADMIN-02 | 未执行（源码已实现） |
| 备份恢复页仅系统管理员可见；迁移快照不含 Token 凭据；GitLab Token 仅存当前用户本地且错误提示脱敏；离线备份/快照文件仅在管理员主动选择时读取并经服务端校验，不上传个人数据 | 界面与网络/本地存储检查；对应 TC-UI-BACKUP-01 至 TC-UI-BACKUP-08 | 未执行（源码已实现） |
| 帮助仅系统管理员可上传/编辑；反馈仅作者可编辑、仅系统管理员可关闭/重开/删除；帮助 Markdown 安全渲染、不执行原始 HTML；越权按钮不显示且服务端 403 | 界面、网络请求与源码检查；对应 TC-UI-HELP-01 至 TC-UI-FEEDBACK-04 | 未执行（源码已实现） |
| 旧浏览器数据不被读取 | 预置旧 IndexedDB/localStorage 后启动插件；对应 TC-LOCAL-06 | 未执行（源码已实现） |
| 台账助手团队快照不含 Token/敏感字段；团队写操作确认后经服务端 API、受权限与 409 校验；未登录/离线不写团队数据 | 检查提示词、确认弹窗、网络请求与权限拒绝提示；对应 TC-UI-CHAT-09 至 TC-UI-CHAT-16 | 未执行（源码已实现） |

完整用例与执行记录见 [`test-plan.md`](test-plan.md)；后端认证、权限与事务测试见 [`../../ccteamtask/docs/test-plan.md`](../../ccteamtask/docs/test-plan.md)。

## 12. 已知风险与限制

- `kv.json` 明文存储 Token 与个人 GitLab 令牌，存在本机文件读取、共享 DSH 家目录与设备丢失风险；当前未引入额外加密或系统密钥链。
- 前端权限提示与服务端权限口径需保持一致；若不一致以服务端为准，并需修复提示逻辑。
- 前端无自动化安全测试；界面安全验收尚未执行，当前仅能通过源码审查与构建校验确认。
- GitLab 兼容模式使用查询参数传递令牌，存在访问日志泄露风险，仅作为受限网络环境的兜底方案；备份恢复页的 GitLab 迁移配置同样提供该选项，默认关闭并仅保存在当前管理员本地。
- 团队数据迁移快照保存在外部 GitLab 仓库，仓库访问权限、分支保护与数据合规由使用方管理；快照不包含 Token 凭据，但仍包含用户资料、任务与审计，不得推送到公共仓库。
- 公开仓库、导出文件、日志与截图中可能包含任务或人员信息，需人工脱敏。
- 台账助手会把个人/团队任务快照（含负责人姓名等）发送给模型提供方，存在数据合规与提示词注入风险；通过最小字段发送、确认弹窗与服务端权限兜底缓解，使用方需按数据敏感级别决定是否使用。

## 13. 相关文档

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) — 权威设计方案（第七章身份与 Token、第八章权限、第十二章安全要求）
- [`architecture.md`](architecture.md) — 前端模块架构
- [`functional-requirements.md`](functional-requirements.md) — 前端功能需求（v1）
- [`design-overview.md`](design-overview.md) — 前端模块设计概览
- [`development-guide.md`](development-guide.md) — 前端开发指南
- [`test-plan.md`](test-plan.md) — 前端测试计划
- [`deployment-guide.md`](deployment-guide.md) — 前端插件部署与 npm 发布指南
- [`../../docs/ai/security-standards.md`](../../docs/ai/security-standards.md) — 项目安全规范
- [`../../ccteamtask/docs/design-overview.md`](../../ccteamtask/docs/design-overview.md) — 后端模块设计概览
