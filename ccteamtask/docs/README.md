# 后端模块文档说明（ccteamtask）

## 1. 目录用途

本目录存放后端模块 `ccteamtask/` 的项目实例化文档：功能需求、设计概览、架构、安全、API 设计、数据库设计、开发指南、测试计划与部署指南。公共规范与跨模块文档统一在根目录 [`docs/`](../../docs/README.md) 维护，本目录不复制其正文。

## 2. 当前文件

| 文件 | 用途 |
|---|---|
| `README.md` | 本目录说明 |
| [`functional-requirements.md`](functional-requirements.md) | 后端功能需求（v1）：服务配置、认证与 Token、用户管理、任务管理、归档恢复、审计、事务一致性与验收要点 |
| [`design-overview.md`](design-overview.md) | 后端模块设计概览：模块定位、设计目标、文档导航、核心约定、决策索引与当前限制 |
| [`architecture.md`](architecture.md) | 后端模块架构：总体架构、启动运行、模块划分与依赖、请求/写事务/同步/归档数据流、部署架构与约束 |
| [`security.md`](security.md) | 后端安全设计：信任边界、Token 安全、权限控制、输入校验、事务审计、错误处理、部署安全与已知风险 |
| [`api-design.md`](api-design.md) | API 设计：认证与请求/响应约定、接口清单、错误码、权限矩阵、并发语义与示例 |
| [`database-design.md`](database-design.md) | 数据库设计：SQLite 表结构、字段约束、索引、写事务与版本规则、迁移、备份与保留 |
| [`development-guide.md`](development-guide.md) | 后端开发指南：开发环境、实际结构、已验证命令、API 速查与调试约定 |
| [`test-plan.md`](test-plan.md) | 后端测试计划与执行情况（认证、权限、指派、审计、归档恢复、并发与事务） |
| [`deployment-guide.md`](deployment-guide.md) | 后端部署指南：离线生产发布打包、本地（Linux/Windows）/Docker/K8s 部署、配置、验证、备份、升级回滚与运维 |
| [`decisions/README.md`](decisions/README.md) | 后端模块技术决策目录说明（含 `0001` 部署、`0002` 在线备份恢复与离线上传、`0003` 全局任务类型、`0004` 客户端生成展示编号；离线备份上传跨模块决策见公共 `0003`） |

## 3. 权威依据与不重复维护原则

- 跨模块需求、总体设计、权限模型与关键决策以根目录 [`docs/ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md) 为准：第四章（技术选型与后端约束）、第六章（数据模型与关键规则）、第七章（身份与 Token）、第八章（权限模型）、第九章（任务流程）、第十章（API）、第十二章（安全）、第十三章（异常处理）、第十六章（服务端测试场景）。
- 本目录文档维护后端**实际落地细节**：功能需求、架构、安全、API 清单、数据库结构、开发/测试/部署方式；与设计方案或实际代码不一致时，以设计方案与实际代码为准并同步修正文档。
- 公共规范见 [`docs/ai/`](../../docs/ai/README.md)；公共决策见 [`docs/decisions/`](../../docs/decisions/README.md)；模块专属决策记录在本目录 [`decisions/`](decisions/README.md) 下。

## 4. 编写与维护要求

- 遵循 [`../../docs/ai/documentation-standards.md`](../../docs/ai/documentation-standards.md) 与 [`../../docs/ai/coding-standards.md`](../../docs/ai/coding-standards.md)。
- 文档中的命令、依赖版本与配置默认值必须标明是否已验证；不得将未执行内容描述为通过。
- 新增后端文档放在本目录，按主题使用小写英文与连字符命名（如 `api-design.md`、`database-design.md`），并在本 README 中登记。
- 跨模块公共约定写入根目录 [`CONTRIBUTING.md`](../../CONTRIBUTING.md) 或 [`docs/ai/`](../../docs/ai/README.md)，不在本目录重复维护。
- 后端接口、数据结构、构建、测试或部署方式变化时，同步更新本目录对应文档（`api-design.md`、`database-design.md` 等）与根 `README.md`。

## 5. 目录使用边界

本目录只存放后端模块文档；后端代码位于 [`../`](../README.md)，后端测试代码位于 [`../tests/`](../tests/)，前端插件文档位于 [`../../dsh-ccteamtask/docs/`](../../dsh-ccteamtask/docs/README.md)。
