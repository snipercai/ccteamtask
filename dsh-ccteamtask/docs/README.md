# 前端模块文档说明（dsh-ccteamtask）

## 1. 目录用途

本目录存放前端插件模块 `dsh-ccteamtask/` 的项目实例化文档：功能需求、设计概览、架构、安全、开发指南、测试计划与部署发布说明。公共规范与跨模块文档统一在根目录 [`docs/`](../../docs/README.md) 维护，本目录不复制其正文。

## 2. 当前文件

| 文件 | 用途 |
|---|---|
| `README.md` | 本目录说明 |
| [`functional-requirements.md`](functional-requirements.md) | 前端功能需求（v1）：登录与认证、团队台账、用户管理、备份恢复与 GitLab 数据迁移、个人台账、数据隔离、离线同步、安全与验收要点 |
| [`design-overview.md`](design-overview.md) | 前端模块设计概览：模块定位、设计目标、设计文档导航、核心约定、决策索引与当前限制 |
| [`architecture.md`](architecture.md) | 前端模块架构：总体架构、插件加载、模块划分与依赖、数据流、本地存储、构建分发与架构约束 |
| [`security.md`](security.md) | 前端安全设计：信任边界、身份与 Token、权限提示、数据隔离、传输、渲染、日志、管理操作与安全验收要点 |
| [`development-guide.md`](development-guide.md) | 前端开发指南：实现现状、实际结构、本地存储、构建与打包校验、启动与同步行为、开发约束与常见问题 |
| [`test-plan.md`](test-plan.md) | 前端测试计划与执行情况（构建/打包校验、个人台账、本地两库隔离、离线启动、Token/identity、同步与界面交互） |
| [`deployment-guide.md`](deployment-guide.md) | 前端插件部署与 npm 发布指南：构建与打包校验、插件市场/npm/本地/tarball 安装、安装与卸载验证、首次登录、npm 发布与版本回滚 |
| [`使用帮助.md`](使用帮助.md) | 面向最终用户的使用帮助文档，可直接上传到“帮助与反馈 → 帮助”作为全局帮助文档 |
| [`decisions/`](decisions/README.md) | 前端模块专属决策记录（`0001` 团队台账复用、`0002` 提醒双台账编辑、`0003` GitLab 分台账同步、`0004` 提醒分类本地配置、`0005` 顶部统计与提醒本地配置、`0006` 台账助手宿主工具、`0007` 备份恢复页离线上传与缓存同步、`0008` 台账助手原生对话框、`0009` 台账助手快照裁剪、`0010` 台账助手扩展团队台账操作） |

## 3. 权威依据与不重复维护原则

- 前端功能需求以 [`functional-requirements.md`](functional-requirements.md) 为主，详细设计与权威规则以根目录 [`docs/ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) 为准：第三章（目录与安装要求）、第五章（复用策略）、6.4（本地存储）、6.5（离线启动与身份缓存）、6.6（本地数据迁移）、7.3（Token 客户端存储）、第十一章（前端设计）、第十三章（异常处理）、第十六章 16.7（个人与本地存储场景）。
- 本目录文档只做模块需求、模块边界、实现导读与规划映射，不复制完整 schema 定义与设计正文；需求或设计方案更新时以设计方案为准并检查本目录是否需要同步。
- 公共规范见 [`docs/ai/`](../../docs/ai/README.md)；公共决策见 [`docs/decisions/`](../../docs/decisions/README.md)；模块专属决策如产生，记录在本目录 `decisions/` 下。

## 4. 编写与维护要求

- 遵循 [`../../docs/ai/documentation-standards.md`](../../docs/ai/documentation-standards.md) 与 [`../../docs/ai/coding-standards.md`](../../docs/ai/coding-standards.md)。
- 文档中的命令、Node 版本与依赖要求必须标明是否已验证；不得将未执行内容描述为通过。
- 新增前端文档放在本目录，按主题使用小写英文与连字符命名（如 `local-db.md`、`offline-sync.md`），并在本 README 中登记。
- 跨模块公共约定写入根目录 [`CONTRIBUTING.md`](../../CONTRIBUTING.md) 或 [`docs/ai/`](../../docs/ai/README.md)，不在本目录重复维护。
- 前端构建方式、本地库结构、测试或插件安装方式变化时，同步更新本目录对应文档与根 `README.md`。

## 5. 目录使用边界

本目录只存放前端插件模块文档；前端代码位于 [`../`](../README.md)，前端测试代码位于 [`../tests/`](../tests/)，后端模块文档位于 [`../../ccteamtask/docs/`](../../ccteamtask/docs/README.md)。
