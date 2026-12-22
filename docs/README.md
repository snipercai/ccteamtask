# 项目文档目录说明

## 1. 目录用途

本目录存放 `ccteamtask` 项目的研发文档，按内容职责分类组织，与根目录的 [`AGENTS.md`](../AGENTS.md)、[`README.md`](../README.md) 及权威设计方案配合使用。

## 2. 目录结构

| 子目录 | 职责 | 模块组织方式 |
|---|---|---|
| [`ai/`](ai/README.md) | 项目 AI 研发规范（权威，公共） | 不按模块拆分，统一适用于前后端 |
| [`design/`](design/README.md) | 总体设计与模块设计文档 | `ccteamtask/`（后端）、`dsh-ccteamtask/`（前端） |
| [`development/`](development/README.md) | 开发环境、构建、运行及开发说明 | `ccteamtask/`、`dsh-ccteamtask/` |
| [`testing/`](testing/README.md) | 测试计划、测试场景与测试记录 | `ccteamtask/`、`dsh-ccteamtask/` |
| [`deployment/`](deployment/README.md) | 部署/安装说明、升级回滚与运维操作 | `ccteamtask/`（后端部署）、`dsh-ccteamtask/`（插件安装） |
| [`decisions/`](decisions/README.md) | 重要技术决策记录 | 公共决策在根目录，模块专属决策按模块子目录归档（首次记录时创建） |

未创建的子目录及原因：

- `requirements/`：当前需求范围、功能要求与验收标准已集中记录在设计方案第一章、第九章、第十四章与第十六章，单独拆分会产生重复维护；后续出现独立需求材料时再按需创建。

## 3. 公共文档与模块文档划分

项目包含两个完整子模块 `ccteamtask/`（后端）与 `dsh-ccteamtask/`（前端插件）。除公共规范文档外，所有项目实例文档必须区分模块：

- **公共文档（不按模块拆分）**：`docs/ai/` 下的 AI 研发规范、本 README、`docs/decisions/` 公共决策、根目录 `README.md` / `AGENTS.md` / `CONTRIBUTING.md` / `CHANGELOG.md`，以及权威设计方案中跨模块的总体章节。
- **模块文档（必须区分模块）**：设计、开发、测试、部署/安装、模块专属决策等文档，放入 `docs/<类型>/ccteamtask/` 或 `docs/<类型>/dsh-ccteamtask/`。
- **模块文档要求**：每个模块子目录必须有 `README.md` 说明目录用途与已有文档；模块文档只描述该模块内容，引用其他模块或公共文档时使用相对链接，不复制其正文。
- **跨模块内容**：总体架构、公共约束写入公共文档或设计方案；确需跨模块引用时指向权威文档，不重复维护。

## 4. 文档分类规则

- 要解决什么问题、实现什么功能、范围与验收 → 若已独立成文则放 `requirements/`；当前以设计方案为准。
- 系统如何设计、模块如何协作、数据模型、API → 设计方案（权威）及 `design/<模块>/`。
- 如何开发、构建、调试 → `development/<模块>/`。
- 如何验证功能与质量、测试场景与结果 → `testing/<模块>/`。
- 如何安装、部署、备份和运维 → `deployment/<模块>/`。
- 重要技术方案的选择过程与结论 → `decisions/`；设计方案附录 A 已确认的 D01–D27 以设计方案为权威，不重复记录。
- AI 行为约束与研发要求 → `ai/`（公共，不按模块拆分）。

一份文档涉及多个主题时，按主要目的确定唯一存放位置，其他文档通过引用关联。

## 5. 文件命名与编写要求

- 文件名简洁明确，优先使用小写英文和连字符，同一分类内风格一致；避免 `new.md`、`temp.md`、`final.md` 等名称。
- 模块文档放在对应模块目录，文件名不必重复模块前缀（如 `docs/development/ccteamtask/development-guide.md`）。
- 所有文档必须遵循 [`ai/documentation-standards.md`](ai/documentation-standards.md)。
- 文档必须区分：已实现、开发中、已规划（未实现）、待确认；当前项目尚未创建业务代码，相关命令与功能均标注为规划或待实现。
- 新建文档可按类型参考通用项目文档模板结构（需求、设计、开发、测试、部署、技术决策），只保留有实际价值的章节，不保留未清理的占位符。
- 文档之间使用明确、有效的相对路径引用。

## 6. 目录使用边界

本目录只存放项目文档，不存放程序代码、测试代码、可执行脚本、实际配置、部署资源或示例代码。后续如创建 `tests/`、`scripts/`、`config/`、`deploy/`、`tools/`、`examples/`，应放在根目录对应职责目录并补充其 README；文档可说明其用途，但不得复制这些文件到 `docs/` 维护。

## 7. 文档索引

### 公共文档

| 文档 | 说明 |
|---|---|
| [`design/ccteamtask设计方案V1.5.md`](design/ccteamtask设计方案V1.5.md) | 项目权威设计方案（需求、总体设计、数据模型、API、权限、测试场景、里程碑与决策） |
| [`ai/README.md`](ai/README.md) | AI 研发规范索引与阅读顺序（公共规范，不按模块拆分） |
| [`decisions/README.md`](decisions/README.md) | 技术决策记录约定（含模块归属规则） |

### 后端模块 `ccteamtask`

| 文档 | 说明 |
|---|---|
| [`design/ccteamtask/design-overview.md`](design/ccteamtask/design-overview.md) | 后端设计概览与权威章节索引 |
| [`development/ccteamtask/development-guide.md`](development/ccteamtask/development-guide.md) | 后端开发指南（规划） |
| [`testing/ccteamtask/test-plan.md`](testing/ccteamtask/test-plan.md) | 后端测试计划（全部未执行） |
| [`deployment/ccteamtask/deployment-guide.md`](deployment/ccteamtask/deployment-guide.md) | 后端部署指南（规划） |

### 前端模块 `dsh-ccteamtask`

| 文档 | 说明 |
|---|---|
| [`design/dsh-ccteamtask/design-overview.md`](design/dsh-ccteamtask/design-overview.md) | 前端设计概览与权威章节索引 |
| [`development/dsh-ccteamtask/development-guide.md`](development/dsh-ccteamtask/development-guide.md) | 前端开发指南（规划） |
| [`testing/dsh-ccteamtask/test-plan.md`](testing/dsh-ccteamtask/test-plan.md) | 前端测试计划（全部未执行） |
| [`deployment/dsh-ccteamtask/installation-guide.md`](deployment/dsh-ccteamtask/installation-guide.md) | 前端插件安装说明（规划） |

## 8. 维护规则

- 新增文档前先判断属于公共还是具体模块：公共规范放 `docs/ai/` 或根公共文档，模块文档必须放入对应模块子目录。
- 新增或删除分类目录 / 模块子目录时同步更新本 README。
- 分类目录或模块子目录中文件变化时检查对应 README；修改需求、架构、接口、配置或部署方式时检查对应模块及公共文档同步更新。
- 删除文档前检查是否存在其他文档或代码引用；过时文档及时修订或标注状态。
- 不得保留与实际项目结构不一致的文件清单。
