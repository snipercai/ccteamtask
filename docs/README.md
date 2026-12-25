# 项目文档目录说明

## 1. 目录用途

本目录存放 `ccteamtask` 项目的公共文档与跨模块文档，与根目录的 [`AGENTS.md`](../AGENTS.md)、[`README.md`](../README.md) 配合使用。各模块的项目实例化文档（需求、设计、开发、测试、部署/安装）放在对应模块自己的 `docs/` 目录下，不再集中放在根目录 `docs/` 中。

## 2. 目录结构

### 根目录 `docs/`（公共与跨模块）

| 目录/文件 | 职责 |
|---|---|
| [`ai/`](ai/README.md) | 项目 AI 研发规范（权威，公共） |
| [`decisions/`](decisions/README.md) | 技术决策记录约定与公共决策 |
| [`ccteamtask设计方案V1.5.md`](ccteamtask设计方案V1.5.md) | 项目权威设计方案（跨模块：需求、总体设计、数据模型、API、权限、测试场景、里程碑与决策） |
| `README.md` | 本目录说明与文档索引 |

未创建的子目录及原因：

- `requirements/`：当前未单独创建；跨模块需求以设计方案为准，模块功能需求分别见 `ccteamtask/docs/functional-requirements.md` 与 `dsh-ccteamtask/docs/functional-requirements.md`；后续出现独立公共需求材料时再按需创建。

### 模块 `docs/`（项目实例化文档）

| 模块 | 文档目录 | 内容 |
|---|---|---|
| 后端 `ccteamtask/` | [`ccteamtask/docs/`](../ccteamtask/docs/README.md) | 功能需求、设计概览、架构、安全、API 设计、数据库设计、开发指南、测试计划、部署指南、模块决策 |
| 前端 `dsh-ccteamtask/` | [`dsh-ccteamtask/docs/`](../dsh-ccteamtask/docs/README.md) | 功能需求、设计概览、架构、安全、开发指南、测试计划、部署发布说明 |

## 3. 公共文档与模块文档划分

项目包含两个完整子模块 `ccteamtask/`（后端）与 `dsh-ccteamtask/`（前端插件）。除公共文档外，所有项目实例文档必须区分模块：

- **公共文档（不按模块拆分）**：根目录 `docs/ai/` 下的 AI 研发规范、根目录 `docs/decisions/` 公共决策、本 README、权威设计方案 `docs/ccteamtask设计方案V1.5.md` 中跨模块的总体章节，以及根目录 `README.md` / `AGENTS.md` / `CONTRIBUTING.md` / `CHANGELOG.md`。
- **模块文档（放在对应模块 `docs/` 下）**：需求、架构、安全、设计、API/数据库设计、开发、测试、部署/安装、模块专属决策等文档，放入 `ccteamtask/docs/` 或 `dsh-ccteamtask/docs/`，扁平放置（文件名已体现类型，不按 design/development/testing/deployment 再分子目录）。
- **模块文档要求**：每个模块 `docs/` 必须有 `README.md` 说明目录用途与已有文档；模块文档只描述该模块内容，引用其他模块或公共文档时使用相对链接，不复制其正文。
- **跨模块内容**：总体架构、公共约束写入公共文档或设计方案；确需跨模块引用时指向权威文档，不重复维护。

## 4. 文档分类规则

- 要解决什么问题、实现什么功能、范围与验收 → 模块 `docs/functional-requirements.md`（如已创建）与权威设计方案。
- 系统如何设计、模块如何协作、数据模型、API → 设计方案（权威）及模块 `docs/design-overview.md`、`docs/architecture.md`、`docs/security.md`。
- 如何开发、构建、调试 → 模块 `docs/development-guide.md`。
- 如何验证功能与质量、测试场景与结果 → 模块 `docs/test-plan.md`。
- 如何安装、部署、备份和运维 → 对应模块 `docs/deployment-guide.md`（前端包含安装与 npm 发布）。
- 重要技术方案的选择过程与结论 → 公共决策放 `docs/decisions/`，模块专属决策放 `<模块>/docs/decisions/`；设计方案附录 A 已确认的 D01–D27 以设计方案为权威，不重复记录。
- AI 行为约束与研发要求 → `docs/ai/`（公共，不按模块拆分）。

一份文档涉及多个主题时，按主要目的确定唯一存放位置，其他文档通过引用关联。

## 5. 文件命名与编写要求

- 文件名简洁明确，优先使用小写英文和连字符，同一分类内风格一致；避免 `new.md`、`temp.md`、`final.md` 等名称。
- 模块文档放在对应模块 `docs/` 目录，文件名不必重复模块前缀（如 `ccteamtask/docs/development-guide.md`）。
- 所有文档必须遵循 [`ai/documentation-standards.md`](ai/documentation-standards.md)。
- 文档必须区分：已实现、开发中、已规划（未实现）、待确认。
- 新建文档可按类型参考通用项目文档模板结构（需求、设计、开发、测试、部署、技术决策），只保留有实际价值的章节，不保留未清理的占位符。
- 文档之间使用明确、有效的相对路径引用。

## 6. 目录使用边界

根目录 `docs/` 只存放公共与跨模块文档，不存放模块实例化文档、程序代码、测试代码、可执行脚本、实际配置、部署资源或示例代码。模块文档只放在对应模块 `docs/` 下；后续如创建 `tests/`、`scripts/`、`config/`、`deploy/`、`tools/`、`examples/`，应放在根目录对应职责目录并补充其 README。

## 7. 文档索引

### 公共文档

