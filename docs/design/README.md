# 设计文档目录说明

## 1. 目录用途

本目录用于存放项目的总体设计与各模块设计文档。项目包含两个完整子模块，模块相关设计文档按模块分目录维护，避免混淆：

| 目录 | 适用模块 | 说明 |
|---|---|---|
| `ccteamtask/` | 后端模块 | FastAPI 服务、SQLite 数据、认证、权限、任务 API 与审计 |
| `dsh-ccteamtask/` | 前端插件模块 | DSH 插件、视图、本地 Dexie 两库、离线与同步、Token 存储 |

跨模块或总体性的设计说明（架构、命名、参考项目复用策略等）放在本目录 `README.md` 索引及本目录权威设计方案中，不单独重复维护。

## 2. 权威设计依据

项目的权威设计方案是位于本目录的 [`ccteamtask设计方案V1.5.md`](ccteamtask设计方案V1.5.md)，其章节按模块对应关系如下：

| 内容 | 适用模块 | 设计方案章节 |
|---|---|---|
| 背景、目标、设计原则、v1 非目标 | 公共 | 第一章 |
| 命名规范、项目结构 | 公共 | 第二、三章 |
| 架构与技术选型、后端约束 | 公共/后端 | 第四章 |
| 参考项目及复用策略 | 公共/前端 | 第五章 |
| 服务端 SQLite 数据模型、事务规则、审计 action | 后端 | 6.1–6.3 |
| 本地 Dexie 两库、离线启动与身份缓存 | 前端 | 6.4–6.5 |
| 数据库迁移规则 | 公共（后端 + 前端各自约束） | 6.6 |
| 用户身份、Access Token、引导与管理 | 后端（Token 客户端存储见前端） | 第七章 |
| 权限模型与权限矩阵 | 后端 | 第八章 |
| 任务流程、审计、并发 | 后端 | 第九章 |
| API 设计 | 后端 | 第十章 |
| 前端视图、同步与离线、我的台账、类型生成、Token 存储 | 前端 | 第十一章 |
| 安全要求、异常处理 | 公共（按模块落地） | 第十二、十三章 |
| 第一版功能范围、实施计划、核心测试场景、交付要求、AI 执行规则 | 公共 | 第十四至十八章 |
| 已确认决策 D01–D27、开发优先级 | 公共 | 附录 A、附录 B |

**说明**：权威设计方案当前实际位置为 `docs/design/ccteamtask设计方案V1.5.md`（初始化时由既有材料迁入）。设计方案第二章命名规范中计划的总文档位置为 `docs/ccteamtask-design-v1.5.md`，与实际路径/文件名存在差异；是否按计划改名待用户确认，改名时须同步更新全部引用。

## 3. 模块设计文档

| 模块 | 目录说明 | 设计概览 |
|---|---|---|
| 后端 `ccteamtask` | [`ccteamtask/README.md`](ccteamtask/README.md) | [`ccteamtask/design-overview.md`](ccteamtask/design-overview.md) |
| 前端 `dsh-ccteamtask` | [`dsh-ccteamtask/README.md`](dsh-ccteamtask/README.md) | [`dsh-ccteamtask/design-overview.md`](dsh-ccteamtask/design-overview.md) |

模块设计概览只做模块边界、权威章节索引与规划模块映射，**不重复维护**设计方案中已定义的字段、表结构、接口与规则；详细内容以设计方案对应章节为准。

## 4. 文件组织与命名

- 模块专属设计文档放入对应模块子目录；跨模块设计文档放在本目录或引用设计方案。
- 文件名优先使用小写英文和连字符（如 `system-architecture.md`、`data-model.md`）；`design-overview.md` 为本目录约定的模块设计概览入口。
- 新建文档可参考通用设计文档模板结构（背景与目标、设计范围、需求与约束、总体方案、详细设计、异常与边界、安全与可靠性、待确认事项、相关文档），只保留有实际价值的章节。
- 设计方案已覆盖的主题不另建重复文档；需要补充时以引用设计方案为主。
- 涉及已确认技术决策的选择与结论记录在 [`../decisions/`](../decisions/README.md)，设计文档引用决策记录。

## 5. 编写与维护要求

- 遵循 [`../ai/documentation-standards.md`](../ai/documentation-standards.md)。
- 必须区分已实现设计、开发中内容、规划内容与待确认事项。
- 修改后端或前端架构、数据模型、接口或权限规则时，同步检查对应模块设计文档、该模块的开发/测试/部署文档以及 `docs/ai/coding-standards.md` 是否需要更新。
- 设计文档与代码不一致时，先以实际代码和验证结果核实事实，再向用户说明并同步修订。

## 6. 当前文件

| 文件 | 说明 |
|---|---|
| `README.md` | 本目录说明与总体设计索引 |
| [`ccteamtask/README.md`](ccteamtask/README.md) | 后端设计文档目录说明 |
| [`ccteamtask/design-overview.md`](ccteamtask/design-overview.md) | 后端模块设计概览（规划） |
| [`dsh-ccteamtask/README.md`](dsh-ccteamtask/README.md) | 前端设计文档目录说明 |
| [`dsh-ccteamtask/design-overview.md`](dsh-ccteamtask/design-overview.md) | 前端模块设计概览（规划） |
| [`ccteamtask设计方案V1.5.md`](ccteamtask设计方案V1.5.md) | 权威设计方案 |
