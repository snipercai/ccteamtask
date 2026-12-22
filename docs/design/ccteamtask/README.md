# 后端模块设计文档说明（ccteamtask）

## 1. 目录用途

本目录存放后端模块 `ccteamtask/`（独立 FastAPI 服务）的设计文档。适用于后端架构、数据模型、接口、权限、事务与审计等设计内容。

## 2. 当前文件

| 文件 | 用途 |
|---|---|
| `README.md` | 本目录说明 |
| [`design-overview.md`](design-overview.md) | 后端模块设计概览：模块边界、权威章节索引、规划模块映射与设计约束 |

## 3. 权威依据与不重复维护原则

- 后端详细设计以上层目录 [`ccteamtask设计方案V1.5.md`](../ccteamtask设计方案V1.5.md) 为准：第四章 4.2/4.3（技术选型与后端约束）、6.1–6.3（服务端 SQLite 模型、关键规则、审计 action）、6.6（服务端迁移）、第七章（身份与 Token）、第八章（权限模型）、第九章（任务流程）、第十章（API）、第十三章（异常处理）、第十六章（服务端测试场景）。
- 本目录文档只做模块边界、实现导读与规划映射，不复制表结构、接口清单与权限矩阵正文；设计方案更新时以设计方案为准并检查本目录是否需要同步。

## 4. 编写与维护要求

- 遵循 [`../../ai/documentation-standards.md`](../../ai/documentation-standards.md) 与 [`../../ai/coding-standards.md`](../../ai/coding-standards.md)。
- 当前后端尚无源代码，文档中规划内容必须标注“规划/待实现/待确认”。
- 新增后端设计文档放在本目录，按主题使用小写英文与连字符命名（如 `data-model.md`、`api-design.md`），并在本 README 中登记。
- 涉及决策变更时同步检查 [`../../decisions/`](../../decisions/README.md)；涉及开发、测试、部署说明时同步检查对应模块文档。

## 5. 目录使用边界

本目录只存放后端设计文档；后端代码位于 [`../../../ccteamtask/`](../../../ccteamtask/README.md)，部署说明见 [`../../deployment/ccteamtask/`](../../deployment/ccteamtask/README.md)，测试计划见 [`../../testing/ccteamtask/`](../../testing/ccteamtask/README.md)。
