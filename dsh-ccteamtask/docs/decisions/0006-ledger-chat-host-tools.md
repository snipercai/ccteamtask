# dsh-ccteamtask-0006：台账助手复用宿主工具与审批交互（dsh-ccteamtask-0006）

## 1. 背景与问题

个人台账底部“个人台账助手”询问外部网页或 GitHub 内容时回答无法访问，而 DSH 原生会话可以正常调用宿主工具。实测台账会话日志显示：会话使用宿主默认 `standard` preset，模型请求的工具清单已包含 `web_search`、`web_fetch`、`pwsh` 等工具，但台账提示词固定写入“不要调用任何宿主工具”，导致模型放弃调用工具。同时，台账对话区未展示工具调用过程，也未订阅 DSH 会话待处理交互（工具审批、用户提问），需要审批的工具在台账对话区可能无人应答。

## 2. 约束条件

- 台账数据写入必须继续通过 `ledger-actions` 动作块并经用户确认后落库，禁止模型用文件/命令工具直接修改本地台账数据。
- 不绕过宿主 preset、沙箱模式、审批策略或网络策略；工具可用范围由宿主配置决定。
- 台账会话继续使用 `~/.dsh/ccteamtask` 专用工作区与宿主默认 preset，与原生新建会话保持一致。
- 不新增后端/API、不新增依赖，不改变团队台账与个人台账数据隔离。
- 前端无自动化测试框架，验证以构建与 DSH 宿主手工验收为准。

## 3. 候选方案

| 方案 | 优点 | 缺点 |
|---|---|---|
| A. 仅删除提示词禁止语句 | 改动最小，网页/GitHub 查询可恢复 | 工具调用过程不可见；需要审批的工具仍可能挂起；模型可能误用工具直接改台账 |
| B. 删除禁止语句并补充台账写入约束，同时在台账对话区桥接审批交互与工具状态 | 复用原生会话能力，安全边界不变，审批可在对话区完成 | 需透传 `uiSession` 并增加少量对话区 UI；不覆盖 `ask_user_question` 图形化交互 |
| C. 为台账助手单独实现一套工具调用/审批逻辑 | 可完全定制 | 重复实现宿主能力，违背复用原则且维护成本高 |

## 4. 最终决策

采纳方案 B，实际实现口径如下：

1. `chat/context.ts` 的 `buildChatPrompt()` 删除“不要调用任何宿主工具”，改为：
   - 修改台账只在最终回答末尾输出一个 `ledger-actions` 动作块（单次最多 50 条），没有修改时不输出；
   - 查询外部网页、GitHub、本机文件或执行命令时可调用当前会话提供的工具（如 `web_search`、`web_fetch`、`pwsh` 等）；
   - 禁止使用工具直接修改台账数据（本地库文件或应用状态）；
   - 需要用户补充确认时用自然语言提问，不调用 `ask_user_question`。
2. `client/index.ts` 读取可选服务 `uiSession` 并透传到 `WorkbenchRoot` → `LedgerChatPanel`；缺失时降级为不显示审批条，普通问答与无需审批的工具仍可用。
3. `LedgerChatPanel` 订阅 `uiSession.pendingInteractions`，仅处理当前台账会话的 `approval` 交互，在对话区渲染审批条（工具名、原因、允许一次/拒绝），调用交互对象的 `answer('allowed-once' | 'rejected')`；失败显示错误提示。
4. 运行态从当前 turn 的 `tool/call` / `tool/result` 事件计算活跃工具名并显示“正在使用工具：{name}…”。
5. 沿用手机会话默认 preset、沙箱与审批策略；不新增 GitHub MCP 配置，也不实现 `ask_user_question` 图形化面板。

## 5. 影响与风险

- 允许工具后，模型可能调用 `pwsh` 等工具执行本地操作；台账写入约束依赖提示词与后续人工确认，不构成运行期强隔离，仍应依赖宿主沙箱和审批策略。
- 若模型忽略约束调用 `ask_user_question`，台账对话区无法回答该交互；当前通过提示词规避，后续可按需补做提问面板。
- 审批交互仅覆盖台账当前会话；子代理等其他会话的审批仍由宿主原生界面处理。
- 外部网页/GitHub 访问能力取决于宿主默认 preset、网络策略、已配置 MCP 与用户审批结果。
- 已通过 `node build.mjs` 构建；DSH 宿主内界面手工验收尚未执行。

## 6. 决策状态

| 项目 | 内容 |
|---|---|
| 决策编号 | `dsh-ccteamtask-0006` |
| 适用模块 | 前端 `dsh-ccteamtask`（个人台账助手/对话区） |
| 状态 | 已采纳 |
| 决策日期 | 2026-12-24 |
| 关联决策 | `dsh-ccteamtask-0001`、`dsh-ccteamtask-0005` |

## 7. 参考资料

- [`../functional-requirements.md`](../functional-requirements.md) §7.3 对话助手
- [`../architecture.md`](../architecture.md) `src/client/index.ts` / `WorkbenchRoot` / `LedgerChatPanel`
- [`../development-guide.md`](../development-guide.md) 其余原 `src/client/` 文件与 `views/`
- [`../test-plan.md`](../test-plan.md) `TC-UI-CHAT-01`～`04`
- [`../../../CHANGELOG.md`](../../../CHANGELOG.md) 2026-12-24 台账助手工具能力条目
