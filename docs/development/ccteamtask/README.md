# 后端模块开发文档说明（ccteamtask）

## 1. 目录用途

本目录存放后端模块 `ccteamtask/` 的开发环境、项目结构、构建、运行与调试说明。

## 2. 当前文件

| 文件 | 用途 |
|---|---|
| `README.md` | 本目录说明 |
| [`development-guide.md`](development-guide.md) | 后端开发指南（依据设计方案整理，代码尚未实现，命令未验证） |

## 3. 编写与维护要求

- 遵循 [`../../ai/documentation-standards.md`](../../ai/documentation-standards.md) 与 [`../../ai/coding-standards.md`](../../ai/coding-standards.md)。
- 文档中的命令、依赖版本与配置默认值必须标明是否已验证；当前后端尚无 `pyproject.toml`、源代码与测试。
- 新增后端开发主题文档放在本目录，并在本 README 中登记；跨模块公共开发约定写入根目录 [`CONTRIBUTING.md`](../../../CONTRIBUTING.md) 或 `docs/ai/`，不在本目录重复维护。
- 后端接口/数据结构/构建方式变化时，同步更新本指南与 [`../../testing/ccteamtask/`](../../testing/ccteamtask/README.md)、[`../../deployment/ccteamtask/`](../../deployment/ccteamtask/README.md)。

## 4. 目录使用边界

本目录只存放后端开发说明文档；后端设计见 [`../../design/ccteamtask/`](../../design/ccteamtask/README.md)，后端测试计划见 [`../../testing/ccteamtask/`](../../testing/ccteamtask/README.md)，部署指南见 [`../../deployment/ccteamtask/`](../../deployment/ccteamtask/README.md)。
