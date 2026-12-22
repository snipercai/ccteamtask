# 后端模块部署文档说明（ccteamtask）

## 1. 目录用途

本目录存放后端模块 `ccteamtask/` 的部署架构、部署步骤、配置、备份、升级回滚与运维文档。

## 2. 当前文件

| 文件 | 用途 |
|---|---|
| `README.md` | 本目录说明 |
| [`deployment-guide.md`](deployment-guide.md) | 后端部署指南（依据设计方案整理，代码尚未实现，未验证） |

## 3. 编写与维护要求

- 遵循 [`../../ai/documentation-standards.md`](../../ai/documentation-standards.md) 与 [`../../ai/security-standards.md`](../../ai/security-standards.md)。
- 文档中的命令、环境变量默认值与备份步骤必须标明是否已验证；当前后端代码、`pyproject.toml` 与 CLI 尚未创建。
- 不得记录真实 Token、密码、密钥或生产环境敏感信息。
- 新增后端运维文档放在本目录，并在本 README 中登记；前端插件安装说明见 [`../dsh-ccteamtask/`](../dsh-ccteamtask/README.md)。

## 4. 目录使用边界

本目录只存放后端部署与运维说明；后端代码位于 [`../../../ccteamtask/`](../../../ccteamtask/README.md)，设计见 [`../../design/ccteamtask/`](../../design/ccteamtask/README.md)，开发说明见 [`../../development/ccteamtask/`](../../development/ccteamtask/README.md)。
