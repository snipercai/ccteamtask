# 前端模块部署/安装文档说明（dsh-ccteamtask）

## 1. 目录用途

本目录存放前端插件模块 `dsh-ccteamtask/` 的安装、升级与回滚说明（DSH 插件安装，不是独立服务部署）。

## 2. 当前文件

| 文件 | 用途 |
|---|---|
| `README.md` | 本目录说明 |
| [`installation-guide.md`](installation-guide.md) | 前端插件安装说明：替代安装、构建产物、首次登录、升级回滚（依据设计方案整理，代码尚未实现，未验证） |

## 3. 编写与维护要求

- 遵循 [`../../ai/documentation-standards.md`](../../ai/documentation-standards.md) 与 [`../../ai/security-standards.md`](../../ai/security-standards.md)。
- 文档中的命令与安装方式必须标明是否已验证；当前前端尚未 fork，无 `package.json`、`build.mjs` 与 `lib/client.js`。
- 不得记录真实 Token、密钥；示例 Token 使用明确占位符。
- 后端部署、配置与备份说明见 [`../ccteamtask/`](../ccteamtask/README.md)，本目录不重复维护。
- 新增前端安装/升级文档放在本目录，并在本 README 中登记。

## 4. 目录使用边界

本目录只存放前端插件安装与升级说明；前端代码位于 [`../../../dsh-ccteamtask/`](../../../dsh-ccteamtask/README.md)，设计见 [`../../design/dsh-ccteamtask/`](../../design/dsh-ccteamtask/README.md)，开发说明见 [`../../development/dsh-ccteamtask/`](../../development/dsh-ccteamtask/README.md)。
