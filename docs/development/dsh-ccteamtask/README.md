# 前端模块开发文档说明（dsh-ccteamtask）

## 1. 目录用途

本目录存放前端插件模块 `dsh-ccteamtask/` 的开发环境、fork 要求、构建、类型生成与调试说明。

## 2. 当前文件

| 文件 | 用途 |
|---|---|
| `README.md` | 本目录说明 |
| [`development-guide.md`](development-guide.md) | 前端开发指南（依据设计方案整理，代码尚未实现，命令未验证） |

## 3. 编写与维护要求

- 遵循 [`../../ai/documentation-standards.md`](../../ai/documentation-standards.md) 与 [`../../ai/coding-standards.md`](../../ai/coding-standards.md)。
- 文档中的命令、Node 版本与依赖要求必须标明是否已验证；当前前端尚未 fork 原插件，无 `package.json`、`build.mjs` 与源代码。
- 新增前端开发主题文档放在本目录，并在本 README 中登记；跨模块公共开发约定写入根目录 [`CONTRIBUTING.md`](../../../CONTRIBUTING.md) 或 `docs/ai/`，不在本目录重复维护。
- 前端构建方式、本地库结构或插件安装方式变化时，同步更新本指南与 [`../../testing/dsh-ccteamtask/`](../../testing/dsh-ccteamtask/README.md)、[`../../deployment/dsh-ccteamtask/`](../../deployment/dsh-ccteamtask/README.md)。

## 4. 目录使用边界

本目录只存放前端开发说明文档；前端设计见 [`../../design/dsh-ccteamtask/`](../../design/dsh-ccteamtask/README.md)，前端测试计划见 [`../../testing/dsh-ccteamtask/`](../../testing/dsh-ccteamtask/README.md)，安装说明见 [`../../deployment/dsh-ccteamtask/`](../../deployment/dsh-ccteamtask/README.md)。
