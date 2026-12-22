# 部署文档目录说明

## 1. 目录用途

本目录用于存放项目部署架构、部署步骤、升级回滚与运维操作文档。项目包含后端服务与前端插件两个完整子模块，部署/安装方式不同，文档按模块分目录维护。

## 2. 目录结构

| 目录 | 适用模块 | 说明 |
|---|---|---|
| [`ccteamtask/`](ccteamtask/README.md) | 后端模块 | 独立 FastAPI 服务部署、环境变量、SQLite 备份、升级回滚与运维 |
| [`dsh-ccteamtask/`](dsh-ccteamtask/README.md) | 前端插件模块 | DSH 插件构建产物、替代安装、首次登录、升级与回滚 |

跨模块的部署架构（浏览器前端 → HTTPS 反向代理 → 单进程后端 → SQLite）在 `ccteamtask/deployment-guide.md` 中说明，前端安装文档引用该说明，不重复维护。

## 3. 当前文件

| 文件 | 用途 |
|---|---|
| [`ccteamtask/deployment-guide.md`](ccteamtask/deployment-guide.md) | 后端部署指南（规划，代码尚未实现，未验证） |
| [`dsh-ccteamtask/installation-guide.md`](dsh-ccteamtask/installation-guide.md) | 前端插件安装说明（规划，代码尚未实现，未验证） |

## 4. 编写与维护要求

- 遵循 [`../ai/documentation-standards.md`](../ai/documentation-standards.md) 与 [`../ai/security-standards.md`](../ai/security-standards.md)。
- 文档中的命令与默认值必须标明是否已验证；当前后端代码与 `pyproject.toml` 尚未创建，前端尚未 fork，相关内容均为规划。
- 不得在文档中记录真实 Token、密码、密钥或生产环境敏感信息。
- 新建文档按模块放入对应目录；公共部署约束（如 HTTPS、敏感信息保护）引用 `docs/ai/security-standards.md`，不重复维护。
- 新建文档可参考通用部署文档模板结构（适用范围、环境要求、部署架构、前置准备、部署步骤、配置说明、验证、运维、升级回滚、故障处理），只保留有实际价值的章节。
- 实际部署方式、配置默认值、备份策略或插件安装方式变化时，同步更新对应模块文档与开发指南。

## 5. 目录使用边界

本目录存放部署与运维说明文档；部署清单、服务定义、部署资源模板等实际上线资源属于根目录 `deploy/`（当前尚无部署资源，未创建）；部署脚本统一属于 `scripts/`（尚未创建），不在 `deploy/` 下另建 `scripts/`。