| 文档 | 说明 |
|---|---|
| [`ccteamtask设计方案V1.5.md`](ccteamtask设计方案V1.5.md) | 项目权威设计方案（需求、总体设计、数据模型、API、权限、测试场景、里程碑与决策） |
| [`ai/README.md`](ai/README.md) | AI 研发规范索引与阅读顺序（公共规范，不按模块拆分） |
| [`decisions/README.md`](decisions/README.md) | 技术决策记录约定（含模块归属规则与公共决策 `0001` 统一任务 ID、`0002` GitLab 团队数据迁移、`0003` 离线备份上传与离线迁移快照恢复、`0004` 团队任务移动） |

### 后端模块 `ccteamtask`

| 文档 | 说明 |
|---|---|
| [`ccteamtask/docs/README.md`](../ccteamtask/docs/README.md) | 后端模块文档说明 |
| [`ccteamtask/docs/functional-requirements.md`](../ccteamtask/docs/functional-requirements.md) | 后端功能需求（v1）：认证与 Token、用户管理、任务管理、归档恢复、审计与验收要点 |
| [`ccteamtask/docs/design-overview.md`](../ccteamtask/docs/design-overview.md) | 后端设计概览：定位、目标、文档导航、核心约定与当前限制 |
| [`ccteamtask/docs/architecture.md`](../ccteamtask/docs/architecture.md) | 后端模块架构：总体架构、模块划分、写事务、同步与归档数据流 |
| [`ccteamtask/docs/security.md`](../ccteamtask/docs/security.md) | 后端安全设计：Token、权限控制、输入校验、事务审计与部署安全 |
| [`ccteamtask/docs/api-design.md`](../ccteamtask/docs/api-design.md) | API 设计：接口清单、错误码、权限矩阵、并发语义与示例 |
| [`ccteamtask/docs/database-design.md`](../ccteamtask/docs/database-design.md) | 数据库设计：SQLite 表结构、索引、事务版本规则与迁移 |
| [`ccteamtask/docs/development-guide.md`](../ccteamtask/docs/development-guide.md) | 后端开发指南（环境、结构、已验证命令、API 速查与调试约定） |
| [`ccteamtask/docs/test-plan.md`](../ccteamtask/docs/test-plan.md) | 后端测试计划与执行情况 |
| [`ccteamtask/docs/deployment-guide.md`](../ccteamtask/docs/deployment-guide.md) | 后端离线打包、本地/Docker/K8s 部署、备份与运维说明 |
| [`ccteamtask/docs/decisions/README.md`](../ccteamtask/docs/decisions/README.md) | 后端模块技术决策记录（`0001` 部署载体与离线发布、`0002` 在线备份恢复与离线上传、`0003` 全局任务类型、`0004` 客户端生成展示编号） |

### 前端模块 `dsh-ccteamtask`

| 文档 | 说明 |
|---|---|
| [`dsh-ccteamtask/docs/README.md`](../dsh-ccteamtask/docs/README.md) | 前端模块文档说明 |
| [`dsh-ccteamtask/docs/functional-requirements.md`](../dsh-ccteamtask/docs/functional-requirements.md) | 前端功能需求（v1）：团队协作、用户管理、个人台账、数据隔离与验收要点 |
| [`dsh-ccteamtask/docs/design-overview.md`](../dsh-ccteamtask/docs/design-overview.md) | 前端设计概览：模块定位、设计目标、文档导航与当前限制 |
| [`dsh-ccteamtask/docs/architecture.md`](../dsh-ccteamtask/docs/architecture.md) | 前端模块架构：总体架构、模块划分、数据流、本地存储与构建分发 |
| [`dsh-ccteamtask/docs/security.md`](../dsh-ccteamtask/docs/security.md) | 前端安全设计：Token、权限提示、数据隔离、传输、渲染与安全验收 |
| [`dsh-ccteamtask/docs/development-guide.md`](../dsh-ccteamtask/docs/development-guide.md) | 前端开发指南：结构、构建与打包校验、启动/同步行为、开发约束与常见问题 |
| [`dsh-ccteamtask/docs/test-plan.md`](../dsh-ccteamtask/docs/test-plan.md) | 前端测试计划（构建/打包校验已通过，界面手工验收待执行） |
| [`dsh-ccteamtask/docs/deployment-guide.md`](../dsh-ccteamtask/docs/deployment-guide.md) | 前端插件部署与 npm 发布指南（含安装、升级回滚） |
| [`dsh-ccteamtask/docs/decisions/README.md`](../dsh-ccteamtask/docs/decisions/README.md) | 前端模块技术决策记录（`0001` 团队台账复用、`0002` 提醒双台账编辑、`0003` GitLab 分台账同步、`0004/0005` 提醒分类与顶部栏本地配置、`0006` 台账助手宿主工具、`0007` 备份恢复页离线上传与缓存同步、`0008` 助手原生对话框与模型选择修复、`0009` 助手提示词与快照按需裁剪） |

## 8. 维护规则

- 新增文档前先判断属于公共还是具体模块：公共规范放根 `docs/ai/` 或根公共文档，模块文档必须放入对应模块 `docs/` 目录，不放在根 `docs/` 下。
- 新增或删除根 `docs/` 分类目录或模块 `docs/` 内文档时同步更新本 README 与对应模块 `docs/README.md`。
- 修改需求、架构、接口、配置或部署方式时检查对应模块及公共文档同步更新。
- 删除文档前检查是否存在其他文档或代码引用；过时文档及时修订或标注状态。
- 不得保留与实际项目结构不一致的文件清单。
