# 变更记录（CHANGELOG）

本文档只记录有依据的实际变更；尚未实现的功能不在此登记为已完成。

## 2026-12-22

### 新增

- 完成项目文档初始化：
  - 根目录入口文件：`README.md`、`AGENTS.md`、`CONTRIBUTING.md`、`CHANGELOG.md`、`.gitignore`。
  - `docs/` 文档体系：`docs/README.md`、`docs/ai/` 项目级 AI 研发规范、`docs/design/`、`docs/development/`、`docs/testing/`、`docs/deployment/`、`docs/decisions/`。
  - 模块说明：`ccteamtask/README.md`、`dsh-ccteamtask/README.md`。
  - `.github/` Issue 与 Pull Request 模板。

### 变更（文档按模块拆分）

- 公共规范 `docs/ai/` 保持不按模块拆分，统一适用于前后端。
- 设计、开发、测试、部署/安装文档按后端 `ccteamtask/` 与前端 `dsh-ccteamtask/` 拆分为独立模块文档目录，并补充各模块子目录 `README.md`：
  - `docs/design/ccteamtask/`、`docs/design/dsh-ccteamtask/`
  - `docs/development/ccteamtask/`、`docs/development/dsh-ccteamtask/`
  - `docs/testing/ccteamtask/`、`docs/testing/dsh-ccteamtask/`
  - `docs/deployment/ccteamtask/`、`docs/deployment/dsh-ccteamtask/`
- 移除拆分前的通用混合文档：`docs/development/development-guide.md`、`docs/testing/test-plan.md`、`docs/deployment/deployment-guide.md`（内容已拆分迁入对应模块文档）。
- 更新 `docs/README.md`、`docs/design/README.md`、`docs/decisions/README.md`、根 `README.md`、`AGENTS.md`、`CONTRIBUTING.md` 及两个模块 `README.md` 的索引与模块文档约定；技术决策记录明确公共与模块专属归属规则。
- 同步文档路径：权威设计方案当前位于 `docs/design/ccteamtask设计方案V1.5.md`，各文档引用统一更新；移除对已不在仓库中的初始化参考材料（文档模板等）的链接依赖，改为通用模板结构说明。

### 说明

- 本次仅初始化与整理项目文档、目录说明与规范，未创建业务代码、依赖清单或构建脚本。
