# 开发文档目录说明

## 1. 目录用途

本目录用于存放项目开发环境、项目结构、构建、运行、调试及开发协作相关说明。项目包含后端 `ccteamtask` 与前端插件 `dsh-ccteamtask` 两个完整子模块，开发文档按模块分目录维护。

## 2. 目录结构

| 目录/文件 | 适用范围 | 说明 |
|---|---|---|
| [`ccteamtask/`](ccteamtask/README.md) | 后端模块 | 后端开发环境、规划结构、运行与测试命令 |
| [`dsh-ccteamtask/`](dsh-ccteamtask/README.md) | 前端插件模块 | 前端 fork、构建、类型生成与本地调试说明 |

**公共开发约定**（仓库通用环境、协作要求、编码与提交检查）不单独成文，统一遵循根目录 [`CONTRIBUTING.md`](../../CONTRIBUTING.md) 与 [`docs/ai/`](../ai/README.md)；涉及具体模块的操作步骤分别写入对应模块文档，避免在两个模块间混淆。

## 3. 当前文件

| 文件 | 用途 |
|---|---|
| [`ccteamtask/development-guide.md`](ccteamtask/development-guide.md) | 后端开发指南（规划，代码尚未实现） |
| [`dsh-ccteamtask/development-guide.md`](dsh-ccteamtask/development-guide.md) | 前端开发指南（规划，代码尚未实现） |

## 4. 编写与维护要求

- 遵循 [`../ai/documentation-standards.md`](../ai/documentation-standards.md)。
- 当前项目处于初始化阶段，尚无依赖清单、构建脚本与测试代码；模块文档中的命令必须标明“规划/待实现”，不得描述为已验证可用。
- 命令、环境要求、配置项在代码落地后必须实际验证，并同步更新对应模块开发指南、该模块 README 与根目录 [`README.md`](../../README.md)。
- 新建开发文档按模块放入对应子目录；跨模块公共要求写入 `CONTRIBUTING.md` 或 `docs/ai/`，不新建重复的公共开发文档。
- 新建文档可参考通用开发文档模板结构（目的、环境要求、前置条件、操作步骤、验证方式、常见问题、相关资源），只保留有实际价值的章节。
- 不在文档中记录真实密码、Token、密钥等敏感信息。

## 5. 目录使用边界

本目录只存放开发说明文档；自动化脚本属于根目录 `scripts/`（尚未创建），运行配置属于 `config/`（尚未创建），应用代码分别属于 `ccteamtask/` 与 `dsh-ccteamtask/`。
