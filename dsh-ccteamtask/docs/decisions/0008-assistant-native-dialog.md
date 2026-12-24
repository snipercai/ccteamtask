# dsh-ccteamtask-0008：个人台账助手对齐 DSH 原生对话框与模型选择修复（dsh-ccteamtask-0008）

## 1. 背景与问题

个人台账助手在 DSH 宿主内无法选择模型。插件日志显示 `apply` 时读取可选服务 `modelDirectories` 为 `undefined`（`directory unavailable: session=true service=false`）：模型目录服务由 `dsh-client-ui-model-selection` 插件异步挂载，`ctx.get('modelDirectories')` 在插件启动阶段并不保证已就绪，且原实现捕获的为空值不会被后续更新。界面层也因此缺少原生模型菜单能力（分组、搜索、推理等级、失败重试等），输入区与消息展示沿用早期自定义样式。

## 2. 约束条件

- 不绕开宿主模型目录服务，不自行维护模型清单；会话与模型选择继续通过宿主 `sessions` / `modelDirectories` 能力完成。
- 不引入新依赖；不引入 HTML 注入；助手回复仅使用 React 节点渲染。
- 不改变台账写入确认、工具审批、数据隔离与 Token 约束。
- 不改变助手会话归属“团队台账”工作区与日志/错误信息中不出现敏感数据的既有约束。
- 前端无自动化测试框架，验证以构建、临时断言自检与 DSH 宿主手工验收为准。

## 3. 候选方案

| 方案 | 优点 | 缺点 |
|---|---|---|
| A. 仅在 `slots.inject` 中改用 `ctx.get('modelDirectories')` 兜底 | 改动最小 | 宿主注入结果会缓存；若首次渲染时服务仍未就绪，仍会持续缺失 |
| B. 在 `index.ts` 用 `ctx.inject(['modelDirectories'])` 建立桥接并支持界面订阅就绪变化，同时按宿主原生实现重写模型菜单与对话区样式 | 根因一次修复且兼容服务晚就绪；交互对齐宿主原生体验 | 需新增少量视图组件与样式，改动范围集中在助手模块 |
| C. 引入宿主 `ui-primitives` / `ui-model-selection` 组件复用 | 样式最一致 | 依赖宿主内部组件导出路径，插件安装面窄且易随宿主版本变化；当前项目约定不直接依赖内部 UI 组件 |

## 4. 最终决策

采纳方案 B：

1. `src/client/index.ts` 新增 `createModelDirectoriesBridge(ctx)`：通过 `ctx.inject(['modelDirectories'], ...)` 获取服务并订阅其释放，向 `WorkbenchRoot` / `LedgerChatPanel` 暴露 `getSnapshot`、`subscribe` 与 `directoryFor`；`directoryFor` 始终委托给当前服务实例。
2. `LedgerChatPanel` 订阅桥接就绪状态，服务晚就绪时自动补绑已恢复会话；首次点击模型选择器按需创建/恢复会话并绑定目录；打开菜单时刷新目录（`directory.load()`）。
3. `chat/model.ts` 扩展模型目录投影：提供方排序（`deepseek-account` → `deepseek-official` → 其余）、当前模型/推理等级解析、推理档位过滤（DeepSeek 自有渠道隐藏非默认 `off`）、模型名有序子序列搜索（前缀优先，其次紧凑度与目录顺序）。
4. 新增 `views/ModelMenu.tsx` 对齐宿主原生 `ModelSelect`：触发按钮（模型名 + 推理等级 + 箭头/选择中 spinner、窄容器退化为图标）、根菜单（模型/推理等级）、模型列表（提供方分组、模型数 > 4 时搜索、徽标、失败提供方重试、加载/空/错误状态）、推理等级列表、选中/等待态、键盘上下移动与 Esc 返回/关闭、点击外部关闭、失败时在菜单内提示且不关闭。
5. `LedgerChatPanel` 与 `styles.ts` 对齐 DSH 原生对话框：圆角输入卡片（附件“+”圆按钮、语音 chip、模型选择器、圆形发送/停止按钮、自适应高度输入框）、用户右对齐气泡与附件标签、助手 Markdown 渲染（新增 `views/MarkdownText.tsx`，支持标题/列表/表格/代码块/引用/链接与分隔线）、位于输入卡片上方的原生审批卡片、原生菜单材质技能菜单与运行态。新增 `views/ChatIcons.tsx` 图标组件；中英文词典补充模型选择、审批等待相关文案。
6. 模型或提供方已从目录删除时保留宿主已保存选择，但界面显示“请选择模型/加载中”等占位，不展示失效 ID。

## 5. 影响与风险

- 模型目录桥接为单例监听集合，组件卸载时取消订阅；宿主服务释放时桥接同步清空并通知界面重新进入未就绪态。
- `LedgerChatPanel` 每次打开模型菜单都会调用 `directory.load()`，与宿主原生行为一致；若宿主服务卸载后重新挂载，会自动重新绑定会话目录。
- 助手 Markdown 渲染为自研轻量实现，不覆盖完整 CommonMark（如嵌套列表、脚注、HTML 内联）；链接仅允许 `http/https`，其余按纯文本展示。
- `ModelMenu` 使用绝对定位锚定在输入卡片内，不再通过 portal 定位；在极端矮窗口下菜单最大高度受 `min(340px, 100vh - 180px)` 约束并内部滚动。
- 已通过：`node build.mjs` 构建通过（`lib/client.js` 已更新）；模型分组/搜索/推理档位与 Markdown 安全渲染临时断言自检通过。
- 未执行：DSH 宿主内界面手工验收（`TC-UI-CHAT-06/07`）、前端自动化测试（项目无测试框架）。已修改前端产物，需重新加载/重启 DSH 后生效。

## 6. 决策状态

| 项目 | 内容 |
|---|---|
| 决策编号 | `dsh-ccteamtask-0008` |
| 适用模块 | 前端 `dsh-ccteamtask`（个人台账助手/对话区） |
| 状态 | 已采纳 |
| 决策日期 | 2026-12-24 |
| 关联决策 | `dsh-ccteamtask-0006` |

## 7. 参考资料

- [`../functional-requirements.md`](../functional-requirements.md) §7.3 对话助手
- [`../architecture.md`](../architecture.md) `src/client/index.ts` / `ModelMenu.tsx` / `MarkdownText.tsx`
- [`../development-guide.md`](../development-guide.md) 变更记录
- [`../test-plan.md`](../test-plan.md) `TC-UI-CHAT-06`～`07`
- [`../../../CHANGELOG.md`](../../../CHANGELOG.md) 2026-12-24 个人台账助手原生对话框与模型选择修复条目
